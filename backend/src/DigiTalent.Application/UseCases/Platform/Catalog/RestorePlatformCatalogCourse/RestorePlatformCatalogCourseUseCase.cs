using System.Text.Json;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// Undo / redo of the course builder: writes a course of a draft back to a state the builder kept. Modules, blocks
/// and questions keep their ids (rows are updated, re-created with the same id or removed); slide items and options
/// are rewritten. Text is sanitized and assets checked as in the builder's own edits. Refused (409 COURSE_CHANGED)
/// when the course is no longer what the builder last saw. Afterwards the course is UNCHANGED again when its content
/// equals the version the draft was copied from, so undoing every edit leaves nothing to publish.
/// </summary>
public class RestorePlatformCatalogCourseUseCase : IUseCase<RestorePlatformCatalogCourseUseCaseInput, PlatformCatalogCourseDetail>
{
    public const string CourseChangedCode = "COURSE_CHANGED";
    public const string InvalidSnapshotCode = "SNAPSHOT_INVALID";

    private readonly IApplicationDbContext _context;
    private readonly PlatformCatalogEditor _editor;
    private readonly PlatformCourseContentReader _reader;
    private readonly IAuditService _auditService;

    public RestorePlatformCatalogCourseUseCase(
        IApplicationDbContext context, PlatformCatalogEditor editor, PlatformCourseContentReader reader, IAuditService auditService)
    {
        _context = context;
        _editor = editor;
        _reader = reader;
        _auditService = auditService;
    }

    public async Task<PlatformCatalogCourseDetail> ExecuteAsync(RestorePlatformCatalogCourseUseCaseInput input)
    {
        var version = await _editor.DraftAsync(input.VersionNo);
        var course = await _editor.DraftCourseAsync(input.VersionNo, input.CourseId);
        var snapshot = input.Course;
        var sale = (course.Price, course.SalesStatus);

        await _context.ExecuteInTransactionAsync(async () =>
        {
            var modules = await _context.PlatformCourseModules.Where(m => m.CatalogCourseId == course.Id).ToListAsync();
            var moduleIds = modules.Select(m => m.Id).ToList();
            var blocks = await _context.PlatformModuleBlocks.Where(b => moduleIds.Contains(b.ModuleId)).ToListAsync();
            var blockIds = blocks.Select(b => b.Id).ToList();
            var items = await _context.PlatformSlideItems.Where(i => blockIds.Contains(i.BlockId)).ToListAsync();
            var questions = await _context.PlatformModuleQuestions.Where(q => moduleIds.Contains(q.ModuleId)).ToListAsync();
            var questionIds = questions.Select(q => q.Id).ToList();
            var options = await _context.PlatformQuestionOptions.Where(o => questionIds.Contains(o.QuestionId)).ToListAsync();

            var stamp = PlatformCourseFingerprint.Of(course, new PlatformCourseFingerprint.Content(modules, blocks, items, questions, options));
            if (!string.Equals(stamp, input.ExpectedStamp?.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                throw new ConflictException(
                    "Khóa học vừa được sửa ở nơi khác nên không hoàn tác được. Tải lại khóa học rồi sửa tiếp.", "course", CourseChangedCode);
            }

            await CheckSnapshotAsync(snapshot, moduleIds, blockIds, questionIds);

            // HTML the server already holds for this course (now, or in the version the draft was copied from) is put
            // back as it is: sanitizing it again could change text that was never typed in the builder (seeded
            // content), and the undo would not give the course back. Any other HTML is sanitized like an edit.
            var known = blocks.Select(b => b.BodyHtml).Append(course.FinalPrompt).OfType<string>().ToHashSet(StringComparer.Ordinal);
            if (version.BasedOnVersionId is { } copiedFrom
                && await _context.PlatformCatalogCourses.AsNoTracking().FirstOrDefaultAsync(c => c.VersionId == copiedFrom && c.CourseId == course.CourseId) is { } copy)
            {
                var copied = await PlatformCourseFingerprint.LoadAsync(_context, new[] { copy.Id });
                known.Add(copy.FinalPrompt);
                known.UnionWith(copied.ModulesOf(copy.Id).SelectMany(m => copied.BlocksOf(m.Id)).Select(b => b.BodyHtml).OfType<string>());
            }

            string Html(string? value) => value != null && known.Contains(value) ? value : _editor.Sanitize(value ?? string.Empty);

            // 1. Detach what will move or go: no question points to a block, no option is the correct one (one correct
            //    option per question is a unique index), then remove the options, questions, blocks the snapshot no
            //    longer has (slide items are rewritten; modules go last).
            foreach (var question in questions) question.BlockId = null;
            foreach (var option in options) option.IsCorrect = false;
            await _context.SaveChangesAsync();

            var keptModules = snapshot.Modules.Select(m => m.ModuleId).ToHashSet();
            var keptBlocks = snapshot.Modules.SelectMany(m => m.Blocks).Select(b => b.BlockId).ToHashSet();
            var keptQuestions = snapshot.Modules.SelectMany(m => m.Questions).Select(q => q.QuestionId).ToHashSet();
            _context.PlatformQuestionOptions.RemoveRange(options.Where(o => !keptQuestions.Contains(o.QuestionId)));
            _context.PlatformModuleQuestions.RemoveRange(questions.Where(q => !keptQuestions.Contains(q.Id)));
            _context.PlatformSlideItems.RemoveRange(items);
            _context.PlatformModuleBlocks.RemoveRange(blocks.Where(b => !keptBlocks.Contains(b.Id)));
            await _context.SaveChangesAsync();

            // 2. Write the snapshot, in order.
            var moduleRows = modules.ToDictionary(m => m.Id);
            var blockRows = blocks.ToDictionary(b => b.Id);
            var questionRows = questions.ToDictionary(q => q.Id);
            var optionRows = options.Where(o => keptQuestions.Contains(o.QuestionId)).GroupBy(o => o.QuestionId)
                .ToDictionary(g => g.Key, g => g.OrderBy(o => o.SortOrder).ToList());
            foreach (var (m, moduleIndex) in snapshot.Modules.Select((m, i) => (m, i)))
            {
                if (!moduleRows.TryGetValue(m.ModuleId, out var module))
                {
                    module = new PlatformCourseModule { Id = m.ModuleId };
                    _context.PlatformCourseModules.Add(module);
                }

                var title = m.Title?.Trim() ?? string.Empty;
                module.CatalogCourseId = course.Id;
                module.SortOrder = moduleIndex + 1;
                module.Title = title;
                module.QuizTitle = string.IsNullOrWhiteSpace(m.QuizTitle) ? $"Câu hỏi ôn tập · {title}" : m.QuizTitle.Trim();

                foreach (var (b, blockIndex) in m.Blocks.Select((b, i) => (b, i)))
                {
                    if (!blockRows.TryGetValue(b.BlockId, out var block))
                    {
                        block = new PlatformModuleBlock { Id = b.BlockId };
                        _context.PlatformModuleBlocks.Add(block);
                    }

                    var type = b.Type.Trim().ToUpperInvariant();
                    block.ModuleId = module.Id;
                    block.SortOrder = blockIndex + 1;
                    block.BlockType = type;
                    block.BodyHtml = type == PlatformCatalog.BlockType.Text ? Html(b.BodyHtml) : null;
                    block.AssetId = type is PlatformCatalog.BlockType.Image or PlatformCatalog.BlockType.Video or PlatformCatalog.BlockType.Pdf ? b.AssetId : null;
                    block.Caption = Clean(b.Caption);
                    block.AltText = Clean(b.AltText);
                    if (type != PlatformCatalog.BlockType.Slide) continue;
                    foreach (var (item, itemIndex) in b.Items.Select((item, i) => (item, i)))
                    {
                        _context.PlatformSlideItems.Add(new PlatformSlideItem { BlockId = block.Id, SortOrder = itemIndex + 1, AssetId = item.AssetId, Caption = Clean(item.Caption) });
                    }
                }

                foreach (var (q, questionIndex) in m.Questions.Select((q, i) => (q, i)))
                {
                    if (!questionRows.TryGetValue(q.QuestionId, out var question))
                    {
                        question = new PlatformModuleQuestion { Id = q.QuestionId };
                        _context.PlatformModuleQuestions.Add(question);
                    }

                    question.ModuleId = module.Id;
                    question.SortOrder = questionIndex + 1;
                    question.QuestionText = q.Text?.Trim() ?? string.Empty;
                    question.Explanation = Clean(q.Explanation);
                    question.BlockId = q.BlockId;
                    question.IsFinalQuiz = q.IsFinalQuiz;

                    var existing = optionRows.GetValueOrDefault(question.Id) ?? new List<PlatformQuestionOption>();
                    for (var i = 0; i < q.Options.Count; i++)
                    {
                        var option = i < existing.Count ? existing[i] : null;
                        if (option == null)
                        {
                            option = new PlatformQuestionOption { QuestionId = question.Id };
                            _context.PlatformQuestionOptions.Add(option);
                        }

                        option.SortOrder = i + 1;
                        option.OptionText = q.Options[i].Text?.Trim() ?? string.Empty;
                        option.IsCorrect = q.Options[i].IsCorrect;
                    }

                    _context.PlatformQuestionOptions.RemoveRange(existing.Skip(q.Options.Count));
                }
            }

            await _editor.ApplyInfoAsync(course, snapshot.Code, snapshot.Title, snapshot.Outcome, snapshot.DomainId, snapshot.Level, snapshot.Price, snapshot.SalesStatus);
            course.FinalTitle = snapshot.Final.Title.Trim();
            course.FinalPrompt = Html(snapshot.Final.PromptHtml);
            course.FinalCriteria = JsonSerializer.Serialize(snapshot.Final.Criteria.Select(c => c.Trim()).ToList());
            await _context.SaveChangesAsync();

            // Modules last: a kept block or question may have been in a module the snapshot no longer has.
            _context.PlatformCourseModules.RemoveRange(modules.Where(m => !keptModules.Contains(m.Id)));
            await _context.SaveChangesAsync();

            // 3. Back to UNCHANGED when the content is again as it was copied (a price alone is not content).
            if (course.ChangeKind != PlatformCatalog.ChangeKind.New)
            {
                var copied = version.BasedOnVersionId is { } baseId
                    ? await PlatformCourseFingerprint.OfCourseAsync(_context, baseId, course.CourseId, contentOnly: true)
                    : null;
                var now = PlatformCourseFingerprint.Of(course, await PlatformCourseFingerprint.LoadAsync(_context, new[] { course.Id }), contentOnly: true);
                course.ChangeKind = copied == now ? PlatformCatalog.ChangeKind.Unchanged : PlatformCatalog.ChangeKind.Edited;
                await _context.SaveChangesAsync();
            }
        });

        // An undo / redo that puts another price back is a price change too: logged like a save of the price page.
        var code = await _context.PlatformCourses.AsNoTracking().Where(c => c.Id == course.CourseId).Select(c => c.Code).FirstAsync();
        if (PlatformPriceAudit.Of(code, sale, course) is { } change)
        {
            await PlatformPriceAudit.LogAsync(_context, _auditService, version, new[] { change }, "UNDO_REDO");
        }

        return await _reader.ReadAsync(input.VersionNo, input.CourseId);
    }

    /// <summary>
    /// Ids must be unique and either belong to this course or be unused (a deleted row coming back); a question's block
    /// must be in the same module; assets must exist and fit the block.
    /// </summary>
    private async Task CheckSnapshotAsync(PlatformCourseSnapshot snapshot, List<Guid> moduleIds, List<Guid> blockIds, List<Guid> questionIds)
    {
        var newModules = Unique(snapshot.Modules.Select(m => m.ModuleId), "modules").Except(moduleIds).ToList();
        var newBlocks = Unique(snapshot.Modules.SelectMany(m => m.Blocks).Select(b => b.BlockId), "blocks").Except(blockIds).ToList();
        var newQuestions = Unique(snapshot.Modules.SelectMany(m => m.Questions).Select(q => q.QuestionId), "questions").Except(questionIds).ToList();
        if (await _context.PlatformCourseModules.AnyAsync(m => newModules.Contains(m.Id))
            || await _context.PlatformModuleBlocks.AnyAsync(b => newBlocks.Contains(b.Id))
            || await _context.PlatformModuleQuestions.AnyAsync(q => newQuestions.Contains(q.Id)))
        {
            throw Invalid("Nội dung hoàn tác có phần thuộc khóa học khác.");
        }

        foreach (var module in snapshot.Modules)
        {
            var own = module.Blocks.Select(b => b.BlockId).ToHashSet();
            if (module.Questions.Any(q => q.BlockId is { } blockId && !own.Contains(blockId)))
            {
                throw Invalid("Khối gắn với câu hỏi phải thuộc cùng mô đun.");
            }
        }

        var blocks = snapshot.Modules.SelectMany(m => m.Blocks).ToList();
        var assetIds = blocks.Where(b => b.AssetId != null).Select(b => b.AssetId!.Value)
            .Concat(blocks.SelectMany(b => b.Items).Select(i => i.AssetId))
            .Distinct().ToList();
        var kinds = await _context.PlatformAssets.AsNoTracking().Where(a => assetIds.Contains(a.Id)).ToDictionaryAsync(a => a.Id, a => a.Kind);
        foreach (var block in blocks)
        {
            var type = block.Type.Trim().ToUpperInvariant();
            if (block.AssetId is { } assetId && type is PlatformCatalog.BlockType.Image or PlatformCatalog.BlockType.Video or PlatformCatalog.BlockType.Pdf
                && kinds.GetValueOrDefault(assetId) != type)
            {
                throw Invalid("Tệp của một khối không còn hoặc không đúng loại.");
            }

            if (type == PlatformCatalog.BlockType.Slide
                && block.Items.Any(i => kinds.GetValueOrDefault(i.AssetId) is not (PlatformCatalog.AssetKind.Image or PlatformCatalog.AssetKind.Video)))
            {
                throw Invalid("Có ảnh hoặc video trong slide không còn.");
            }
        }
    }

    private static HashSet<Guid> Unique(IEnumerable<Guid> ids, string what)
    {
        var list = ids.ToList();
        var set = list.ToHashSet();
        if (set.Count != list.Count) throw Invalid($"Nội dung hoàn tác bị trùng ({what}).");
        return set;
    }

    private static BadRequestException Invalid(string message) => new(message, "course", InvalidSnapshotCode);

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
}
