using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Entities;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// One audit entry PLATFORM_CATALOG_PRICES_UPDATED per save that changed a course's price or sales status in a draft,
/// wherever it came from: the price page, the course info form or an undo / redo in the builder.
/// </summary>
public static class PlatformPriceAudit
{
    public sealed record Change(string Code, long From, long To, string SalesFrom, string SalesTo);

    /// <summary>The change of one course, or null when its price and sales status stayed.</summary>
    public static Change? Of(string code, (long Price, string SalesStatus) before, PlatformCatalogCourse after) =>
        before.Price == after.Price && before.SalesStatus == after.SalesStatus
            ? null
            : new Change(code, before.Price, after.Price, before.SalesStatus, after.SalesStatus);

    /// <summary>Best effort, after the main save (see <see cref="IAuditService"/>).</summary>
    public static async Task LogAsync(
        IApplicationDbContext context, IAuditService audit, PlatformCatalogVersion draft, IReadOnlyCollection<Change> changes, string source)
    {
        if (changes.Count == 0) return;
        var name = await PlatformCatalogVersionName.OfAsync(context, draft);
        await audit.LogAsync(
            "PLATFORM_CATALOG_PRICES_UPDATED",
            "platform_catalog_versions",
            draft.Id,
            newValues: new
            {
                versionNo = draft.VersionNo,
                source,
                changes = changes.Select(c => new { code = c.Code, from = c.From, to = c.To, salesFrom = c.SalesFrom, salesTo = c.SalesTo }),
            },
            entityLabel: $"Phiên bản {name} · {changes.Count} khóa");
    }
}
