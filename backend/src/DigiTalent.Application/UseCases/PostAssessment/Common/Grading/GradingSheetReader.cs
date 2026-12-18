using System.Text.Json;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Competency.Common;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>The stored AI suggestion of a block (task_section_responses.ai_review).</summary>
public sealed class StoredAiReview
{
    public List<GradingAiItemDto> Items { get; set; } = new();
    public string Summary { get; set; } = string.Empty;

    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

    public static StoredAiReview? Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return null;
        }
        try
        {
            return JsonSerializer.Deserialize<StoredAiReview>(json, Options);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    public string ToJson() => JsonSerializer.Serialize(this, Options);
}

/// <summary>Builds the grading desk of one paper (SHR-09 / MT-09).</summary>
public class GradingSheetReader
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentCampaignReader _campaigns;
    private readonly PostAssessmentCatalog _catalog;
    private readonly PulseCatalogReader _courses;
    private readonly PaperReader _papers;
    private readonly AnswerWorkspace _workspace;
    private readonly IGeminiService _gemini;

    public GradingSheetReader(IApplicationDbContext context, PostAssessmentCampaignReader campaigns, PostAssessmentCatalog catalog,
        PulseCatalogReader courses, PaperReader papers, AnswerWorkspace workspace, IGeminiService gemini)
    {
        _context = context;
        _campaigns = campaigns;
        _catalog = catalog;
        _courses = courses;
        _papers = papers;
        _workspace = workspace;
        _gemini = gemini;
    }

    public async Task<GradingSheetDto> ReadAsync(GradingWork work, Guid callerUserId)
    {
        var assignment = work.Assignment;
        var sections = assignment.TaskTemplateId is { } paperId ? await _papers.SectionsAsync(paperId) : new List<PaperSection>();
        var materials = await _papers.FilesAsync(sections.Select(s => s.MaterialFileId));
        var responses = work.Submission == null
            ? new List<TaskSectionResponse>()
            : await _context.TaskSectionResponses.AsNoTracking().Where(r => r.SubmissionId == work.Submission.Id).ToListAsync();
        var responseIds = responses.Select(r => r.Id).ToList();
        var choices = await _context.TaskChoiceAnswers.AsNoTracking().Where(c => responseIds.Contains(c.ResponseId)).ToListAsync();
        var evaluation = work.Evaluation;
        var scores = evaluation == null
            ? new List<TaskRubricScore>()
            : await _context.TaskRubricScores.AsNoTracking().Where(s => s.EvaluationId == evaluation.Id).ToListAsync();
        var points = scores.ToDictionary(s => s.RubricItemId, s => s.Points);
        var byCompetency = GradingMath.ByCompetency(sections, choices, points);

        var (_, criteria) = await _campaigns.DetailCriteriaAndCoursesAsync(work.OrganizationId, work.Campaign);
        var person = await PersonAsync(work);
        var domains = await DomainsAsync(work, criteria, person.EmployeeId);
        var aiSections = sections.Where(s => AiReviewable(s, responses.FirstOrDefault(r => r.SectionId == s.Id))).Select(s => s.Id).ToList();
        var (previous, next) = await NeighboursAsync(work, callerUserId, person.FullName);

        return new GradingSheetDto
        {
            Person = person,
            TaskId = work.Task.Id,
            TaskTitle = await TaskTitleAsync(work.Task),
            CampaignId = work.Campaign.Id,
            CampaignName = work.Campaign.Name,
            PassPercent = work.Campaign.PassPercent,
            ReviewDueAt = work.Campaign.ReviewDueAt,
            PaperTitle = assignment.TitleSnapshot,
            Sections = sections.Select(s => PaperReader.SectionDto(s, materials, withAnswers: true)).ToList(),
            Answers = work.Submission == null
                ? new List<SubmissionAnswerDto>()
                : await SubmissionAnswers.LoadAsync(_context, _workspace, work.Submission.Id, assignment.Id, sections),
            TotalPoints = GradingMath.TotalOf(sections),
            AutoPoints = responses.Sum(r => r.AutoPoints ?? 0),
            Criteria = criteria.Select(c =>
            {
                var earned = byCompetency.GetValueOrDefault(c.CompetencyId);
                return new GradingCriterionDto
                {
                    CompetencyId = c.CompetencyId,
                    CompetencyCode = c.CompetencyCode,
                    CompetencyName = c.CompetencyName,
                    CategoryId = c.CategoryId,
                    DomainNumber = c.DomainNumber,
                    DomainName = c.DomainName,
                    TargetLevel = c.TargetLevel,
                    Rubric = c.Rubric,
                    Earned = earned?.Earned ?? 0,
                    Max = earned?.Max ?? 0,
                    Percent = earned?.Percent,
                    SuggestedLevel = GradingMath.SuggestedLevel((short)c.TargetLevel, earned?.Percent, work.Campaign.PassPercent),
                };
            }).ToList(),
            Domains = domains,
            Evaluation = evaluation == null ? null : await EvaluationDtoAsync(evaluation, scores, work),
            AiReviews = responses
                .Select(r => (Response: r, Review: StoredAiReview.Parse(r.AiReview)))
                .Where(x => x.Review != null)
                .Select(x => new GradingAiReviewDto
                {
                    SectionId = x.Response.SectionId,
                    Items = x.Review!.Items,
                    Summary = x.Review.Summary,
                    Model = x.Response.AiModel,
                    ReviewedAt = x.Response.AiReviewedAt,
                })
                .ToList(),
            AiSectionIds = aiSections,
            AiConfigured = _gemini.IsConfigured,
            CanGrade = work.CanGrade,
            CanApprove = work.CanApprove,
            IsHandler = work.IsHandler,
            ExternalReviewerName = work.ExternalReviewerUserId is { } reviewer ? await UserNameAsync(reviewer) : null,
            PreviousId = previous,
            NextId = next,
        };
    }

    /// <summary>A block the AI may suggest points for: graded by people, with a score sheet, answered in writing.</summary>
    public static bool AiReviewable(PaperSection section, TaskSectionResponse? response) =>
        PaperBlocks.IsGradedByPeople(section.Kind) && section.RubricItems.Count > 0 && !string.IsNullOrWhiteSpace(response?.AnswerText);

    private async Task<GradingPersonDto> PersonAsync(GradingWork work)
    {
        var assignment = work.Assignment;
        var row = await (
                from employee in _context.Employees.AsNoTracking()
                join department in _context.Departments.AsNoTracking() on employee.DepartmentId equals department.Id
                join position in _context.JobPositions.AsNoTracking() on employee.JobPositionId equals (Guid?)position.Id into positions
                from position in positions.DefaultIfEmpty()
                where employee.Id == assignment.EmployeeId
                select new { employee.FullName, employee.EmployeeCode, Department = department.Name, Position = position == null ? null : position.Name })
            .FirstOrDefaultAsync();
        return new GradingPersonDto
        {
            AssignmentId = assignment.Id,
            EmployeeId = assignment.EmployeeId,
            FullName = row?.FullName ?? string.Empty,
            EmployeeCode = row?.EmployeeCode ?? string.Empty,
            DepartmentName = row?.Department ?? string.Empty,
            PositionName = row?.Position,
            Status = assignment.Status,
            DueAt = PostAssessmentAssignments.DueOf(assignment),
            SubmittedAt = work.Submission?.SubmittedAt,
        };
    }

    private async Task<List<GradingDomainDto>> DomainsAsync(GradingWork work, IReadOnlyList<PostAssessmentCriterionDto> criteria,
        Guid employeeId)
    {
        var groups = criteria.Where(c => c.CategoryId != Guid.Empty).GroupBy(c => c.CategoryId).ToList();
        if (groups.Count == 0)
        {
            return new List<GradingDomainDto>();
        }
        var categoryIds = groups.Select(g => g.Key).ToList();
        var cutoff = new Dictionary<Guid, DateTimeOffset>();
        if (work.Evaluation?.Status == Statuses.TaskEvaluation.Final)
        {
            cutoff[employeeId] = work.Evaluation.ApprovedAt ?? work.Evaluation.EvaluatedAt;
        }
        var levels = await new EmployeeDomainLevelsReader(_context, _courses).LoadAsync(work.OrganizationId, new[] { employeeId },
            categoryIds, cutoff);
        var positionId = await _context.Employees.AsNoTracking().Where(e => e.Id == employeeId).Select(e => e.JobPositionId).FirstOrDefaultAsync();
        var target = positionId is { } id
            ? (await new PositionTargetsReader(_context).LoadAsync(work.OrganizationId, new[] { id })).GetValueOrDefault(id)
            : null;
        return groups
            .Select(g =>
            {
                var first = g.First();
                int? survey = levels.Baseline.TryGetValue((employeeId, g.Key), out var s) ? s : null;
                int? learned = levels.Learned.TryGetValue((employeeId, g.Key), out var l) ? l : survey;
                return new GradingDomainDto
                {
                    CategoryId = g.Key,
                    Number = first.DomainNumber,
                    Name = first.DomainName,
                    MaxLevel = g.Max(c => c.TargetLevel),
                    Survey = survey,
                    AfterCourse = learned,
                    Required = target?.Levels.TryGetValue(g.Key, out var r) == true && r > 0 ? r : null,
                };
            })
            .OrderBy(d => d.Number)
            .ToList();
    }

    private async Task<GradingEvaluationDto> EvaluationDtoAsync(TaskEvaluation evaluation, List<TaskRubricScore> scores, GradingWork work)
    {
        var results = await _context.CompetencyEvaluationResults.AsNoTracking()
            .Where(r => r.TaskEvaluationId == evaluation.Id)
            .ToListAsync();
        var domains = await _context.TaskEvaluationDomains.AsNoTracking()
            .Where(d => d.EvaluationId == evaluation.Id)
            .ToListAsync();
        var handlers = await HandlerUserIdsAsync(work.Task);
        return new GradingEvaluationDto
        {
            Id = evaluation.Id,
            Status = evaluation.Status,
            Revision = evaluation.RowVersion,
            OverallScore = evaluation.OverallScore ?? 0,
            Verdict = evaluation.Verdict,
            CountsAsEvidence = evaluation.CountsAsEvidence,
            Feedback = evaluation.Feedback,
            ReturnNote = evaluation.ReturnNote,
            GraderName = await UserNameAsync(evaluation.ReviewerUserId),
            GradedByOutside = !handlers.Contains(evaluation.ReviewerUserId)
                              && await _context.PostAssessmentSupportRequests.AsNoTracking()
                                  .AnyAsync(r => r.ManagerTaskId == work.Task.Id && r.HandlerUserId == evaluation.ReviewerUserId),
            ApprovedByName = evaluation.ApprovedByUserId is { } approver ? await UserNameAsync(approver) : null,
            ApprovedAt = evaluation.ApprovedAt,
            EvaluatedAt = evaluation.EvaluatedAt,
            PublishedAt = evaluation.PublishedAt,
            Scores = scores.Select(s => new GradingScoreDto
            {
                RubricItemId = s.RubricItemId, Points = s.Points, AiPoints = s.AiPoints, Comment = s.Comment,
            }).ToList(),
            Criteria = results.Select(r => new GradingCriterionResultDto
            {
                CompetencyId = r.CompetencyId, AchievedLevel = r.AchievedLevel, Score = r.Score, Comment = r.Feedback, Confirming = r.LevelConfirming,
            }).ToList(),
            Domains = domains.Select(d => new GradingDomainResultDto { CategoryId = d.CategoryId, AchievedLevel = d.AchievedLevel }).ToList(),
        };
    }

    private async Task<HashSet<Guid>> HandlerUserIdsAsync(PostAssessmentManagerTask task)
    {
        var owners = await PostAssessmentTasks.OwnerUserIdsAsync(_context, task.OrganizationId);
        var heads = task.DepartmentId is { } departmentId
            ? await _context.Departments.AsNoTracking()
                .Where(d => d.Id == departmentId)
                .Join(_context.Employees.AsNoTracking(), d => d.ManagerEmployeeId, e => (Guid?)e.Id, (d, e) => e.UserId)
                .Where(u => u != null)
                .Select(u => u!.Value)
                .ToListAsync()
            : new List<Guid>();
        return owners.Concat(heads).ToHashSet();
    }

    /// <summary>The papers before and after this one among those the caller may open, by name.</summary>
    private async Task<(Guid? Previous, Guid? Next)> NeighboursAsync(GradingWork work, Guid callerUserId, string fullName)
    {
        var rows = await (
                from assignment in _context.TaskAssignments.AsNoTracking()
                join employee in _context.Employees.AsNoTracking() on assignment.EmployeeId equals employee.Id
                where assignment.ManagerTaskId == work.Task.Id && assignment.Status != Statuses.TaskAssignment.Cancelled
                      && assignment.Status != Statuses.TaskAssignment.Assigned && assignment.Status != Statuses.TaskAssignment.InProgress
                      && assignment.Status != Statuses.TaskAssignment.Expired
                select new { assignment.Id, assignment.EmployeeId, assignment.ReviewerUserId, employee.FullName })
            .ToListAsync();
        var mine = work.ReadsAll ? rows : rows.Where(r => r.ReviewerUserId == callerUserId).ToList();
        var ordered = mine.OrderBy(r => r.FullName, StringComparer.CurrentCulture).ThenBy(r => r.Id).Select(r => r.Id).ToList();
        var at = ordered.IndexOf(work.Assignment.Id);
        return at < 0 ? (null, null) : (at > 0 ? ordered[at - 1] : null, at < ordered.Count - 1 ? ordered[at + 1] : null);
    }

    private async Task<string> TaskTitleAsync(PostAssessmentManagerTask task) => task.Kind == PostAssessments.TaskKind.Managers
        ? PostAssessmentCampaignReader.ManagersTaskTitle
        : await _context.Departments.AsNoTracking().Where(d => d.Id == task.DepartmentId).Select(d => d.Name).FirstOrDefaultAsync()
          ?? string.Empty;

    private async Task<string?> UserNameAsync(Guid userId) =>
        await _context.Employees.AsNoTracking().Where(e => e.UserId == userId).Select(e => e.FullName).FirstOrDefaultAsync()
        ?? await _context.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.DisplayName).FirstOrDefaultAsync();
}
