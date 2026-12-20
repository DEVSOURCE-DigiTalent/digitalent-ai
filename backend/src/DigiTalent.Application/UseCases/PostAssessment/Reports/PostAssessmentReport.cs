using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.JobArchitecture.JobPositions;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Filters of the campaign report (spec §22).</summary>
public class PostAssessmentReportFilter
{
    public Guid CampaignId { get; set; }
    public Guid? DepartmentId { get; set; }
    public Guid? PositionId { get; set; }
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
    public string? Verdict { get; init; }
    /// <summary>The grader's comment, only with a counted result.</summary>
    public string? Feedback { get; init; }
    public string PaperTitle { get; init; } = string.Empty;
    public string? AssignedByName { get; init; }
    public string? GradedByName { get; init; }
    public string? ApprovedByName { get; init; }
    /// <summary>FAILED | NOT_SUBMITTED | OVERDUE — empty when the person needs nothing.</summary>
    public List<string> NeedsHelp { get; init; } = new();
}

public sealed class PostAssessmentReportDto
{
    public Guid CampaignId { get; init; }
    public string CampaignName { get; init; } = string.Empty;
    public string CampaignStatus { get; init; } = string.Empty;
    public string Objective { get; init; } = string.Empty;
    /// <summary>"Toàn công ty" for the owner, else the departments of the tasks the head runs.</summary>
    public string Scope { get; init; } = string.Empty;
    public bool IncludeUnpublished { get; init; }
    public Guid? DepartmentId { get; init; }
    public Guid? PositionId { get; init; }
    public List<ReportOptionDto> Departments { get; init; } = new();
    public List<ReportOptionDto> Positions { get; init; } = new();
    public int Eligible { get; init; }
    public int Assigned { get; init; }
    public int Submitted { get; init; }
    public int WithResult { get; init; }
    public int Passed { get; init; }
    public int Failed { get; init; }
    public int NotSubmitted { get; init; }
    public int Overdue { get; init; }
    public List<ReportProgressRowDto> Progress { get; init; } = new();
    /// <summary>"Người cần hỗ trợ", in order: not passed first, then not handed in, then overdue; by name.</summary>
    public List<Guid> NeedsHelp { get; init; } = new();
    public List<ReportPersonDto> People { get; init; } = new();
    public DateTimeOffset GeneratedAt { get; init; }
}

/// <summary>
/// Builds the campaign report (spec §22) in the reader's scope: the owner reads the whole company, a head the tasks they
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
    private readonly TimeProvider _clock;

    public PostAssessmentReportBuilder(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentCampaignReader reader,
        PostAssessmentEligibility eligibility, PostAssessmentAssignments assignments, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _reader = reader;
        _eligibility = eligibility;
        _assignments = assignments;
        _clock = clock;
    }

    /// <summary>The report and the campaign as its reader sees it (the export writes both).</summary>
    public async Task<(PostAssessmentReportDto Report, PostAssessmentCampaignDetailDto Campaign, Dictionary<Guid, List<PostAssessmentCompletionDto>> Completed)>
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
        var pools = await _eligibility.ComputeAsync(organizationId, departmentIds);
        var poolPeople = pools.Departments.Values.SelectMany(d => d.Eligible).Concat(pools.Managers).ToList();
        var courseTitles = (await _reader.CoursesOfAsync(organizationId, poolPeople))
            .ToDictionary(c => c.Code, c => c.Title, StringComparer.OrdinalIgnoreCase);
        var completed = poolPeople.GroupBy(p => p.EmployeeId).ToDictionary(g => g.Key, g => g.First().Completed
            .Select(c => new PostAssessmentCompletionDto { Code = c.Code, Title = courseTitles.GetValueOrDefault(c.Code) ?? c.Code, CompletedAt = c.CompletedAt })
            .ToList());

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
        var names = await _assignments.UserNamesAsync(shown.Select(a => a.AssignedByUserId)
            .Concat(grades.Values.Select(e => e.ReviewerUserId))
            .Concat(grades.Values.Where(e => e.ApprovedByUserId != null).Select(e => e.ApprovedByUserId!.Value))
            .Distinct().ToList());

        bool Counted(TaskAssignment assignment, TaskEvaluation? grade) =>
            grade is { Status: Statuses.TaskEvaluation.Final } && grade.Verdict != null
            && (filter.IncludeUnpublished || assignment.PublishedAt != null);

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
            var reasons = new List<string>();
            if (stage == ReportStage.Failed) reasons.Add(ReportReason.Failed);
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
                Verdict = counted ? grade!.Verdict : null,
                Feedback = counted ? grade!.Feedback : null,
                PaperTitle = assignment.TitleSnapshot,
                AssignedByName = names.GetValueOrDefault(assignment.AssignedByUserId),
                GradedByName = grade?.Status == Statuses.TaskEvaluation.Final ? names.GetValueOrDefault(grade.ReviewerUserId) : null,
                ApprovedByName = grade?.ApprovedByUserId is { } approver ? names.GetValueOrDefault(approver) : null,
                NeedsHelp = reasons,
            };
        }).OrderBy(p => p.FullName, StringComparer.CurrentCulture).ToList();

        var report = Assemble(campaign, filter, tasks, pools, placements, people, now);
        return (report, campaign, completed);
    }

    private PostAssessmentReportDto Assemble(PostAssessmentCampaignDetailDto campaign, PostAssessmentReportFilter filter,
        List<PostAssessmentTaskSummaryDto> tasks, PostAssessmentPools pools,
        IReadOnlyDictionary<Guid, EffectiveJobPositions.Placement> placements, List<ReportPersonDto> people, DateTimeOffset now)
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
        var needsHelp = people.Where(p => p.NeedsHelp.Count > 0)
            .OrderBy(p => p.Stage == ReportStage.Failed ? 0 : p.Stage == ReportStage.NotSubmitted ? 1 : 2)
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
            Objective = campaign.Objective,
            Scope = _access.IsOwner ? WholeCompany : "Bộ phận: " + string.Join(", ", tasks.Select(t => t.Title)),
            IncludeUnpublished = filter.IncludeUnpublished,
            DepartmentId = filter.DepartmentId,
            PositionId = filter.PositionId,
            Departments = departments,
            Positions = positions,
            Eligible = progress.Sum(p => p.Eligible),
            Assigned = people.Count,
            Submitted = progress.Sum(p => p.Submitted),
            WithResult = withResult.Count,
            Passed = withResult.Count(p => p.Verdict == PostAssessments.Verdict.Passed),
            Failed = withResult.Count(p => p.Verdict != PostAssessments.Verdict.Passed),
            NotSubmitted = people.Count(p => p.Stage == ReportStage.NotSubmitted),
            Overdue = people.Count(p => p.Overdue),
            Progress = progress,
            NeedsHelp = needsHelp,
            People = people,
            GeneratedAt = now,
        };
    }
}
