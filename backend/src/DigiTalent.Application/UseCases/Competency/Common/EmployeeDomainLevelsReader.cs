using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Application.UseCases.TrialProgram;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Competency.Common;

/// <summary>
/// Levels of employees per domain (competency category), before and after learning:
///   - <see cref="Baseline"/> = the first ready result of the survey (trial assessment) — the level "before learning";
///   - <see cref="Current"/> = the highest of that result, the tier of every course completed (final approved) and the
///     level confirmed by practical evidence — the level "now".
/// <see cref="SurveyedAt"/> = when the result counted as the baseline was reviewed (or submitted when scored at once).
/// <see cref="Learned"/> = "sau khóa" of a post-learning assessment (spec §9): the survey result raised by the tier of every
///     course completed (any revision, even an enrollment cancelled later, as for eligibility), before the given moment
///     when one is given per employee — never practical evidence.
/// </summary>
internal sealed record EmployeeDomainLevels(
    IReadOnlyDictionary<(Guid EmployeeId, Guid CategoryId), int> Baseline,
    IReadOnlyDictionary<(Guid EmployeeId, Guid CategoryId), int> Current,
    IReadOnlyDictionary<Guid, DateTimeOffset> SurveyedAt,
    IReadOnlyDictionary<(Guid EmployeeId, Guid CategoryId), int> Learned);

internal sealed class EmployeeDomainLevelsReader(IApplicationDbContext context, PulseCatalogReader catalog)
{
    /// <param name="learnedBefore">Per employee, the moment <see cref="EmployeeDomainLevels.Learned"/> stops counting courses.</param>
    public async Task<EmployeeDomainLevels> LoadAsync(
        Guid organizationId, IReadOnlyCollection<Guid> employeeIds, IReadOnlyCollection<Guid> categoryIds,
        IReadOnlyDictionary<Guid, DateTimeOffset>? learnedBefore = null)
    {
        var baseline = new Dictionary<(Guid EmployeeId, Guid CategoryId), int>();
        var current = new Dictionary<(Guid EmployeeId, Guid CategoryId), int>();
        var learned = new Dictionary<(Guid EmployeeId, Guid CategoryId), int>();
        var surveyedAt = new Dictionary<Guid, DateTimeOffset>();
        if (employeeIds.Count == 0) return new(baseline, current, surveyedAt, learned);

        var assessments = await context.TrialAssessments.AsNoTracking()
            .Where(a => employeeIds.Contains(a.EmployeeId)).OrderBy(a => a.SubmittedAt).ThenBy(a => a.Id).ToListAsync();
        var assessmentIds = assessments.Select(a => a.Id).ToList();
        var details = (await context.TrialAssessmentDomains.AsNoTracking()
            .Where(d => assessmentIds.Contains(d.TrialAssessmentId)).ToListAsync()).ToLookup(d => d.TrialAssessmentId);
        foreach (var assessment in assessments)
        {
            var domains = details[assessment.Id].ToList();
            if (!TrialAssessmentResults.IsReady(assessment, domains)) continue;
            foreach (var domain in domains)
            {
                var key = (assessment.EmployeeId, domain.CategoryId);
                var level = TrialAssessmentResults.EffectiveLevelOf(domain);
                if (baseline.TryAdd(key, level) && (assessment.ReviewedAt ?? assessment.SubmittedAt) is DateTimeOffset at)
                    surveyedAt.TryAdd(assessment.EmployeeId, at);
                Confirm(key, level);
                Learn(key, level);
            }
        }

        var completions = await (
            from enrollment in context.Enrollments.AsNoTracking()
            join course in context.Courses.AsNoTracking() on enrollment.CourseId equals course.Id
            where employeeIds.Contains(enrollment.EmployeeId) && course.OrganizationId == organizationId
                && (enrollment.Status == Statuses.Enrollment.Completed || enrollment.CompletedAt != null)
            select new { enrollment.EmployeeId, course.Code, enrollment.Status, enrollment.CompletedAt }).ToListAsync();
        if (completions.Count > 0)
        {
            var courses = (await catalog.LoadAsync(organizationId))
                .SelectMany(course => CourseCodes.Aliases(course.Code).Select(code => (Code: code, Course: course)))
                .ToLookup(row => row.Code, row => row.Course, StringComparer.OrdinalIgnoreCase);
            foreach (var row in completions)
            foreach (var course in courses[row.Code])
            {
                var key = (row.EmployeeId, course.CategoryId);
                if (row.Status == Statuses.Enrollment.Completed)
                    Confirm(key, course.Tier);
                var cutoff = learnedBefore?.GetValueOrDefault(row.EmployeeId);
                if (row.CompletedAt is { } completedAt && (cutoff == null || cutoff == default(DateTimeOffset) || completedAt <= cutoff))
                    Learn(key, course.Tier);
            }
        }

        var evidence = await (
            from item in context.CompetencyEvidences.AsNoTracking()
            join competency in context.Competencies.AsNoTracking() on item.CompetencyId equals competency.Id
            where employeeIds.Contains(item.EmployeeId) && categoryIds.Contains(competency.CategoryId)
                && item.SourceType == Statuses.EvidenceSourceType.PracticalTask && item.Status == Statuses.EvidenceStatus.Confirmed
                && item.IsLevelConfirming && item.ConfirmedLevel != null
            select new { item.EmployeeId, competency.CategoryId, Level = item.ConfirmedLevel!.Value }).ToListAsync();
        foreach (var item in evidence)
            Confirm((item.EmployeeId, item.CategoryId), item.Level);

        return new(baseline, current, surveyedAt, learned);

        void Confirm((Guid EmployeeId, Guid CategoryId) key, int level) =>
            current[key] = Math.Max(current.GetValueOrDefault(key), Math.Clamp(level, 0, PulseRules.MaxLevel));

        void Learn((Guid EmployeeId, Guid CategoryId) key, int level) =>
            learned[key] = Math.Max(learned.GetValueOrDefault(key), Math.Clamp(level, 0, PulseRules.MaxLevel));
    }
}
