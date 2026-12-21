using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Framework;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// Edits of the draft catalog version. Every edit goes through the course it belongs to, checked against the
/// draft: published versions are never changed. A course copied unchanged becomes EDITED on its first edit.
/// </summary>
public class PlatformCatalogEditor
{
    private readonly IApplicationDbContext _context;
    private readonly IHtmlContentSanitizer _sanitizer;
    private readonly ICurrentUser _currentUser;
    private readonly TimeProvider _clock;

    public PlatformCatalogEditor(IApplicationDbContext context, IHtmlContentSanitizer sanitizer, ICurrentUser currentUser, TimeProvider clock)
    {
        _context = context;
        _sanitizer = sanitizer;
        _currentUser = currentUser;
        _clock = clock;
    }

    public DateTimeOffset Now => _clock.GetUtcNow();
    public Guid? UserId => _currentUser.UserId;

    public string Sanitize(string? html) => _sanitizer.Sanitize(html);

    public async Task<PlatformCatalogVersion> VersionAsync(int versionNo) =>
        await _context.PlatformCatalogVersions.FirstOrDefaultAsync(v => v.VersionNo == versionNo)
        ?? throw new NotFoundException("Không tìm thấy phiên bản này (có thể đã bị xóa).");

    /// <summary>The version, which must be the draft (published versions are read-only).</summary>
    public async Task<PlatformCatalogVersion> DraftAsync(int versionNo)
    {
        var version = await VersionAsync(versionNo);
        if (version.Status != Statuses.PlatformCatalogVersion.Draft)
        {
            // Not the version number: a draft that moved left its old number to a published version, and the admin knows the
            // draft by its name ("1.1"). The page then opens the draft under its new number.
            throw new ConflictException("Phiên bản này đã công bố hoặc bản nháp vừa đổi số, nên thay đổi chưa được lưu. Hãy sửa lại trong bản nháp.");
        }

        return version;
    }

    public async Task<PlatformCatalogCourse> DraftCourseAsync(int versionNo, Guid courseId)
    {
        var version = await DraftAsync(versionNo);
        return await _context.PlatformCatalogCourses.FirstOrDefaultAsync(c => c.VersionId == version.Id && c.CourseId == courseId)
               ?? throw new NotFoundException("Khóa học không có trong phiên bản này.");
    }

    public async Task<(PlatformCatalogCourse Course, PlatformCourseModule Module)> DraftModuleAsync(int versionNo, Guid courseId, Guid moduleId)
    {
        var course = await DraftCourseAsync(versionNo, courseId);
        var module = await _context.PlatformCourseModules.FirstOrDefaultAsync(m => m.Id == moduleId && m.CatalogCourseId == course.Id)
                     ?? throw new NotFoundException("Không tìm thấy mô đun trong khóa học này.");
        return (course, module);
    }

    public async Task<(PlatformCatalogCourse Course, PlatformModuleBlock Block)> DraftBlockAsync(int versionNo, Guid courseId, Guid blockId)
    {
        var course = await DraftCourseAsync(versionNo, courseId);
        var block = await (
                        from b in _context.PlatformModuleBlocks
                        join m in _context.PlatformCourseModules on b.ModuleId equals m.Id
                        where b.Id == blockId && m.CatalogCourseId == course.Id
                        select b)
                    .FirstOrDefaultAsync()
                    ?? throw new NotFoundException("Không tìm thấy khối nội dung trong khóa học này.");
        return (course, block);
    }

    public async Task<(PlatformCatalogCourse Course, PlatformModuleQuestion Question)> DraftQuestionAsync(int versionNo, Guid courseId, Guid questionId)
    {
        var course = await DraftCourseAsync(versionNo, courseId);
        var question = await (
                           from q in _context.PlatformModuleQuestions
                           join m in _context.PlatformCourseModules on q.ModuleId equals m.Id
                           where q.Id == questionId && m.CatalogCourseId == course.Id
                           select q)
                       .FirstOrDefaultAsync()
                       ?? throw new NotFoundException("Không tìm thấy câu hỏi trong khóa học này.");
        return (course, question);
    }

    public static void MarkEdited(PlatformCatalogCourse course)
    {
        if (course.ChangeKind == PlatformCatalog.ChangeKind.Unchanged)
        {
            course.ChangeKind = PlatformCatalog.ChangeKind.Edited;
        }
    }

    /// <summary>
    /// An Intermediate / Advanced course costs at least <see cref="PlatformCatalog.MinPaidPrice"/>: at 0 ₫ the admin
    /// would read "free" while companies are charged the level's default price. Basic is always free (any price given
    /// for it is ignored).
    /// </summary>
    public static void CheckPrice(int level, long price)
    {
        if (level != PlatformCatalog.MinLevel && price < PlatformCatalog.MinPaidPrice)
        {
            throw new BadRequestException(PlatformCatalog.PaidPriceTooLowMessage, "price", PlatformCatalog.PaidPriceTooLowCode);
        }
    }

    /// <summary>Moves <paramref name="item"/> to <paramref name="toIndex"/> (clamped) and renumbers sort orders 1..n.</summary>
    public static void Move<T>(List<T> ordered, T item, int toIndex, Action<T, int> setSortOrder)
    {
        ordered.Remove(item);
        ordered.Insert(Math.Clamp(toIndex, 0, ordered.Count), item);
        Renumber(ordered, setSortOrder);
    }

    public static void Renumber<T>(IEnumerable<T> ordered, Action<T, int> setSortOrder)
    {
        var n = 1;
        foreach (var item in ordered)
        {
            setSortOrder(item, n++);
        }
    }

    /// <summary>Removes modules with their blocks, slide items, questions and options (draft content only).</summary>
    public async Task RemoveModulesAsync(IReadOnlyCollection<Guid> moduleIds)
    {
        var blocks = await _context.PlatformModuleBlocks.Where(b => moduleIds.Contains(b.ModuleId)).ToListAsync();
        var blockIds = blocks.Select(b => b.Id).ToList();
        var questions = await _context.PlatformModuleQuestions.Where(q => moduleIds.Contains(q.ModuleId)).ToListAsync();
        var questionIds = questions.Select(q => q.Id).ToList();
        _context.PlatformQuestionOptions.RemoveRange(await _context.PlatformQuestionOptions.Where(o => questionIds.Contains(o.QuestionId)).ToListAsync());
        _context.PlatformModuleQuestions.RemoveRange(questions);
        _context.PlatformSlideItems.RemoveRange(await _context.PlatformSlideItems.Where(i => blockIds.Contains(i.BlockId)).ToListAsync());
        _context.PlatformModuleBlocks.RemoveRange(blocks);
        _context.PlatformCourseModules.RemoveRange(await _context.PlatformCourseModules.Where(m => moduleIds.Contains(m.Id)).ToListAsync());
    }

    /// <summary>
    /// Deletes a draft version (any of the open drafts), with its content and the new courses created in it. A new
    /// course belongs to the one draft it was added in, so other drafts are not touched.
    /// </summary>
    public async Task DiscardDraftAsync(int versionNo)
    {
        var draft = await DraftAsync(versionNo);
        var courses = await _context.PlatformCatalogCourses.Where(c => c.VersionId == draft.Id).ToListAsync();
        var courseIds = courses.Select(c => c.Id).ToList();
        var modules = await _context.PlatformCourseModules.Where(m => courseIds.Contains(m.CatalogCourseId)).ToListAsync();
        var moduleIds = modules.Select(m => m.Id).ToList();
        await RemoveModulesAsync(moduleIds);

        var newCourseIds = courses.Where(c => c.ChangeKind == PlatformCatalog.ChangeKind.New).Select(c => c.CourseId).ToList();
        _context.PlatformCatalogCourses.RemoveRange(courses);
        if (newCourseIds.Count > 0)
        {
            var identityCourses = await _context.PlatformCourses.Where(c => newCourseIds.Contains(c.Id)).ToListAsync();
            _context.PlatformCourses.RemoveRange(identityCourses);
        }
        _context.PlatformCatalogVersions.Remove(draft);
    }

    /// <summary>
    /// Creates a draft version as a deep copy of the version in use: every course, module, block, slide item, question
    /// and option gets a new row (assets are shared — files never change). All courses start UNCHANGED. Several drafts
    /// may be open at once; each is merged with what was published meanwhile when it is published
    /// (<see cref="PlatformDraftMerge"/>).
    /// </summary>
    public async Task<PlatformCatalogVersion> CreateDraftAsync(string? note = null)
    {
        var current = await _context.PlatformCatalogVersions.FirstOrDefaultAsync(v => v.Status == Statuses.PlatformCatalogVersion.Current)
                      ?? throw new BadRequestException("Chưa có phiên bản đang dùng để chép.", "version", "NO_CURRENT_VERSION");

        var draft = new PlatformCatalogVersion
        {
            VersionNo = await _context.PlatformCatalogVersions.MaxAsync(v => v.VersionNo) + 1,
            Status = Statuses.PlatformCatalogVersion.Draft,
            BasedOnVersionId = current.Id,
            ReleaseNote = string.IsNullOrWhiteSpace(note) ? null : note.Trim(),
            CreatedByUserId = UserId,
        };
        _context.PlatformCatalogVersions.Add(draft);

        var courses = await _context.PlatformCatalogCourses.AsNoTracking().Where(c => c.VersionId == current.Id).ToListAsync();
        var copies = new Dictionary<Guid, Guid>();
        foreach (var source in courses)
        {
            var copy = new PlatformCatalogCourse { VersionId = draft.Id, CourseId = source.CourseId, ChangeKind = PlatformCatalog.ChangeKind.Unchanged };
            CopyFields(source, copy);
            copies[source.Id] = copy.Id;
            _context.PlatformCatalogCourses.Add(copy);
        }

        await CopyContentAsync(copies);
        return draft;
    }

    /// <summary>Course info, price and final of <paramref name="source"/> written into <paramref name="target"/>.</summary>
    public static void CopyFields(PlatformCatalogCourse source, PlatformCatalogCourse target)
    {
        target.DomainId = source.DomainId;
        target.Level = source.Level;
        target.Title = source.Title;
        target.Outcome = source.Outcome;
        target.Price = source.Price;
        target.SalesStatus = source.SalesStatus;
        target.FinalTitle = source.FinalTitle;
        target.FinalPrompt = source.FinalPrompt;
        target.FinalCriteria = source.FinalCriteria;
    }

    /// <summary>
    /// Copies the modules, blocks, slide items, questions and options of each source catalog course into its target
    /// (source catalog course id → target catalog course id). New rows; assets are shared; questions keep their block.
    /// </summary>
    public async Task CopyContentAsync(IReadOnlyDictionary<Guid, Guid> courseMap)
    {
        var content = await PlatformCourseFingerprint.LoadAsync(_context, courseMap.Keys.ToList());
        foreach (var (sourceCourseId, targetCourseId) in courseMap)
        {
            foreach (var m in content.ModulesOf(sourceCourseId))
            {
                var module = new PlatformCourseModule { CatalogCourseId = targetCourseId, SortOrder = m.SortOrder, Title = m.Title, QuizTitle = m.QuizTitle };
                _context.PlatformCourseModules.Add(module);

                var blockMap = new Dictionary<Guid, Guid>();
                foreach (var b in content.BlocksOf(m.Id))
                {
                    var block = new PlatformModuleBlock
                    {
                        ModuleId = module.Id, SortOrder = b.SortOrder,
                        BlockType = string.IsNullOrWhiteSpace(b.BlockType) ? PlatformCatalog.BlockType.Text : b.BlockType.Trim().ToUpperInvariant(),
                        BodyHtml = b.BodyHtml,
                        AssetId = b.AssetId, Caption = b.Caption, AltText = b.AltText,
                    };
                    blockMap[b.Id] = block.Id;
                    _context.PlatformModuleBlocks.Add(block);
                    foreach (var i in content.ItemsOf(b.Id))
                    {
                        _context.PlatformSlideItems.Add(new PlatformSlideItem { BlockId = block.Id, SortOrder = i.SortOrder, AssetId = i.AssetId, Caption = i.Caption });
                    }
                }

                foreach (var q in content.QuestionsOf(m.Id))
                {
                    var question = new PlatformModuleQuestion
                    {
                        ModuleId = module.Id, SortOrder = q.SortOrder, QuestionText = q.QuestionText, Explanation = q.Explanation,
                        IsFinalQuiz = q.IsFinalQuiz,
                        BlockId = q.BlockId is { } blockId && blockMap.TryGetValue(blockId, out var mapped) ? mapped : null,
                    };
                    _context.PlatformModuleQuestions.Add(question);
                    foreach (var o in content.OptionsOf(q.Id))
                    {
                        _context.PlatformQuestionOptions.Add(new PlatformQuestionOption { QuestionId = question.Id, SortOrder = o.SortOrder, OptionText = o.OptionText, IsCorrect = o.IsCorrect });
                    }
                }
            }
        }
    }

    /// <summary>
    /// Course info of a draft course (saved from the info form, or put back by an undo): title, outcome, domain (any
    /// usable one), level, price and sales status; Basic is always free. The code changes only while the course has
    /// never been published. An unpublished course has no version in use, so its identity follows the draft.
    /// </summary>
    public async Task ApplyInfoAsync(
        PlatformCatalogCourse course, string? code, string title, string? outcome, Guid domainId, int level, long price, string salesStatus)
    {
        if (!await PlatformFrameworkGuard.IsUsableDomainAsync(_context, domainId))
        {
            throw new BadRequestException("Lĩnh vực không tồn tại.", "domainId", "DOMAIN_NOT_FOUND");
        }
        CheckPrice(level, price);

        var identity = await _context.PlatformCourses.FirstAsync(c => c.Id == course.CourseId);
        if (!string.IsNullOrWhiteSpace(code))
        {
            var canonical = CourseCodes.Canonical(code.Trim().ToUpperInvariant());
            var aliases = CourseCodes.Aliases(canonical);
            if (canonical != CourseCodes.Canonical(identity.Code))
            {
                if (identity.PublishedAt != null)
                    throw new BadRequestException("Mã của khóa đã công bố không đổi được.", "code", "CODE_LOCKED");
                if (await _context.PlatformCourses.AnyAsync(c => aliases.Contains(c.Code) && c.Id != identity.Id))
                    throw new ConflictException($"Mã khóa học '{canonical}' đã được dùng.");
                identity.Code = canonical;
            }
        }

        course.Title = title.Trim();
        course.Outcome = outcome?.Trim() ?? string.Empty;
        course.DomainId = domainId;
        course.Level = (short)level;
        course.Price = course.Level == PlatformCatalog.MinLevel ? 0 : price;
        course.SalesStatus = salesStatus;
        if (identity.PublishedAt == null)
        {
            identity.Title = course.Title;
            identity.DomainId = course.DomainId;
            identity.Level = course.Level;
            identity.Price = course.Price;
        }
    }
}
