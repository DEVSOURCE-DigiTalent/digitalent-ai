using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Competency.Common;
using DigiTalent.Application.UseCases.JobArchitecture.JobPositions;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Filters of the campaign report (spec §14). The domain only narrows the criteria and domains, never the people.</summary>
public class PostAssessmentReportFilter
{
    public Guid CampaignId { get; set; }
    public Guid? DepartmentId { get; set; }
    public Guid? PositionId { get; set; }
    public Guid? CategoryId { get; set; }
    /// <summary>Count FINAL grades not published yet (only the people who run the tasks read the report).</summary>
    public bool IncludeUnpublished { get; set; }
}

public sealed class ReportOptionDto
{
    public Guid Id { get; init; }
    public string Name { get; init; } = string.Empty;
    public int? Number { get; init; }
}

/// <summary>C1: one row per task (a department, and "Các trưởng phòng").</summary>
public sealed class ReportProgressRowDto
{
    public Guid TaskId { get; init; }
    public string Title { get; init; } = string.Empty;
    public string Kind { get; init; } = string.Empty;
    public string? HandlerName { get; init; }
    public string Status { get; init; } = string.Empty;
    public int Eligible { get; init; }
    public int Assigned { get; init; }
    public int Submitted { get; init; }
    /// <summary>FINAL grades, published or not: progress, not results.</summary>
    public int Graded { get; init; }
    /// <summary>Results counted (published, or also unpublished when asked).</summary>
    public int Passed { get; init; }
    public int Failed { get; init; }
    /// <summary>EXPIRED: the paper was never handed in.</summary>
    public int NotSubmitted { get; init; }
    /// <summary>Still to hand in after its due date (it may be reopened).</summary>
    public int Overdue { get; init; }
    public DateTimeOffset? PublishedAt { get; init; }
}

/// <summary>C2 and C6 for one domain the campaign's criteria measure.</summary>
public sealed class ReportDomainDto
{
    public Guid CategoryId { get; init; }
    public int Number { get; init; }
    public string Name { get; init; } = string.Empty;
    /// <summary>People with a result counted in this domain.</summary>
    public int People { get; init; }
    /// <summary>Of them, those with a survey result.</summary>
    public int Surveyed { get; init; }
    /// <summary>Of them, those whose position sets a level for the domain.</summary>
    public int WithRequired { get; init; }
    public decimal? SurveyAverage { get; init; }
    public decimal? AfterCourseAverage { get; init; }
    public decimal? AfterAssessmentAverage { get; init; }
    public decimal? RequiredAverage { get; init; }
    public int MetAtSurvey { get; init; }
    public int MetAfterCourse { get; init; }
    public int MetAfterAssessment { get; init; }
    /// <summary>C6: after the assessment compared with after the course.</summary>
    public int Higher { get; init; }
    public int Same { get; init; }
    public int Lower { get; init; }
    public decimal? AverageChange { get; init; }
}

/// <summary>C3: one bar of ten points.</summary>
public sealed class ReportScoreBucketDto
{
    public int From { get; init; }
    public int To { get; init; }
    public int Passed { get; init; }
    public int Failed { get; init; }
}

/// <summary>C4: one criterion.</summary>
public sealed class ReportCriterionDto
{
    public Guid CompetencyId { get; init; }
    public string Code { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public Guid CategoryId { get; init; }
    public int DomainNumber { get; init; }
    public string DomainName { get; init; } = string.Empty;
    public int TargetLevel { get; init; }
    public int Graded { get; init; }
    public decimal? AverageScore { get; init; }
    public int Met { get; init; }
}

public sealed class ReportPersonCriterionDto
{
    public Guid CompetencyId { get; init; }
    public int TargetLevel { get; init; }
    public decimal? Score { get; init; }
    public int? AchievedLevel { get; init; }
}

public sealed class ReportPersonDomainDto
{
    public Guid CategoryId { get; init; }
    public int? Survey { get; init; }
    public int? AfterCourse { get; init; }
    public int? AfterAssessment { get; init; }
    /// <summary>The level of the person's position for the domain (0 = none set).</summary>
    public int Required { get; init; }
}

public static class ReportStage
{
    public const string Assigned = "ASSIGNED";
    public const string Submitted = "SUBMITTED";
    public const string Graded = "GRADED";
    public const string Passed = "PASSED";
    public const string Failed = "FAILED";
    public const string NotSubmitted = "NOT_SUBMITTED";
}

public static class ReportReason
{
    public const string Failed = "FAILED";
    public const string BelowLevel = "BELOW_LEVEL";
    public const string NotSubmitted = "NOT_SUBMITTED";
    public const string Overdue = "OVERDUE";
}

/// <summary>One paper of the report: the drill-down of every chart reads these.</summary>
public sealed class ReportPersonDto
{
    public Guid AssignmentId { get; init; }
    public Guid EmployeeId { get; init; }
    public string EmployeeCode { get; init; } = string.Empty;
    public string FullName { get; init; } = string.Empty;
    public Guid? DepartmentId { get; init; }
    public string DepartmentName { get; init; } = string.Empty;
    public Guid? PositionId { get; init; }
    public string? PositionName { get; init; }
    public Guid TaskId { get; init; }
    public string TaskTitle { get; init; } = string.Empty;
    /// <summary>ASSIGNED | SUBMITTED | GRADED (graded, not counted) | PASSED | FAILED | NOT_SUBMITTED.</summary>
    public string Stage { get; init; } = string.Empty;
    public bool Overdue { get; init; }
    public DateTimeOffset DueAt { get; init; }
    public DateTimeOffset? ReopenedUntil { get; init; }
    public DateTimeOffset? SubmittedAt { get; init; }
    public bool HasResult { get; init; }
    public bool Published { get; init; }
    public DateTimeOffset? PublishedAt { get; init; }
    public decimal? Score { get; init; }
    public string? Verdict { get; init; }
    public bool CountsAsEvidence { get; init; }
    public string PaperTitle { get; init; } = string.Empty;
    public string? AssignedByName { get; init; }
    public string? GradedByName { get; init; }
    public string? ApprovedByName { get; init; }
    public List<ReportPersonCriterionDto> Criteria { get; init; } = new();
    public List<ReportPersonDomainDto> Domains { get; init; } = new();
    /// <summary>FAILED | BELOW_LEVEL | NOT_SUBMITTED | OVERDUE — empty when the person needs nothing.</summary>
    public List<string> NeedsHelp { get; init; } = new();
    /// <summary>Criteria below their level, for C5 ("Dữ liệu 1.1: Cơ bản → cần Trung cấp").</summary>
    public int MissingCriteria { get; init; }
}

public sealed class PostAssessmentReportDto
{
    public Guid CampaignId { get; init; }
    public string CampaignName { get; init; } = string.Empty;
    public string CampaignStatus { get; init; } = string.Empty;
    public int PassPercent { get; init; }
    /// <summary>"Toàn công ty" for the owner, else the departments of the tasks the head runs.</summary>
    public string Scope { get; init; } = string.Empty;
    public bool IncludeUnpublished { get; init; }
    public Guid? DepartmentId { get; init; }
    public Guid? PositionId { get; init; }
    public Guid? CategoryId { get; init; }
    public List<ReportOptionDto> Departments { get; init; } = new();
    public List<ReportOptionDto> Positions { get; init; } = new();
    public List<ReportOptionDto> Domains { get; init; } = new();
    public int Eligible { get; init; }
    public int Assigned { get; init; }
    public int Submitted { get; init; }
    public int WithResult { get; init; }
    public int Passed { get; init; }
    public int Failed { get; init; }
    public int NotSubmitted { get; init; }
    public int Overdue { get; init; }
    public decimal? AverageScore { get; init; }
    public List<ReportProgressRowDto> Progress { get; init; } = new();
    public List<ReportDomainDto> DomainLevels { get; init; } = new();
    public List<ReportScoreBucketDto> Scores { get; init; } = new();
    public List<ReportCriterionDto> Criteria { get; init; } = new();
    /// <summary>C5, in order: most criteria missing first, then the lowest score.</summary>
    public List<Guid> NeedsHelp { get; init; } = new();
    public List<ReportPersonDto> People { get; init; } = new();
    public DateTimeOffset GeneratedAt { get; init; }
}

/// <summary>
/// Builds the campaign report (spec §14) in the reader's scope: the owner reads the whole company, a head the tasks they
/// run (via <see cref="PostAssessmentCampaignReader.DetailAsync"/>, so a draft or a campaign without a task of theirs is 404).
/// Nothing is invented: a chart without data stays empty.
/// </summary>
public class PostAssessmentReportBuilder
{
    public const string WholeCompany = "Toàn công ty";

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCampaignReader _reader;
    private readonly PostAssessmentEligibility _eligibility;
    private readonly PostAssessmentAssignments _assignments;
    private readonly PostAssessmentCatalog _catalog;
    private readonly PulseCatalogReader _courses;
    private readonly TimeProvider _clock;

    public PostAssessmentReportBuilder(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentCampaignReader reader,
        PostAssessmentEligibility eligibility, PostAssessmentAssignments assignments, PostAssessmentCatalog catalog, PulseCatalogReader courses,
        TimeProvider clock)
    {
        _context = context;
        _access = access;
        _reader = reader;
        _eligibility = eligibility;
        _assignments = assignments;
        _catalog = catalog;
        _courses = courses;
        _clock = clock;
    }

    /// <summary>The report and the campaign as its reader sees it (the export writes both).</summary>
    public async Task<(PostAssessmentReportDto Report, PostAssessmentCampaignDetailDto Campaign, Dictionary<Guid, List<PostAssessmentCompletion>> Completed)>
        BuildAsync(PostAssessmentReportFilter filter)
    {
        var organizationId = await _access.OrganizationAsync();
        var campaign = await _reader.DetailAsync(organizationId, filter.CampaignId);
        var now = _clock.GetUtcNow();
        var tasks = campaign.Tasks;
        var taskIds = tasks.Select(t => t.Id).ToList();

        var assignments = await _context.TaskAssignments.AsNoTracking()
            .Where(a => a.CampaignId == campaign.Id && a.ManagerTaskId != null && taskIds.Contains(a.ManagerTaskId.Value)
                        && a.Status != Statuses.TaskAssignment.Cancelled)
            .ToListAsync();
        var employeeIds = assignments.Select(a => a.EmployeeId).Distinct().ToList();

        // The pools (who may be assessed) also give each person's completed courses.
        var departmentIds = tasks.Where(t => t.DepartmentId != null).Select(t => t.DepartmentId!.Value).Distinct().ToList();
        var campaignRow = await _context.PostAssessmentCampaigns.AsNoTracking().Include(c => c.Courses).FirstAsync(c => c.Id == campaign.Id);
        var pools = await _eligibility.ComputeAsync(organizationId, campaignRow.Courses.Select(c => c.CourseCode).ToList(),
            campaignRow.CompletedFrom, departmentIds);
        var poolPeople = pools.Departments.Values.SelectMany(d => d.Eligible).Concat(pools.Managers).ToList();
        var completed = poolPeople.GroupBy(p => p.EmployeeId).ToDictionary(g => g.Key, g => g.First().Completed);

        var everyone = employeeIds.Concat(poolPeople.Select(p => p.EmployeeId)).Distinct().ToList();
        var placements = (await EffectiveJobPositions.Resolve(_context, _context.Employees.AsNoTracking().Where(e => everyone.Contains(e.Id)))
                .ToListAsync())
            .ToDictionary(p => p.Employee.Id);
        var departmentNames = await _context.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == organizationId)
            .ToDictionaryAsync(d => d.Id, d => d.Name);
        var positionNames = await _context.JobPositions.AsNoTracking()
            .Where(p => p.OrganizationId == organizationId)
            .ToDictionaryAsync(p => p.Id, p => p.Name);

        bool InScope(Guid employeeId)
        {
            if (!placements.TryGetValue(employeeId, out var placement))
            {
                return filter.DepartmentId == null && filter.PositionId == null;
            }
            return (filter.DepartmentId == null || placement.Employee.DepartmentId == filter.DepartmentId)
                   && (filter.PositionId == null || placement.PositionId == filter.PositionId);
        }

        var shown = assignments.Where(a => InScope(a.EmployeeId)).ToList();
        var shownIds = shown.Select(a => a.Id).ToList();
        var grades = await _assignments.GradesAsync(shownIds);
        var submittedAt = (await _context.TaskSubmissions.AsNoTracking()
                .Where(s => shownIds.Contains(s.TaskAssignmentId) && s.Status != Statuses.TaskSubmission.Superseded)
                .Select(s => new { s.TaskAssignmentId, s.SubmittedAt, s.VersionNo })
                .ToListAsync())
            .GroupBy(s => s.TaskAssignmentId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(s => s.VersionNo).First().SubmittedAt);
        var evaluationIds = grades.Values.Select(e => e.Id).ToList();
        var results = (await _context.CompetencyEvaluationResults.AsNoTracking()
                .Where(r => evaluationIds.Contains(r.TaskEvaluationId))
                .ToListAsync())
            .ToLookup(r => r.TaskEvaluationId);
        var domainResults = (await _context.TaskEvaluationDomains.AsNoTracking()
                .Where(d => evaluationIds.Contains(d.EvaluationId))
                .ToListAsync())
            .ToLookup(d => d.EvaluationId);
        var names = await _assignments.UserNamesAsync(shown.Select(a => a.AssignedByUserId)
            .Concat(grades.Values.Select(e => e.ReviewerUserId))
            .Concat(grades.Values.Where(e => e.ApprovedByUserId != null).Select(e => e.ApprovedByUserId!.Value))
            .Distinct().ToList());

        bool Counted(TaskAssignment assignment, TaskEvaluation? grade) =>
            grade is { Status: Statuses.TaskEvaluation.Final } && grade.Verdict != null
            && (filter.IncludeUnpublished || assignment.PublishedAt != null);

        // The domains and criteria the campaign measures, narrowed to the domain asked for.
        var criteria = campaign.Criteria
            .Where(c => filter.CategoryId == null || c.CategoryId == filter.CategoryId)
            .ToList();
        var categories = (await _catalog.DomainsAsync(organizationId))
            .Where(d => criteria.Any(c => c.CategoryId == d.CategoryId))
            .OrderBy(d => d.Number)
            .ToList();
        var categoryIds = categories.Select(c => c.CategoryId).ToList();

        // §9: "sau khóa" stops counting courses when the grade was finished (now for a paper without one).
        var learnedBefore = shown
            .GroupBy(a => a.EmployeeId)
            .ToDictionary(g => g.Key, g => g.Select(a => grades.GetValueOrDefault(a.Id)?.EvaluatedAt ?? now).Max());
        var levels = await new EmployeeDomainLevelsReader(_context, _courses)
            .LoadAsync(organizationId, shown.Select(a => a.EmployeeId).Distinct().ToList(), categoryIds, learnedBefore);
        var positionIds = shown.Select(a => placements.GetValueOrDefault(a.EmployeeId)?.PositionId).OfType<Guid>().Distinct().ToList();
        var targets = await new PositionTargetsReader(_context).LoadAsync(organizationId, positionIds);

        var titles = tasks.ToDictionary(t => t.Id, t => t.Title);
        var people = shown.Select(assignment =>
        {
            var grade = grades.GetValueOrDefault(assignment.Id);
            var counted = Counted(assignment, grade);
            var placement = placements.GetValueOrDefault(assignment.EmployeeId);
            var due = PostAssessmentAssignments.DueOf(assignment);
            var overdue = PostAssessmentAssignments.IsPending(assignment.Status) && now > due;
            var stage = assignment.Status == Statuses.TaskAssignment.Expired ? ReportStage.NotSubmitted
                : counted ? (grade!.Verdict == PostAssessments.Verdict.Passed ? ReportStage.Passed : ReportStage.Failed)
                : grade?.Status == Statuses.TaskEvaluation.Final ? ReportStage.Graded
                : PostAssessmentAssignments.IsSubmitted(assignment.Status) ? ReportStage.Submitted
                : ReportStage.Assigned;
            var personCriteria = criteria.Select(c =>
            {
                var result = counted ? results[grade!.Id].FirstOrDefault(r => r.CompetencyId == c.CompetencyId) : null;
                return new ReportPersonCriterionDto
                {
                    CompetencyId = c.CompetencyId,
                    TargetLevel = c.TargetLevel,
                    Score = result?.Score,
                    AchievedLevel = result?.AchievedLevel,
                };
            }).ToList();
            var standard = placement?.PositionId is { } positionId ? targets.GetValueOrDefault(positionId) : null;
            var personDomains = categories.Select(category =>
            {
                var key = (assignment.EmployeeId, category.CategoryId);
                int? survey = levels.Baseline.TryGetValue(key, out var before) ? before : null;
                int? afterCourse = counted ? levels.Learned.GetValueOrDefault(key, survey ?? 0) : null;
                int? afterAssessment = null;
                if (counted)
                {
                    afterAssessment = domainResults[grade!.Id].FirstOrDefault(d => d.CategoryId == category.CategoryId)?.AchievedLevel
                                      ?? personCriteria.Where(c => criteria.First(x => x.CompetencyId == c.CompetencyId).CategoryId == category.CategoryId
                                                                   && c.AchievedLevel != null)
                                          .Select(c => (int?)c.AchievedLevel!.Value).Min();
                }
                return new ReportPersonDomainDto
                {
                    CategoryId = category.CategoryId,
                    Survey = survey,
                    AfterCourse = afterCourse,
                    AfterAssessment = afterAssessment,
                    Required = standard?.Levels.GetValueOrDefault(category.CategoryId) ?? 0,
                };
            }).ToList();
            var missing = personCriteria.Count(c => c.AchievedLevel != null && c.AchievedLevel < c.TargetLevel);
            var reasons = new List<string>();
            if (stage == ReportStage.Failed) reasons.Add(ReportReason.Failed);
            if (missing > 0) reasons.Add(ReportReason.BelowLevel);
            if (stage == ReportStage.NotSubmitted) reasons.Add(ReportReason.NotSubmitted);
            if (overdue) reasons.Add(ReportReason.Overdue);
            var departmentId = placement?.Employee.DepartmentId;
            return new ReportPersonDto
            {
                AssignmentId = assignment.Id,
                EmployeeId = assignment.EmployeeId,
                EmployeeCode = placement?.Employee.EmployeeCode ?? string.Empty,
                FullName = placement?.Employee.FullName ?? string.Empty,
                DepartmentId = departmentId,
                DepartmentName = departmentId is { } id ? departmentNames.GetValueOrDefault(id) ?? string.Empty : string.Empty,
                PositionId = placement?.PositionId,
                PositionName = placement?.PositionId is { } pid ? positionNames.GetValueOrDefault(pid) : null,
                TaskId = assignment.ManagerTaskId!.Value,
                TaskTitle = titles.GetValueOrDefault(assignment.ManagerTaskId!.Value) ?? string.Empty,
                Stage = stage,
                Overdue = overdue,
                DueAt = assignment.DueAt ?? due,
                ReopenedUntil = assignment.ReopenedUntil,
                SubmittedAt = submittedAt.TryGetValue(assignment.Id, out var at) ? at : null,
                HasResult = counted,
                Published = assignment.PublishedAt != null,
                PublishedAt = assignment.PublishedAt,
                Score = counted ? grade!.OverallScore : null,
                Verdict = counted ? grade!.Verdict : null,
                CountsAsEvidence = counted && grade!.CountsAsEvidence,
                PaperTitle = assignment.TitleSnapshot,
                AssignedByName = names.GetValueOrDefault(assignment.AssignedByUserId),
                GradedByName = grade?.Status == Statuses.TaskEvaluation.Final ? names.GetValueOrDefault(grade.ReviewerUserId) : null,
                ApprovedByName = grade?.ApprovedByUserId is { } approver ? names.GetValueOrDefault(approver) : null,
                Criteria = personCriteria,
                Domains = personDomains,
                NeedsHelp = reasons,
                MissingCriteria = missing,
            };
        }).OrderBy(p => p.FullName, StringComparer.CurrentCulture).ToList();

        var report = Assemble(campaign, filter, tasks, pools, placements, people, criteria, categories, now);
        return (report, campaign, completed);
    }

    private PostAssessmentReportDto Assemble(PostAssessmentCampaignDetailDto campaign, PostAssessmentReportFilter filter,
        List<PostAssessmentTaskSummaryDto> tasks, PostAssessmentPools pools,
        IReadOnlyDictionary<Guid, EffectiveJobPositions.Placement> placements, List<ReportPersonDto> people,
        List<PostAssessmentCriterionDto> criteria, List<PostAssessmentDomainRef> categories, DateTimeOffset now)
    {
        bool EligibleInScope(PostAssessmentPerson person) =>
            (filter.DepartmentId == null || person.DepartmentId == filter.DepartmentId)
            && (filter.PositionId == null || placements.GetValueOrDefault(person.EmployeeId)?.PositionId == filter.PositionId);

        var progress = tasks.Select(task =>
        {
            var pool = task.Kind == PostAssessments.TaskKind.Managers
                ? pools.Managers
                : task.DepartmentId is { } id ? pools.Departments.GetValueOrDefault(id)?.Eligible ?? new List<PostAssessmentPerson>() : new List<PostAssessmentPerson>();
            var mine = people.Where(p => p.TaskId == task.Id).ToList();
            return new ReportProgressRowDto
            {
                TaskId = task.Id,
                Title = task.Title,
                Kind = task.Kind,
                HandlerName = task.Handler.Kind == PostAssessmentHandlerKind.Owner ? "Chủ doanh nghiệp" : task.Handler.Name,
                Status = task.Status,
                Eligible = pool.Count(EligibleInScope),
                Assigned = mine.Count,
                Submitted = mine.Count(p => p.Stage is not (ReportStage.Assigned or ReportStage.NotSubmitted)),
                Graded = mine.Count(p => p.Stage is ReportStage.Graded or ReportStage.Passed or ReportStage.Failed),
                Passed = mine.Count(p => p.Stage == ReportStage.Passed),
                Failed = mine.Count(p => p.Stage == ReportStage.Failed),
                NotSubmitted = mine.Count(p => p.Stage == ReportStage.NotSubmitted),
                Overdue = mine.Count(p => p.Overdue),
                PublishedAt = task.PublishedAt,
            };
        }).ToList();

        var withResult = people.Where(p => p.HasResult).ToList();
        var domainLevels = categories.Select(category =>
        {
            var rows = withResult
                .Select(p => p.Domains.FirstOrDefault(d => d.CategoryId == category.CategoryId))
                .OfType<ReportPersonDomainDto>()
                .Where(d => d.AfterAssessment != null)
                .ToList();
            var surveyed = rows.Where(d => d.Survey != null).ToList();
            var required = rows.Where(d => d.Required > 0).ToList();
            var compared = rows.Where(d => d.AfterCourse != null).ToList();
            return new ReportDomainDto
            {
                CategoryId = category.CategoryId,
                Number = category.Number,
                Name = category.Name,
                People = rows.Count,
                Surveyed = surveyed.Count,
                WithRequired = required.Count,
                SurveyAverage = Average(surveyed.Select(d => d.Survey!.Value)),
                AfterCourseAverage = Average(compared.Select(d => d.AfterCourse!.Value)),
                AfterAssessmentAverage = Average(rows.Select(d => d.AfterAssessment!.Value)),
                RequiredAverage = Average(required.Select(d => d.Required)),
                MetAtSurvey = required.Count(d => d.Survey != null && d.Survey >= d.Required),
                MetAfterCourse = required.Count(d => d.AfterCourse >= d.Required),
                MetAfterAssessment = required.Count(d => d.AfterAssessment >= d.Required),
                Higher = compared.Count(d => d.AfterAssessment > d.AfterCourse),
                Same = compared.Count(d => d.AfterAssessment == d.AfterCourse),
                Lower = compared.Count(d => d.AfterAssessment < d.AfterCourse),
                AverageChange = Average(compared.Select(d => d.AfterAssessment!.Value - d.AfterCourse!.Value)),
            };
        }).ToList();

        var scored = withResult.Where(p => p.Score != null).ToList();
        var buckets = Enumerable.Range(0, 10).Select(i =>
        {
            var inside = scored.Where(p => BucketOf(p.Score!.Value) == i).ToList();
            return new ReportScoreBucketDto
            {
                From = i * 10,
                To = i == 9 ? 100 : i * 10 + 9,
                Passed = inside.Count(p => p.Verdict == PostAssessments.Verdict.Passed),
                Failed = inside.Count(p => p.Verdict != PostAssessments.Verdict.Passed),
            };
        }).ToList();

        var criterionRows = criteria.Select(c =>
        {
            var graded = withResult
                .Select(p => p.Criteria.FirstOrDefault(x => x.CompetencyId == c.CompetencyId))
                .OfType<ReportPersonCriterionDto>()
                .Where(x => x.AchievedLevel != null || x.Score != null)
                .ToList();
            return new ReportCriterionDto
            {
                CompetencyId = c.CompetencyId,
                Code = c.CompetencyCode,
                Name = c.CompetencyName,
                CategoryId = c.CategoryId,
                DomainNumber = c.DomainNumber,
                DomainName = c.DomainName,
                TargetLevel = c.TargetLevel,
                Graded = graded.Count,
                AverageScore = AverageDecimal(graded.Where(x => x.Score != null).Select(x => x.Score!.Value)),
                Met = graded.Count(x => x.AchievedLevel >= c.TargetLevel),
            };
        }).OrderBy(c => c.AverageScore ?? decimal.MaxValue).ThenBy(c => c.Code, StringComparer.Ordinal).ToList();

        var needsHelp = people.Where(p => p.NeedsHelp.Count > 0)
            .OrderByDescending(p => p.MissingCriteria)
            .ThenBy(p => p.Score ?? -1)
            .ThenBy(p => p.FullName, StringComparer.CurrentCulture)
            .Select(p => p.AssignmentId)
            .ToList();

        var departments = people.Where(p => p.DepartmentId != null)
            .Select(p => new ReportOptionDto { Id = p.DepartmentId!.Value, Name = p.DepartmentName })
            .Concat(tasks.Where(t => t.DepartmentId != null).Select(t => new ReportOptionDto { Id = t.DepartmentId!.Value, Name = t.Title }))
            .GroupBy(o => o.Id).Select(g => g.First())
            .OrderBy(o => o.Name, StringComparer.CurrentCulture).ToList();
        var positions = people.Where(p => p.PositionId != null)
            .Select(p => new ReportOptionDto { Id = p.PositionId!.Value, Name = p.PositionName ?? string.Empty })
            .GroupBy(o => o.Id).Select(g => g.First())
            .OrderBy(o => o.Name, StringComparer.CurrentCulture).ToList();

        return new PostAssessmentReportDto
        {
            CampaignId = campaign.Id,
            CampaignName = campaign.Name,
            CampaignStatus = campaign.Status,
            PassPercent = campaign.PassPercent,
            Scope = _access.IsOwner ? WholeCompany : "Bộ phận: " + string.Join(", ", tasks.Select(t => t.Title)),
            IncludeUnpublished = filter.IncludeUnpublished,
            DepartmentId = filter.DepartmentId,
            PositionId = filter.PositionId,
            CategoryId = filter.CategoryId,
            Departments = departments,
            Positions = positions,
            Domains = campaign.Criteria
                .GroupBy(c => c.CategoryId)
                .Select(g => new ReportOptionDto { Id = g.Key, Name = g.First().DomainName, Number = g.First().DomainNumber })
                .OrderBy(o => o.Number)
                .ToList(),
            Eligible = progress.Sum(p => p.Eligible),
            Assigned = people.Count,
            Submitted = progress.Sum(p => p.Submitted),
            WithResult = withResult.Count,
            Passed = withResult.Count(p => p.Verdict == PostAssessments.Verdict.Passed),
            Failed = withResult.Count(p => p.Verdict != PostAssessments.Verdict.Passed),
            NotSubmitted = people.Count(p => p.Stage == ReportStage.NotSubmitted),
            Overdue = people.Count(p => p.Overdue),
            AverageScore = AverageDecimal(scored.Select(p => p.Score!.Value)),
            Progress = progress,
            DomainLevels = domainLevels,
            Scores = buckets,
            Criteria = criterionRows,
            NeedsHelp = needsHelp,
            People = people,
            GeneratedAt = now,
        };
    }

    /// <summary>0–9 → 0, …, 90–100 → 9.</summary>
    public static int BucketOf(decimal score) => Math.Clamp((int)Math.Floor(score / 10m), 0, 9);

    private static decimal? Average(IEnumerable<int> values)
    {
        var list = values.ToList();
        return list.Count == 0 ? null : Math.Round(list.Average(v => (decimal)v), 2);
    }

    private static decimal? AverageDecimal(IEnumerable<decimal> values)
    {
        var list = values.ToList();
        return list.Count == 0 ? null : Math.Round(list.Average(), 1);
    }
}
