using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Organizations;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Overview;

/// <summary>A company among those that bought the most courses.</summary>
public class PlatformTopBuyerItem
{
    public Guid OrganizationId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public int EmployeeCount { get; set; }
    /// <summary>Distinct paid courses bought.</summary>
    public int CoursesPurchased { get; set; }
    public long Revenue { get; set; }
    /// <summary>Canonical codes of the courses bought (M1-I, M3-A…).</summary>
    public List<string> CourseCodes { get; set; } = new();
    public DateTimeOffset LastPurchaseAt { get; set; }
}

/// <summary>A company among those whose employees learn the most now.</summary>
public class PlatformActiveOrganizationItem
{
    public Guid OrganizationId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public string Stage { get; set; } = string.Empty;
    public int EmployeeCount { get; set; }
    /// <summary>Employees who learned something in the last 30 days.</summary>
    public int ActiveLearners30d { get; set; }
    /// <summary>Courses finished (final approved) in the last 30 days.</summary>
    public int Completions30d { get; set; }
    /// <summary>Employees who learned something each week, oldest first (see <see cref="GetPlatformOverviewUseCaseOutput.ActivityWeeks"/>).</summary>
    public int[] WeeklyActiveLearners { get; set; } = Array.Empty<int>();
}

/// <summary>
/// The customers that stand out on the platform overview: the companies that bought the most courses, and the ones
/// whose employees learn the most now. "Learning" = an employee opened a page of a course, took a module quiz, sent a
/// course final, or started or finished a course (every one of them hangs on an enrollment).
/// </summary>
internal static class PlatformCustomerLeaders
{
    public const int Limit = 5;
    public const int Weeks = 8;
    public const int ActiveDays = 30;

    public static async Task<List<PlatformTopBuyerItem>> TopBuyersAsync(
        IApplicationDbContext context, IReadOnlyList<PlatformOrganizationItem> organizations)
    {
        var orders = (await (
                from order in context.CourseOrders.AsNoTracking()
                join course in context.PlatformCourses.AsNoTracking() on order.CourseId equals course.Id
                select new { order.OrganizationId, course.Code, order.CreatedAt })
            .ToListAsync())
            .ToLookup(o => o.OrganizationId);

        return organizations.Where(o => orders[o.Id].Any())
            .Select(o => new PlatformTopBuyerItem
            {
                OrganizationId = o.Id,
                Name = o.Name,
                Status = o.Status,
                EmployeeCount = o.EmployeeCount,
                CoursesPurchased = o.CoursesPurchased,
                Revenue = o.Revenue,
                CourseCodes = orders[o.Id].Select(r => CourseCodes.Canonical(r.Code)).Distinct().Order().ToList(),
                LastPurchaseAt = orders[o.Id].Max(r => r.CreatedAt),
            })
            .OrderByDescending(b => b.CoursesPurchased).ThenByDescending(b => b.Revenue).ThenByDescending(b => b.LastPurchaseAt)
            .Take(Limit)
            .ToList();
    }

    public sealed record Activity(
        IReadOnlyList<DateOnly> Weeks,
        List<PlatformActiveOrganizationItem> MostActive,
        int ActiveLearners30d,
        int ActiveOrganizations30d,
        IReadOnlyList<int> WeeklyActiveLearners);

    public static async Task<Activity> ActivityAsync(
        IApplicationDbContext context, IReadOnlyList<PlatformOrganizationItem> organizations, DateTimeOffset now)
    {
        var thisWeek = WeekStart(DateOnly.FromDateTime(now.UtcDateTime));
        var weeks = Enumerable.Range(0, Weeks).Select(i => thisWeek.AddDays(-7 * (Weeks - 1 - i))).ToList();
        var since = new DateTimeOffset(weeks[0].ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var recent = now.AddDays(-ActiveDays);
        if (recent < since) since = recent;

        var events = new List<(Guid Organization, Guid Employee, DateTimeOffset At)>();
        void Add(Guid organization, Guid employee, params DateTimeOffset?[] times)
        {
            foreach (var at in times)
                if (at is { } value && value >= since && value <= now) events.Add((organization, employee, value));
        }

        var enrollments = await (
                from enrollment in context.Enrollments.AsNoTracking()
                join employee in context.Employees.AsNoTracking() on enrollment.EmployeeId equals employee.Id
                where employee.Status != Statuses.Employee.Archived
                    && (enrollment.StartedAt >= since || enrollment.CompletedAt >= since)
                select new { employee.OrganizationId, EmployeeId = employee.Id, enrollment.Status, enrollment.StartedAt, enrollment.CompletedAt })
            .ToListAsync();
        foreach (var row in enrollments) Add(row.OrganizationId, row.EmployeeId, row.StartedAt, row.CompletedAt);

        var pages = await (
                from progress in context.LessonProgresses.AsNoTracking()
                join enrollment in context.Enrollments.AsNoTracking() on progress.EnrollmentId equals enrollment.Id
                join employee in context.Employees.AsNoTracking() on enrollment.EmployeeId equals employee.Id
                where employee.Status != Statuses.Employee.Archived
                    && (progress.CreatedAt >= since || progress.LastAccessedAt >= since || progress.CompletedAt >= since)
                select new { employee.OrganizationId, EmployeeId = employee.Id, progress.CreatedAt, progress.LastAccessedAt, progress.CompletedAt })
            .ToListAsync();
        foreach (var row in pages) Add(row.OrganizationId, row.EmployeeId, row.CreatedAt, row.LastAccessedAt, row.CompletedAt);

        var attempts = await (
                from attempt in context.AssessmentAttempts.AsNoTracking()
                join enrollment in context.Enrollments.AsNoTracking() on attempt.EnrollmentId equals enrollment.Id
                join employee in context.Employees.AsNoTracking() on enrollment.EmployeeId equals employee.Id
                where employee.Status != Statuses.Employee.Archived && (attempt.StartedAt >= since || attempt.SubmittedAt >= since)
                select new { employee.OrganizationId, EmployeeId = employee.Id, attempt.StartedAt, attempt.SubmittedAt })
            .ToListAsync();
        foreach (var row in attempts) Add(row.OrganizationId, row.EmployeeId, row.StartedAt, row.SubmittedAt);

        var finals = await (
                from submission in context.CourseFinalSubmissions.AsNoTracking()
                join enrollment in context.Enrollments.AsNoTracking() on submission.EnrollmentId equals enrollment.Id
                join employee in context.Employees.AsNoTracking() on enrollment.EmployeeId equals employee.Id
                where employee.Status != Statuses.Employee.Archived && submission.SubmittedAt >= since
                select new { employee.OrganizationId, EmployeeId = employee.Id, submission.SubmittedAt })
            .ToListAsync();
        foreach (var row in finals) Add(row.OrganizationId, row.EmployeeId, row.SubmittedAt);

        var completions = enrollments
            .Where(e => e.Status == Statuses.Enrollment.Completed && e.CompletedAt >= recent)
            .GroupBy(e => e.OrganizationId)
            .ToDictionary(g => g.Key, g => g.Count());
        var byOrganization = events.ToLookup(e => e.Organization);

        var active = organizations.Select(o =>
            {
                var own = byOrganization[o.Id].ToList();
                return new PlatformActiveOrganizationItem
                {
                    OrganizationId = o.Id,
                    Name = o.Name,
                    Status = o.Status,
                    Stage = o.Stage,
                    EmployeeCount = o.EmployeeCount,
                    ActiveLearners30d = own.Where(e => e.At >= recent).Select(e => e.Employee).Distinct().Count(),
                    Completions30d = completions.GetValueOrDefault(o.Id),
                    WeeklyActiveLearners = weeks
                        .Select(week => own.Where(e => WeekStart(DateOnly.FromDateTime(e.At.UtcDateTime)) == week)
                            .Select(e => e.Employee).Distinct().Count())
                        .ToArray(),
                };
            })
            .Where(o => o.ActiveLearners30d > 0)
            .ToList();

        return new Activity(
            weeks,
            active
                .OrderByDescending(o => o.ActiveLearners30d)
                .ThenByDescending(o => o.Completions30d)
                .ThenByDescending(o => o.EmployeeCount == 0 ? 0 : (double)o.ActiveLearners30d / o.EmployeeCount)
                .ThenBy(o => o.Name)
                .Take(Limit)
                .ToList(),
            events.Where(e => e.At >= recent).Select(e => e.Employee).Distinct().Count(),
            active.Count,
            weeks.Select(week => events.Where(e => WeekStart(DateOnly.FromDateTime(e.At.UtcDateTime)) == week)
                .Select(e => e.Employee).Distinct().Count()).ToList());
    }

    /// <summary>Monday of the week (weeks start on Monday, UTC, as on the owner's overview).</summary>
    private static DateOnly WeekStart(DateOnly day) => day.AddDays(-(((int)day.DayOfWeek + 6) % 7));
}
