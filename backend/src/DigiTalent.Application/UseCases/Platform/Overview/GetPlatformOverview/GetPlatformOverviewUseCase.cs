using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Platform.Common;
using DigiTalent.Application.UseCases.Platform.Organizations;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Overview;

public class GetPlatformOverviewUseCase : IUseCase<GetPlatformOverviewUseCaseInput, GetPlatformOverviewUseCaseOutput>
{
    private static readonly TimeSpan EndingSoon = TimeSpan.FromDays(2);
    /// <summary>Months are counted in Vietnam time (UTC+7), as the admins read them.</summary>
    private static readonly TimeSpan Vietnam = TimeSpan.FromHours(7);

    private readonly IApplicationDbContext _context;
    private readonly TimeProvider _clock;

    public GetPlatformOverviewUseCase(IApplicationDbContext context, TimeProvider clock)
    {
        _context = context;
        _clock = clock;
    }

    public async Task<GetPlatformOverviewUseCaseOutput> ExecuteAsync(GetPlatformOverviewUseCaseInput input)
    {
        var now = _clock.GetUtcNow();
        var sevenDaysAgo = now.AddDays(-7);
        var organizations = await PlatformOrganizationReader.ReadAllAsync(_context);
        var courses = await PlatformCatalogReader.ReadCoursesAsync(_context);
        var frameworks = await _context.PlatformFrameworks.AsNoTracking()
            .Where(f => f.Status != Statuses.PlatformFramework.Archived).ToListAsync();
        var frameworkIds = frameworks.Select(f => f.Id).ToList();
        var domains = await _context.PlatformFrameworkDomains.AsNoTracking()
            .Where(d => frameworkIds.Contains(d.FrameworkId) && d.Status == Statuses.PlatformFrameworkDomain.Active).ToListAsync();
        var versions = await _context.PlatformCatalogVersions.AsNoTracking()
            .Where(v => v.Status != Statuses.PlatformCatalogVersion.Retired).ToListAsync();
        var current = versions.FirstOrDefault(v => v.Status == Statuses.PlatformCatalogVersion.Current);
        var draft = versions.Where(v => v.Status == Statuses.PlatformCatalogVersion.Draft).MaxBy(v => v.VersionNo); // the newest open draft
        var draftChanges = draft == null
            ? new List<string>()
            : await _context.PlatformCatalogCourses.AsNoTracking()
                .Where(c => c.VersionId == draft.Id && c.ChangeKind != PlatformCatalog.ChangeKind.Unchanged)
                .Select(c => c.ChangeKind).ToListAsync();
        var trials = await _context.UserSubscriptions.AsNoTracking()
            .Where(s => s.Status == UserSubscriptionStatuses.Trialing && s.TrialEndsAt != null && s.TrialEndsAt > now)
            .Select(s => s.TrialEndsAt!.Value)
            .ToListAsync();
        var paid = organizations.Count(o => o.Stage == PlatformOrganizationStages.Paid);
        var activity = await PlatformCustomerLeaders.ActivityAsync(_context, organizations, now);
        // Bought and started none of the courses bought: the one waiting longest (first purchase) first.
        var idleBuyers = organizations.Where(o => o.CoursesPurchased > 0 && o.PurchasedCoursesStarted == 0)
            .OrderBy(o => o.FirstPurchaseAt).ThenByDescending(o => o.CoursesPurchased).ThenBy(o => o.Name).ToList();

        // This month and the one before, for the trend of the revenue and of the paying customers.
        var local = now.ToOffset(Vietnam);
        var monthStart = new DateTimeOffset(local.Year, local.Month, 1, 0, 0, 0, Vietnam);
        var lastMonthStart = monthStart.AddMonths(-1);
        var orders = await _context.CourseOrders.AsNoTracking()
            .Select(o => new { o.OrganizationId, o.Amount, o.CreatedAt }).ToListAsync();
        var thisMonth = orders.Where(o => o.CreatedAt >= monthStart).ToList();

        return new GetPlatformOverviewUseCaseOutput
        {
            OrganizationCount = organizations.Count,
            PaidOrganizationCount = paid,
            TrialOrganizationCount = organizations.Count - paid,
            SuspendedOrganizationCount = organizations.Count(o => o.Status == Statuses.Organization.Suspended),
            ConversionRate = organizations.Count == 0 ? 0 : Math.Round(paid * 100.0 / organizations.Count, 1),
            UserCount = await _context.Users.CountAsync(),
            EmployeeCount = organizations.Sum(o => o.EmployeeCount),
            RecentUsers7d = await _context.Users.CountAsync(u => u.CreatedAt >= sevenDaysAgo),
            RecentEmployees7d = await _context.Employees.AsNoTracking()
                .CountAsync(e => e.Status != Statuses.Employee.Archived && e.CreatedAt >= sevenDaysAgo),
            LockedUserCount = await _context.Users.CountAsync(u => u.Status == Statuses.User.Locked && u.LockedUntil == null),
            TrialUserCount = trials.Count,
            TrialEndingSoonCount = trials.Count(end => end - now <= EndingSoon),
            FrameworkCount = frameworks.Count,
            DraftFrameworkCount = frameworks.Count(f => f.Status == Statuses.PlatformFramework.Draft),
            FrameworkHasDraft = domains.Any(d => d.DraftDescription != d.PublishedDescription),
            DomainCount = domains.Count,
            CurrentVersionNo = current?.VersionNo,
            CurrentVersionPublishedAt = current?.PublishedAt,
            DraftVersionNo = draft?.VersionNo,
            DraftNewCourseCount = draftChanges.Count(c => c == PlatformCatalog.ChangeKind.New),
            DraftEditedCourseCount = draftChanges.Count(c => c == PlatformCatalog.ChangeKind.Edited),
            CourseCount = courses.Count,
            PausedCourseCount = courses.Count(c => c.SalesStatus == Statuses.PlatformCourseSales.Paused),
            QuestionCount = courses.Sum(c => c.QuestionCount),
            PurchaseCount = courses.Sum(c => c.PurchaseCount),
            Revenue = courses.Sum(c => c.Revenue),
            RevenueThisMonth = thisMonth.Sum(o => o.Amount),
            RevenueLastMonth = orders.Where(o => o.CreatedAt >= lastMonthStart && o.CreatedAt < monthStart).Sum(o => o.Amount),
            PurchasesThisMonth = thisMonth.Count,
            NewPaidOrganizationsThisMonth = orders.GroupBy(o => o.OrganizationId).Count(g => g.Min(o => o.CreatedAt) >= monthStart),
            PaidCourseCount = courses.Where(c => !c.IsFree).Select(c => CourseCodes.Canonical(c.Code)).Distinct().Count(),
            TopBuyers = await PlatformCustomerLeaders.TopBuyersAsync(_context, organizations),
            MostActive = activity.MostActive,
            ActivityWeeks = activity.Weeks.ToList(),
            ActiveLearners30d = activity.ActiveLearners30d,
            ActiveOrganizations30d = activity.ActiveOrganizations30d,
            WeeklyActiveLearners = activity.WeeklyActiveLearners.ToList(),
            OrganizationsWithNoPurchasedCourseStarted = idleBuyers.Take(5).ToList(),
            OrganizationsWithNoPurchasedCourseStartedCount = idleBuyers.Count,
            RecentOrganizations = organizations.OrderByDescending(o => o.CreatedAt).Take(5).ToList(),
            RecentActivity = await PlatformAuditReader.Query(_context).Where(l => l.OrganizationId == null).Take(6).ToListAsync(),
        };
    }
}
