using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Common;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>Catalog versions (newest first) and the courses of one version.</summary>
public static class PlatformCatalogVersionReader
{
    public static async Task<PlatformCatalogVersionsOutput> ReadListAsync(IApplicationDbContext context)
    {
        var versions = await context.PlatformCatalogVersions.AsNoTracking().OrderByDescending(v => v.VersionNo).ToListAsync();
        var summaries = await SummarizeAsync(context, versions);
        return new PlatformCatalogVersionsOutput
        {
            Items = summaries,
            CurrentVersionNo = versions.FirstOrDefault(v => v.Status == Statuses.PlatformCatalogVersion.Current)?.VersionNo,
            DraftVersionNo = versions.FirstOrDefault(v => v.Status == Statuses.PlatformCatalogVersion.Draft)?.VersionNo,
            DraftVersionNos = versions.Where(v => v.Status == Statuses.PlatformCatalogVersion.Draft).Select(v => v.VersionNo).ToList(),
        };
    }

    public static async Task<PlatformCatalogVersionDetail> ReadDetailAsync(IApplicationDbContext context, int versionNo)
    {
        var version = await context.PlatformCatalogVersions.AsNoTracking().FirstOrDefaultAsync(v => v.VersionNo == versionNo)
                      ?? throw new NotFoundException("Không tìm thấy phiên bản này (có thể đã bị xóa).");
        var summary = (await SummarizeAsync(context, new List<PlatformCatalogVersion> { version })).Single();
        var sizes = await PlatformCatalogReader.ContentSizesAsync(context, version.Id);
        var copiedSales = await SalesOfAsync(context, version.BasedOnVersionId);
        var rows = await (
                from catalogCourse in context.PlatformCatalogCourses.AsNoTracking()
                join course in context.PlatformCourses on catalogCourse.CourseId equals course.Id
                join domain in context.PlatformFrameworkDomains on catalogCourse.DomainId equals domain.Id
                join framework in context.PlatformFrameworks on domain.FrameworkId equals framework.Id
                where catalogCourse.VersionId == version.Id
                orderby framework.SortOrder, domain.SortOrder, catalogCourse.Level, course.Code
                select new { CatalogCourse = catalogCourse, course.Code, Domain = domain, Framework = framework })
            .ToListAsync();

        return new PlatformCatalogVersionDetail
        {
            Version = summary,
            Editable = version.Status == Statuses.PlatformCatalogVersion.Draft,
            Courses = rows.Select(r =>
            {
                var size = sizes.GetValueOrDefault(r.CatalogCourse.CourseId);
                var copied = copiedSales.TryGetValue(r.CatalogCourse.CourseId, out var sale) ? sale : (PlatformSale?)null;
                return new PlatformCatalogCourseRow
                {
                    CourseId = r.CatalogCourse.CourseId,
                    Code = r.Code,
                    Title = r.CatalogCourse.Title,
                    FrameworkId = r.Framework.Id,
                    FrameworkName = r.Framework.Name,
                    DomainId = r.Domain.Id,
                    DomainName = r.Domain.Name,
                    Level = r.CatalogCourse.Level,
                    LevelName = PlatformCatalog.LevelName(r.CatalogCourse.Level),
                    ModuleCount = size.Modules,
                    QuestionCount = size.Questions,
                    Price = r.CatalogCourse.Price,
                    SalesStatus = r.CatalogCourse.SalesStatus,
                    ChangeKind = r.CatalogCourse.ChangeKind,
                    PreviousPrice = copied is { } before && before != new PlatformSale(r.CatalogCourse.Price, r.CatalogCourse.SalesStatus) ? before.Price : null,
                    PriceChanged = copied is { } was && was != new PlatformSale(r.CatalogCourse.Price, r.CatalogCourse.SalesStatus),
                };
            }).ToList(),
        };
    }

    /// <summary>Price and sales status of every course of a version (none for no version), by course id.</summary>
    private static async Task<Dictionary<Guid, PlatformSale>> SalesOfAsync(IApplicationDbContext context, Guid? versionId) =>
        versionId is not { } id
            ? new Dictionary<Guid, PlatformSale>()
            : await context.PlatformCatalogCourses.AsNoTracking().Where(c => c.VersionId == id)
                .ToDictionaryAsync(c => c.CourseId, c => new PlatformSale(c.Price, c.SalesStatus));

    private static async Task<List<PlatformCatalogVersionSummary>> SummarizeAsync(IApplicationDbContext context, List<PlatformCatalogVersion> versions)
    {
        var ids = versions.Select(v => v.Id).ToList();
        var courses = await (
                from catalogCourse in context.PlatformCatalogCourses.AsNoTracking()
                join domain in context.PlatformFrameworkDomains on catalogCourse.DomainId equals domain.Id
                where ids.Contains(catalogCourse.VersionId)
                select new { catalogCourse.VersionId, catalogCourse.CourseId, catalogCourse.ChangeKind, catalogCourse.Price, catalogCourse.SalesStatus, domain.FrameworkId })
            .ToListAsync();
        // Prices of the versions they were copied from, to count the courses priced anew (a price is not content).
        var baseIds = versions.Where(v => v.BasedOnVersionId != null).Select(v => v.BasedOnVersionId!.Value).Distinct().ToList();
        var baseSales = (await context.PlatformCatalogCourses.AsNoTracking().Where(c => baseIds.Contains(c.VersionId))
                .Select(c => new { c.VersionId, c.CourseId, c.Price, c.SalesStatus }).ToListAsync())
            .ToDictionary(c => (c.VersionId, c.CourseId), c => new PlatformSale(c.Price, c.SalesStatus));
        var userIds = versions.Where(v => v.PublishedByUserId != null).Select(v => v.PublishedByUserId!.Value)
            .Concat(versions.Where(v => v.CreatedByUserId != null).Select(v => v.CreatedByUserId!.Value))
            .Distinct().ToList();
        var emails = await context.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.Email);
        var numbers = await context.PlatformCatalogVersions.AsNoTracking().ToDictionaryAsync(v => v.Id, v => v.VersionNo);
        var current = await context.PlatformCatalogVersions.AsNoTracking()
            .Where(v => v.Status == Statuses.PlatformCatalogVersion.Current).Select(v => (int?)v.VersionNo).FirstOrDefaultAsync();
        var inUse = new Dictionary<int, int>();
        if (current is { } currentNo)
        {
            var applier = new PlatformCatalogApplier(context);
            inUse = (await applier.VersionsAsync(await applier.OrganizationsAsync(), currentNo)).Values
                .GroupBy(no => no).ToDictionary(g => g.Key, g => g.Count());
        }

        return versions.Select(v =>
        {
            var own = courses.Where(c => c.VersionId == v.Id).ToList();
            return new PlatformCatalogVersionSummary
            {
                VersionId = v.Id,
                VersionNo = v.VersionNo,
                Status = v.Status,
                BasedOnVersionNo = v.BasedOnVersionId is { } basedOn && numbers.TryGetValue(basedOn, out var no) ? no : null,
                ReleaseNote = v.ReleaseNote,
                CreatedAt = v.CreatedAt,
                PublishedAt = v.PublishedAt,
                PublishedByEmail = v.PublishedByUserId is { } user && emails.TryGetValue(user, out var email) ? email : null,
                CreatedByEmail = v.CreatedByUserId is { } author && emails.TryGetValue(author, out var authorEmail) ? authorEmail : null,
                CourseCount = own.Count,
                FrameworkCount = own.Select(c => c.FrameworkId).Distinct().Count(),
                NewCount = own.Count(c => c.ChangeKind == PlatformCatalog.ChangeKind.New),
                EditedCount = own.Count(c => c.ChangeKind == PlatformCatalog.ChangeKind.Edited),
                PriceChangedCount = v.BasedOnVersionId is { } copiedFrom
                    ? own.Count(c => baseSales.TryGetValue((copiedFrom, c.CourseId), out var was) && was != new PlatformSale(c.Price, c.SalesStatus))
                    : 0,
                OrganizationCount = inUse.GetValueOrDefault(v.VersionNo),
            };
        }).ToList();
    }
}
