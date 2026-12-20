using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// What a course is in one catalog version, as one hash: info, price, final, then its modules with their blocks,
/// slide items, review questions and options, in order. Row ids are left out (every version has its own copies), so
/// two versions holding the same content give the same fingerprint. The full fingerprint is the builder's content stamp:
/// it refuses an undo when the course changed meanwhile (an undo puts the price back too). The content fingerprint
/// (<c>contentOnly</c>) leaves the price and the sales status out: it tells whether a draft really changed what people
/// learn (NEW / EDITED / UNCHANGED, publishing, merging drafts). A new price is not new content: it reaches buyers when
/// the version is published and never makes an organization update a course or its employees learn it again.
/// </summary>
public static class PlatformCourseFingerprint
{
    /// <summary>Content rows of some catalog courses, grouped by their parent.</summary>
    public sealed class Content
    {
        public Content(
            IEnumerable<PlatformCourseModule> modules,
            IEnumerable<PlatformModuleBlock> blocks,
            IEnumerable<PlatformSlideItem> items,
            IEnumerable<PlatformModuleQuestion> questions,
            IEnumerable<PlatformQuestionOption> options)
        {
            Modules = modules.ToLookup(m => m.CatalogCourseId);
            Blocks = blocks.ToLookup(b => b.ModuleId);
            Items = items.ToLookup(i => i.BlockId);
            Questions = questions.ToLookup(q => q.ModuleId);
            Options = options.ToLookup(o => o.QuestionId);
        }

        public ILookup<Guid, PlatformCourseModule> Modules { get; }
        public ILookup<Guid, PlatformModuleBlock> Blocks { get; }
        public ILookup<Guid, PlatformSlideItem> Items { get; }
        public ILookup<Guid, PlatformModuleQuestion> Questions { get; }
        public ILookup<Guid, PlatformQuestionOption> Options { get; }

        public List<PlatformCourseModule> ModulesOf(Guid catalogCourseId) => Modules[catalogCourseId].OrderBy(m => m.SortOrder).ThenBy(m => m.Id).ToList();
        public List<PlatformModuleBlock> BlocksOf(Guid moduleId) => Blocks[moduleId].OrderBy(b => b.SortOrder).ThenBy(b => b.Id).ToList();
        public List<PlatformSlideItem> ItemsOf(Guid blockId) => Items[blockId].OrderBy(i => i.SortOrder).ThenBy(i => i.Id).ToList();
        public List<PlatformModuleQuestion> QuestionsOf(Guid moduleId) => Questions[moduleId].OrderBy(q => q.SortOrder).ThenBy(q => q.Id).ToList();
        public List<PlatformQuestionOption> OptionsOf(Guid questionId) => Options[questionId].OrderBy(o => o.SortOrder).ThenBy(o => o.Id).ToList();
    }

    /// <summary>Loads (without tracking) the content of the given catalog courses (platform_catalog_courses.id).</summary>
    public static async Task<Content> LoadAsync(IApplicationDbContext context, IReadOnlyCollection<Guid> catalogCourseIds)
    {
        var ids = catalogCourseIds.ToList();
        var modules = await context.PlatformCourseModules.AsNoTracking().Where(m => ids.Contains(m.CatalogCourseId)).ToListAsync();
        var moduleIds = modules.Select(m => m.Id).ToList();
        var blocks = await context.PlatformModuleBlocks.AsNoTracking().Where(b => moduleIds.Contains(b.ModuleId)).ToListAsync();
        var blockIds = blocks.Select(b => b.Id).ToList();
        var items = await context.PlatformSlideItems.AsNoTracking().Where(i => blockIds.Contains(i.BlockId)).ToListAsync();
        var questions = await context.PlatformModuleQuestions.AsNoTracking().Where(q => moduleIds.Contains(q.ModuleId)).ToListAsync();
        var questionIds = questions.Select(q => q.Id).ToList();
        var options = await context.PlatformQuestionOptions.AsNoTracking().Where(o => questionIds.Contains(o.QuestionId)).ToListAsync();
        return new Content(modules, blocks, items, questions, options);
    }

    /// <summary>Fingerprint of every course of a version, by course id (platform_courses.id).</summary>
    public static async Task<Dictionary<Guid, string>> OfVersionAsync(IApplicationDbContext context, Guid versionId, bool contentOnly = false)
    {
        var courses = await context.PlatformCatalogCourses.AsNoTracking().Where(c => c.VersionId == versionId).ToListAsync();
        var content = await LoadAsync(context, courses.Select(c => c.Id).ToList());
        return courses.ToDictionary(c => c.CourseId, c => Of(c, content, contentOnly));
    }

    /// <summary>Fingerprint of one course in a version; null when the version does not have it.</summary>
    public static async Task<string?> OfCourseAsync(IApplicationDbContext context, Guid versionId, Guid courseId, bool contentOnly = false)
    {
        var course = await context.PlatformCatalogCourses.AsNoTracking().FirstOrDefaultAsync(c => c.VersionId == versionId && c.CourseId == courseId);
        return course == null ? null : Of(course, await LoadAsync(context, new[] { course.Id }), contentOnly);
    }

    /// <param name="contentOnly">Leave the price and the sales status out (see the class summary).</param>
    public static string Of(PlatformCatalogCourse course, Content content, bool contentOnly = false)
    {
        var modules = content.ModulesOf(course.Id).Select(module =>
        {
            var blocks = content.BlocksOf(module.Id);
            var blockIndex = blocks.Select((b, i) => (b.Id, i)).ToDictionary(x => x.Id, x => x.i);
            return new
            {
                module.Title,
                module.QuizTitle,
                Blocks = blocks.Select(b => new
                {
                    Type = string.IsNullOrWhiteSpace(b.BlockType) ? PlatformCatalog.BlockType.Text : b.BlockType.Trim().ToUpperInvariant(),
                    b.BodyHtml,
                    b.AssetId,
                    b.Caption,
                    b.AltText,
                    Items = content.ItemsOf(b.Id).Select(i => new { i.AssetId, i.Caption }),
                }),
                Questions = content.QuestionsOf(module.Id).Select(q => new
                {
                    q.QuestionText,
                    q.Explanation,
                    Block = q.BlockId is { } blockId && blockIndex.TryGetValue(blockId, out var index) ? index : -1,
                    q.IsFinalQuiz,
                    Options = content.OptionsOf(q.Id).Select(o => new { o.OptionText, o.IsCorrect }),
                }),
            };
        });

        var json = JsonSerializer.Serialize(new
        {
            course.DomainId,
            course.Level,
            course.Title,
            course.Outcome,
            Price = contentOnly ? (long?)null : course.Price,
            SalesStatus = contentOnly ? null : course.SalesStatus,
            course.FinalTitle,
            course.FinalPrompt,
            FinalCriteria = PlatformCourseContentReader.Criteria(course.FinalCriteria),
            Modules = modules,
        });
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(json)))[..32].ToLowerInvariant();
    }
}
