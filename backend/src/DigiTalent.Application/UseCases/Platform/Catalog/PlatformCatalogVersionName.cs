using System.Globalization;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// How a catalog version is named to people, never "v3" (mirrors the console's <c>console/lib/version-name.ts</c>):
/// a published version by its number ("3", the number companies see), a draft after the version it was copied from
/// and its place, by creation time, among the versions copied from it ("1.2" = the second one copied from version 1, a
/// published one included). The first draft copied from a newly published version is ".1" whatever older drafts are
/// open; publishing moves draft numbers (<see cref="PlatformDraftMerge"/>) but never creation times, so no name changes.
/// </summary>
public static class PlatformCatalogVersionName
{
    /// <param name="place">1 + the versions copied from the same version that were created earlier.</param>
    public static string Of(int versionNo, string status, int? basedOnVersionNo, int place) =>
        status == Statuses.PlatformCatalogVersion.Draft && basedOnVersionNo is { } basedOn
            ? $"{basedOn}.{place}"
            : versionNo.ToString(CultureInfo.InvariantCulture);

    /// <summary>The name of a version row; a draft's base and place are looked up.</summary>
    public static async Task<string> OfAsync(IApplicationDbContext context, PlatformCatalogVersion version, CancellationToken cancellationToken = default)
    {
        if (version.Status != Statuses.PlatformCatalogVersion.Draft || version.BasedOnVersionId is not { } baseId)
        {
            return Of(version.VersionNo, version.Status, null, 1);
        }

        var basedOn = await context.PlatformCatalogVersions.Where(v => v.Id == baseId).Select(v => (int?)v.VersionNo).FirstOrDefaultAsync(cancellationToken);
        var before = await context.PlatformCatalogVersions.CountAsync(
            v => v.BasedOnVersionId == baseId && v.Id != version.Id
                 && (v.CreatedAt < version.CreatedAt || (v.CreatedAt == version.CreatedAt && v.VersionNo < version.VersionNo)),
            cancellationToken);
        return Of(version.VersionNo, version.Status, basedOn, before + 1);
    }
}
