using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Competency.Common;
using DigiTalent.Application.UseCases.JobArchitecture.JobPositions;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Reports.GetCourseProgress;

/// <summary>
/// How far the employees in scope are in the courses the organization has (OW-01 Tổng quan, OW-21 Khoảng trống năng
/// lực). A course is owned when it is Basic (free) or bought; a bought course is open to every employee.
///   - The people who must learn a course = the active employees whose position requires its domain at its level or
///     above (Khung năng lực số, else the position standard), as on the employee's roadmap (PATH).
///   - Each employee × course counts its best enrollment that is not cancelled (a relearn cancels the old ones):
///     COMPLETED (final approved) → REVIEW (final submitted) → LEARNING (started) → NOT_STARTED.
///   - Progress = share of modules passed, as the learner sees it.
/// </summary>
public sealed class GetCourseProgressUseCase(
    IApplicationDbContext context,
    ICurrentUser user,
    EmployeeScope scope,
    PulseCatalogReader catalog) : IUseCase<GetCourseProgressInput, GetCourseProgressOutput>
{
    private static readonly string[] DomainCodes = ["TT02_D1", "TT02_D2", "TT02_D3", "TT02_D4", "TT02_D5", "TT02_D6"];

    public Task<GetCourseProgressOutput> ExecuteAsync(GetCourseProgressInput input) =>
        ReadAsync(scope.VisibleEmployees());

    internal async Task<GetCourseProgressOutput> ReadAsync(IQueryable<Employee> employees)
    {
        var organizationId = user.GetRequiredOrganizationId();
        var placements = await EffectiveJobPositions.Resolve(context,
                employees.AsNoTracking().Where(e => e.Status == Statuses.Employee.Active))
            .OrderBy(row => row.Employee.FullName).ThenBy(row => row.Employee.Id)
            .Select(row => new { row.Employee.Id, row.Employee.FullName, row.PositionId })
            .ToListAsync();

        var domains = (await context.CompetencyCategories.AsNoTracking()
                .Where(c => c.OrganizationId == organizationId && DomainCodes.Contains(c.Code))
                .Select(c => new { c.Id, c.Code }).ToListAsync())
            .ToDictionary(c => c.Id, c => int.Parse(c.Code[^1..]));
        var purchased = await CourseOwnership.PurchasedCodesAsync(context, organizationId);
        var courses = (await catalog.LoadAsync(organizationId))
            .Where(c => domains.ContainsKey(c.CategoryId) && c.Tier is >= 1 and <= PulseRules.MaxLevel)
            .Select(c => new StandardCourse(c.CourseId, CourseCodes.Canonical(c.Code), c.Title, c.CategoryId, domains[c.CategoryId], c.Tier,
                c.Tier == 1 || purchased.Contains(CourseCodes.Canonical(c.Code))))
            .OrderBy(c => c.Domain).ThenBy(c => c.Level).ToList();
        var byCode = courses.ToDictionary(c => c.Code, StringComparer.OrdinalIgnoreCase);

        var positionIds = placements.Where(p => p.PositionId != null).Select(p => p.PositionId!.Value).Distinct().ToList();
        var positionNames = await context.JobPositions.AsNoTracking()
            .Where(p => positionIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.Name);
        var targets = await new PositionTargetsReader(context).LoadAsync(organizationId, positionIds);

        var employeeIds = placements.Select(p => p.Id).ToList();
        var enrollments = (await (
                from enrollment in context.Enrollments.AsNoTracking()
                join course in context.Courses.AsNoTracking() on enrollment.CourseId equals course.Id
                where employeeIds.Contains(enrollment.EmployeeId) && course.OrganizationId == organizationId
                    && enrollment.Status != Statuses.Enrollment.Cancelled
                select new Opened(enrollment.Id, enrollment.EmployeeId, course.Code, enrollment.Status, enrollment.ProgressPercent,
                    enrollment.StartedAt, enrollment.CompletedAt))
            .ToListAsync())
            .Where(e => byCode.ContainsKey(CourseCodes.Canonical(e.Code)))
            .GroupBy(e => (e.EmployeeId, Code: CourseCodes.Canonical(e.Code).ToUpperInvariant()))
            .ToDictionary(g => g.Key, g => g.OrderByDescending(e => Rank(e.Status)).ThenByDescending(e => e.ProgressPercent).First());
        var chosenIds = enrollments.Values.Select(e => e.Id).ToList();
        var lastOpened = await context.LessonProgresses.AsNoTracking()
            .Where(p => chosenIds.Contains(p.EnrollmentId) && p.LastAccessedAt != null)
            .GroupBy(p => p.EnrollmentId)
            .Select(g => new { EnrollmentId = g.Key, At = g.Max(p => p.LastAccessedAt) })
            .ToDictionaryAsync(row => row.EnrollmentId, row => row.At);

        var learners = new List<CourseProgressLearner>();
        foreach (var person in placements)
        {
            var levels = person.PositionId is Guid positionId ? targets.GetValueOrDefault(positionId)?.Levels : null;
            foreach (var course in courses.Where(c => c.Owned))
            {
                var required = levels != null && levels.GetValueOrDefault(course.CategoryId) >= course.Level;
                var opened = enrollments.GetValueOrDefault((person.Id, course.Code.ToUpperInvariant()));
                var stage = opened == null ? CourseProgressStages.NotStarted : StageOf(opened.Status);
                if (!required && stage == CourseProgressStages.NotStarted) continue;
                learners.Add(new CourseProgressLearner(
                    person.Id, person.FullName, person.PositionId,
                    person.PositionId is Guid id ? positionNames.GetValueOrDefault(id) : null,
                    course.Code, stage,
                    stage == CourseProgressStages.Completed ? 100 : (int)Math.Round(opened?.ProgressPercent ?? 0, MidpointRounding.AwayFromZero),
                    required,
                    opened == null ? null : Latest(lastOpened.GetValueOrDefault(opened.Id), opened.StartedAt, opened.CompletedAt)));
            }
        }

        var byCourse = learners.ToLookup(l => l.CourseCode, StringComparer.OrdinalIgnoreCase);
        var rows = courses.Select(course =>
        {
            var on = byCourse[course.Code].ToList();
            var required = on.Where(l => l.Required).ToList();
            var learning = required.Where(l => l.Stage == CourseProgressStages.Learning).ToList();
            // A course not owned has no rows: who must learn it comes from the position levels alone.
            var mustLearn = course.Owned ? required.Count : placements.Count(person =>
                person.PositionId is Guid positionId
                && targets.GetValueOrDefault(positionId)?.Levels.GetValueOrDefault(course.CategoryId) >= course.Level);
            return new CourseProgressCourse(
                course.CourseId, course.Code, course.Title, course.Domain, course.Level, course.Owned,
                mustLearn,
                required.Count(l => l.Stage == CourseProgressStages.Completed),
                required.Count(l => l.Stage == CourseProgressStages.Review),
                learning.Count,
                course.Owned ? required.Count(l => l.Stage == CourseProgressStages.NotStarted) : mustLearn,
                learning.Count == 0 ? 0 : (int)Math.Round(learning.Average(l => l.ProgressPercent), MidpointRounding.AwayFromZero),
                on.Count(l => !l.Required && l.Stage != CourseProgressStages.NotStarted));
        }).ToList();

        return new GetCourseProgressOutput(placements.Count, rows, learners);
    }

    private static int Rank(string status) => status switch
    {
        Statuses.Enrollment.Completed => 3,
        Statuses.Enrollment.ReadyForAssessment => 2,
        Statuses.Enrollment.InProgress => 1,
        _ => 0,
    };

    private static string StageOf(string status) => status switch
    {
        Statuses.Enrollment.Completed => CourseProgressStages.Completed,
        Statuses.Enrollment.ReadyForAssessment => CourseProgressStages.Review,
        Statuses.Enrollment.InProgress => CourseProgressStages.Learning,
        _ => CourseProgressStages.NotStarted,
    };

    /// <summary>The latest of the values, nulls skipped; null when all are null.</summary>
    private static DateTimeOffset? Latest(params DateTimeOffset?[] values) => values.Max();

    private sealed record StandardCourse(Guid CourseId, string Code, string Title, Guid CategoryId, int Domain, int Level, bool Owned);

    private sealed record Opened(Guid Id, Guid EmployeeId, string Code, string Status, decimal ProgressPercent,
        DateTimeOffset? StartedAt, DateTimeOffset? CompletedAt);
}
