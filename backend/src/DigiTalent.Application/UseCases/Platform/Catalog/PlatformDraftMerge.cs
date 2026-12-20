using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// Several drafts may be open at once, each copied from the version in use when it was created. A draft published
/// after another one no longer descends from the version in use, and publishing it as it is would undo what was
/// published meanwhile. So the courses are merged one by one, comparing the draft's base, the draft and the version in
/// use, the content (<see cref="PlatformCourseFingerprint"/>, price left out) and the price on its own:
/// <list type="bullet">
/// <item>content the draft left as it was copied is taken from the version in use;</item>
/// <item>a course the version in use added meanwhile is copied into the draft;</item>
/// <item>content both changed keeps the draft's (reported before publishing as a conflict);</item>
/// <item>the price (and sales status) the same way, independently: a draft that only changed a price keeps the content
/// published meanwhile, and a draft that only changed content keeps the price published meanwhile.</item>
/// </list>
/// Then every course is marked against the version in use: NEW (not in it), EDITED (other content) or UNCHANGED, so
/// only courses whose content really differs reach the organizations (and make their employees learn again). A new
/// price alone is not content: it is listed apart (<see cref="Plan.PriceChanges"/>), reaches buyers when published and
/// asks nothing of organizations or employees. A draft is
/// always published under the next published number (1, 2, 3… with no gap); another draft holding that number moves to
/// a free one. People name drafts by the version they copied and their place among its copies ("1.2",
/// <see cref="PlatformCatalogVersionName"/>), never by this number, so a move renames nothing. The draft keeps the
/// version it was copied from, which that name needs.
/// </summary>
/// <summary>What a course sells for in a version: its price and sales status (not content).</summary>
public readonly record struct PlatformSale(long Price, string SalesStatus);

public static class PlatformDraftMerge
{
    public sealed class Plan
    {
        public PlatformCatalogVersion? Current { get; init; }
        public PlatformCatalogVersion? Base { get; init; }
        /// <summary>The number the draft is published as: the next published number, whatever number the draft holds.</summary>
        public int PublishAsVersionNo { get; init; }
        /// <summary>Courses the draft did not change and the version in use did: they take its content.</summary>
        public List<Guid> FromCurrent { get; } = new();
        /// <summary>Courses the version in use has and the draft lacks (added after the draft was created).</summary>
        public List<Guid> AddedFromCurrent { get; } = new();
        /// <summary>Courses changed both in the draft and in the version in use: the draft's content is kept.</summary>
        public List<Guid> Conflicts { get; } = new();
        /// <summary>Courses whose price the draft did not change and the version in use did: they take its price.</summary>
        public List<Guid> SaleFromCurrent { get; } = new();
        /// <summary>Courses priced differently in the draft and in the version in use, both changed: the draft's price is kept.</summary>
        public List<Guid> SaleConflicts { get; } = new();
        /// <summary>NEW / EDITED / UNCHANGED of every course of the draft after the merge, against the version in use (content only).</summary>
        public Dictionary<Guid, string> Changes { get; } = new();
        /// <summary>Courses already in use whose price or sales status changes once published (after the merge): in use → draft.</summary>
        public Dictionary<Guid, (PlatformSale From, PlatformSale To)> PriceChanges { get; } = new();

        /// <summary>True when another version was published after the draft was created.</summary>
        public bool Behind => Current != null && Base != null && Base.Id != Current.Id;

        public IEnumerable<Guid> Changed => Changes.Where(c => c.Value != PlatformCatalog.ChangeKind.Unchanged).Select(c => c.Key);
    }

    public static async Task<Plan> PlanAsync(IApplicationDbContext context, PlatformCatalogVersion draft)
    {
        var current = await context.PlatformCatalogVersions.AsNoTracking()
            .FirstOrDefaultAsync(v => v.Status == Statuses.PlatformCatalogVersion.Current);
        var baseVersion = draft.BasedOnVersionId is { } baseId
            ? await context.PlatformCatalogVersions.AsNoTracking().FirstOrDefaultAsync(v => v.Id == baseId)
            : null;
        var lastPublished = await context.PlatformCatalogVersions.AsNoTracking()
            .Where(v => v.Status != Statuses.PlatformCatalogVersion.Draft)
            .MaxAsync(v => (int?)v.VersionNo) ?? 0;
        var publishAs = lastPublished + 1;

        var plan = new Plan { Current = current, Base = baseVersion, PublishAsVersionNo = publishAs };
        var ours = await PlatformCourseFingerprint.OfVersionAsync(context, draft.Id, contentOnly: true);
        var theirs = current == null ? new Dictionary<Guid, string>() : await PlatformCourseFingerprint.OfVersionAsync(context, current.Id, contentOnly: true);
        var ourSales = await SalesOfAsync(context, draft.Id);
        var theirSales = current == null ? new Dictionary<Guid, PlatformSale>() : await SalesOfAsync(context, current.Id);

        if (plan.Behind)
        {
            var based = await PlatformCourseFingerprint.OfVersionAsync(context, baseVersion!.Id, contentOnly: true);
            var basedSales = await SalesOfAsync(context, baseVersion.Id);
            foreach (var (courseId, fingerprint) in ours)
            {
                if (!theirs.TryGetValue(courseId, out var inUse)) continue;

                if (inUse != fingerprint)
                {
                    var copied = based.GetValueOrDefault(courseId);
                    if (copied == fingerprint) plan.FromCurrent.Add(courseId);
                    else if (copied != inUse) plan.Conflicts.Add(courseId);
                }

                var sale = ourSales[courseId];
                var inUseSale = theirSales[courseId];
                if (sale != inUseSale)
                {
                    var copiedSale = basedSales.TryGetValue(courseId, out var b) ? b : (PlatformSale?)null;
                    if (copiedSale == sale) plan.SaleFromCurrent.Add(courseId);
                    else if (copiedSale != inUseSale) plan.SaleConflicts.Add(courseId);
                }
            }

            plan.AddedFromCurrent.AddRange(theirs.Keys.Where(id => !ours.ContainsKey(id)));
        }

        foreach (var (courseId, fingerprint) in ours)
        {
            var inCurrent = theirs.TryGetValue(courseId, out var inUse);
            plan.Changes[courseId] = plan.FromCurrent.Contains(courseId) ? PlatformCatalog.ChangeKind.Unchanged
                : !inCurrent ? PlatformCatalog.ChangeKind.New
                : inUse == fingerprint ? PlatformCatalog.ChangeKind.Unchanged
                : PlatformCatalog.ChangeKind.Edited;

            if (inCurrent && !plan.SaleFromCurrent.Contains(courseId) && ourSales[courseId] != theirSales[courseId])
            {
                plan.PriceChanges[courseId] = (theirSales[courseId], ourSales[courseId]);
            }
        }

        foreach (var courseId in plan.AddedFromCurrent)
        {
            plan.Changes[courseId] = PlatformCatalog.ChangeKind.Unchanged;
        }

        return plan;
    }

    /// <summary>Price and sales status of every course of a version, by course id.</summary>
    private static async Task<Dictionary<Guid, PlatformSale>> SalesOfAsync(IApplicationDbContext context, Guid versionId) =>
        await context.PlatformCatalogCourses.AsNoTracking().Where(c => c.VersionId == versionId)
            .ToDictionaryAsync(c => c.CourseId, c => new PlatformSale(c.Price, c.SalesStatus));

    /// <summary>
    /// Applies the plan to the draft (tracked changes, then one save): content taken from the version in use, change
    /// kinds against it, the version in use as the new base and the publishing number. Run inside the publish
    /// transaction.
    /// </summary>
    public static async Task ApplyAsync(IApplicationDbContext context, PlatformCatalogEditor editor, PlatformCatalogVersion draft, Plan plan)
    {
        var rows = await context.PlatformCatalogCourses.Where(c => c.VersionId == draft.Id).ToListAsync();
        if (plan.Current != null && (plan.FromCurrent.Count > 0 || plan.AddedFromCurrent.Count > 0 || plan.SaleFromCurrent.Count > 0))
        {
            var taken = plan.FromCurrent.Concat(plan.AddedFromCurrent).Concat(plan.SaleFromCurrent).Distinct().ToList();
            var sources = await context.PlatformCatalogCourses.AsNoTracking()
                .Where(c => c.VersionId == plan.Current.Id && taken.Contains(c.CourseId))
                .ToDictionaryAsync(c => c.CourseId);
            var copies = new Dictionary<Guid, Guid>();

            // The draft's row of the course stays (same id); its fields and content are replaced, its price is kept
            // unless the version in use changed the price and the draft did not (merged on its own below).
            var replaced = rows.Where(r => plan.FromCurrent.Contains(r.CourseId)).ToList();
            var replacedIds = replaced.Select(r => r.Id).ToList();
            var oldModules = await context.PlatformCourseModules.Where(m => replacedIds.Contains(m.CatalogCourseId)).Select(m => m.Id).ToListAsync();
            await editor.RemoveModulesAsync(oldModules);
            foreach (var row in replaced)
            {
                var source = sources[row.CourseId];
                var (price, salesStatus) = (row.Price, row.SalesStatus);
                PlatformCatalogEditor.CopyFields(source, row);
                (row.Price, row.SalesStatus) = (price, salesStatus);
                copies[source.Id] = row.Id;
            }

            foreach (var row in rows.Where(r => plan.SaleFromCurrent.Contains(r.CourseId)))
            {
                var source = sources[row.CourseId];
                (row.Price, row.SalesStatus) = (source.Price, source.SalesStatus);
            }

            // Basic courses stay free whatever level the merged content gives.
            foreach (var row in replaced.Where(r => r.Level == PlatformCatalog.MinLevel))
            {
                row.Price = 0;
            }

            foreach (var courseId in plan.AddedFromCurrent)
            {
                var source = sources[courseId];
                var row = new PlatformCatalogCourse { VersionId = draft.Id, CourseId = courseId, ChangeKind = PlatformCatalog.ChangeKind.Unchanged };
                PlatformCatalogEditor.CopyFields(source, row);
                context.PlatformCatalogCourses.Add(row);
                rows.Add(row);
                copies[source.Id] = row.Id;
            }

            await editor.CopyContentAsync(copies);
        }

        foreach (var row in rows)
        {
            row.ChangeKind = plan.Changes.GetValueOrDefault(row.CourseId, row.ChangeKind);
        }

        if (draft.VersionNo != plan.PublishAsVersionNo)
        {
            // The number is unique: a draft holding it moves to a free one first (its name does not change).
            var holder = await context.PlatformCatalogVersions.FirstOrDefaultAsync(v => v.VersionNo == plan.PublishAsVersionNo && v.Id != draft.Id);
            if (holder != null)
            {
                var free = await context.PlatformCatalogVersions.MaxAsync(v => v.VersionNo) + 1;
                var heldCourses = await context.PlatformCourses.Where(c => c.VersionNo == holder.VersionNo).ToListAsync();
                heldCourses.ForEach(c => c.VersionNo = free); // courses added in that draft, not published yet
                holder.VersionNo = free;
                await context.SaveChangesAsync();
            }
        }

        draft.VersionNo = plan.PublishAsVersionNo;
        await context.SaveChangesAsync();
    }
}
