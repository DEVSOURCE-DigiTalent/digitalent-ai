using DigiTalent.Application.UseCases.Platform.Organizations;

namespace DigiTalent.Application.UseCases.Platform.Overview;

/// <summary>
/// Platform Admin / Tổng quan: customers (trial vs paid), the catalog version in use and the draft, trial users and
/// recent support activity.
/// </summary>
public class GetPlatformOverviewUseCaseOutput
{
    public int OrganizationCount { get; set; }
    public int TrialOrganizationCount { get; set; }
    public int PaidOrganizationCount { get; set; }
    public int SuspendedOrganizationCount { get; set; }
    /// <summary>Paid / all organizations, 0..100 (one decimal).</summary>
    public double ConversionRate { get; set; }
    public int UserCount { get; set; }
    public int EmployeeCount { get; set; }
    public int RecentUsers7d { get; set; }
    public int RecentEmployees7d { get; set; }
    public int LockedUserCount { get; set; }
    /// <summary>Individual learners in their trial now, and those whose trial ends within 2 days.</summary>
    public int TrialUserCount { get; set; }
    public int TrialEndingSoonCount { get; set; }
    public int FrameworkCount { get; set; }
    public int DraftFrameworkCount { get; set; }
    /// <summary>A framework has unpublished domain descriptions.</summary>
    public bool FrameworkHasDraft { get; set; }
    public int DomainCount { get; set; }
    /// <summary>Catalog version in use (the anchor) and when it was published.</summary>
    public int? CurrentVersionNo { get; set; }
    public DateTimeOffset? CurrentVersionPublishedAt { get; set; }
    public int? DraftVersionNo { get; set; }
    public int DraftNewCourseCount { get; set; }
    public int DraftEditedCourseCount { get; set; }
    public int CourseCount { get; set; }
    public int PausedCourseCount { get; set; }
    public int QuestionCount { get; set; }
    /// <summary>Course purchases (one organization buying one course).</summary>
    public int PurchaseCount { get; set; }
    public long Revenue { get; set; }
    /// <summary>Course purchases this month and the month before (Vietnam time), and how many orders this month.</summary>
    public long RevenueThisMonth { get; set; }
    public long RevenueLastMonth { get; set; }
    public int PurchasesThisMonth { get; set; }
    /// <summary>Organizations whose first course purchase is this month.</summary>
    public int NewPaidOrganizationsThisMonth { get; set; }
    /// <summary>Paid courses a company can buy (Trung cấp and Nâng cao of every domain).</summary>
    public int PaidCourseCount { get; set; }
    /// <summary>The 5 companies that bought the most courses (then the largest amount).</summary>
    public List<PlatformTopBuyerItem> TopBuyers { get; set; } = new();
    /// <summary>The 5 companies with the most employees learning in the last 30 days.</summary>
    public List<PlatformActiveOrganizationItem> MostActive { get; set; } = new();
    /// <summary>Monday of each week of <see cref="PlatformActiveOrganizationItem.WeeklyActiveLearners"/>, oldest first.</summary>
    public List<DateOnly> ActivityWeeks { get; set; } = new();
    /// <summary>Employees of every company who learned something in the last 30 days, and their companies.</summary>
    public int ActiveLearners30d { get; set; }
    public int ActiveOrganizations30d { get; set; }
    /// <summary>Employees of every company who learned something each week of <see cref="ActivityWeeks"/>.</summary>
    public List<int> WeeklyActiveLearners { get; set; } = new();
    public List<PlatformOrganizationItem> OrganizationsWithNoPurchasedCourseStarted { get; set; } = new();
    public int OrganizationsWithNoPurchasedCourseStartedCount { get; set; }
    public List<PlatformOrganizationItem> RecentOrganizations { get; set; } = new();
    public List<PlatformAuditLogItem> RecentActivity { get; set; } = new();
}
