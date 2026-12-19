using System.Text.Json;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>The stored AI suggestion of a paper (task_submissions.ai_review).</summary>
public sealed class StoredAiReview
{
    public string Verdict { get; set; } = string.Empty;
    public string Comment { get; set; } = string.Empty;
    public List<string> Reasons { get; set; } = new();

    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

    public static StoredAiReview? Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return null;
        }
        try
        {
            var review = JsonSerializer.Deserialize<StoredAiReview>(json, Options);
            return review == null || string.IsNullOrWhiteSpace(review.Verdict) ? null : review;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    public string ToJson() => JsonSerializer.Serialize(this, Options);

    public GradingAiReviewDto Dto(TaskSubmission submission) => new()
    {
        Verdict = Verdict,
        Comment = Comment,
        Reasons = Reasons,
        Model = submission.AiModel,
        ReviewedAt = submission.AiReviewedAt,
    };
}

/// <summary>Builds the grading desk of one paper (SHR-09 / MT-09).</summary>
public class GradingSheetReader
{
    private readonly IApplicationDbContext _context;
    private readonly PaperReader _papers;
    private readonly AnswerWorkspace _workspace;
    private readonly IGeminiService _gemini;

    public GradingSheetReader(IApplicationDbContext context, PaperReader papers, AnswerWorkspace workspace, IGeminiService gemini)
    {
        _context = context;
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
        var person = await PersonAsync(work);
        var (previous, next) = await NeighboursAsync(work, callerUserId, person.FullName);
        var ai = work.Submission is { } submission ? StoredAiReview.Parse(submission.AiReview)?.Dto(submission) : null;

        return new GradingSheetDto
        {
            Person = person,
            TaskId = work.Task.Id,
            TaskTitle = await TaskTitleAsync(work.Task),
            CampaignId = work.Campaign.Id,
            CampaignName = work.Campaign.Name,
            CampaignObjective = work.Campaign.Objective,
            ReviewDueAt = work.Campaign.ReviewDueAt,
            PaperTitle = assignment.TitleSnapshot,
            Sections = sections.Select(s => PaperReader.SectionDto(s, materials, withAnswers: true)).ToList(),
            Answers = work.Submission == null
                ? new List<SubmissionAnswerDto>()
                : await SubmissionAnswers.LoadAsync(_context, _workspace, work.Submission.Id, assignment.Id, sections),
            Evaluation = work.Evaluation == null ? null : await EvaluationDtoAsync(work.Evaluation, work),
            AiReview = ai,
            AiAvailable = AiReviewable(responses),
            AiConfigured = _gemini.IsConfigured,
            CanGrade = work.CanGrade,
            CanApprove = work.CanApprove,
            IsHandler = work.IsHandler,
            ExternalReviewerName = work.ExternalReviewerUserId is { } reviewer ? await UserNameAsync(reviewer) : null,
            PreviousId = previous,
            NextId = next,
        };
    }

    /// <summary>A paper the AI may read: at least one answer written in words (files and recordings are never sent, Q22).</summary>
    public static bool AiReviewable(IEnumerable<TaskSectionResponse> responses) =>
        responses.Any(r => !string.IsNullOrWhiteSpace(r.AnswerText));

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

    private async Task<GradingEvaluationDto> EvaluationDtoAsync(TaskEvaluation evaluation, GradingWork work)
    {
        var handlers = await HandlerUserIdsAsync(work.Task);
        return new GradingEvaluationDto
        {
            Id = evaluation.Id,
            Status = evaluation.Status,
            Revision = evaluation.RowVersion,
            Verdict = evaluation.Verdict,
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
