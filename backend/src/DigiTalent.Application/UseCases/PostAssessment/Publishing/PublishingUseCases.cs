using System.Text.Json.Serialization;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>What still stops a task's results from being published (R20), counted per kind.</summary>
public sealed class PublishBlockersDto
{
    /// <summary>Papers handed in whose grade is not final yet (draft or nobody started).</summary>
    public int Ungraded { get; init; }
    /// <summary>Grades written by R&amp;D or a mentor waiting for approval.</summary>
    public int AwaitingApproval { get; init; }
    /// <summary>People who have not submitted and may still do it (their due date, or the day it was reopened to, is ahead).</summary>
    public int StillOpen { get; init; }
    /// <summary>
    /// Of the papers not graded or waiting, those of the person who runs the task (a head who got a paper before taking the
    /// department): nobody may grade their own, so the owner has to take the task over ("Tôi làm thay").
    /// </summary>
    public int OwnPaper { get; init; }
    public bool Any => Ungraded + AwaitingApproval + StillOpen > 0;
}

/// <summary>R20, shared by the task page (what the button says) and the publication itself.</summary>
public static class PublishReadiness
{
    public const string OwnPaperMessage =
        "Trong đó có bài của chính bạn: không ai chấm bài của mình, nên nhờ chủ doanh nghiệp làm thay nhiệm vụ này.";

    /// <param name="runnerEmployeeId">The employee profile of the person who runs the task, to count their own paper.</param>
    public static PublishBlockersDto Of(IReadOnlyCollection<TaskAssignment> live, IReadOnlyDictionary<Guid, TaskEvaluation> grades,
        DateTimeOffset now, Guid? runnerEmployeeId = null) => new()
    {
        Ungraded = live.Count(a => a.Status == Statuses.TaskAssignment.Submitted
                                   && grades.GetValueOrDefault(a.Id)?.Status is null or Statuses.TaskEvaluation.Draft),
        AwaitingApproval = live.Count(a => a.Status == Statuses.TaskAssignment.Submitted
                                           && grades.GetValueOrDefault(a.Id)?.Status == Statuses.TaskEvaluation.AwaitingApproval),
        StillOpen = live.Count(a => PostAssessmentAssignments.IsPending(a.Status) && now <= PostAssessmentAssignments.DueOf(a)),
        OwnPaper = runnerEmployeeId is { } self
            ? live.Count(a => a.EmployeeId == self && a.Status == Statuses.TaskAssignment.Submitted
                              && grades.GetValueOrDefault(a.Id)?.Status != Statuses.TaskEvaluation.Final)
            : 0,
    };

    public static string Message(PublishBlockersDto blockers)
    {
        var parts = new List<string>();
        if (blockers.Ungraded > 0) parts.Add($"{blockers.Ungraded} bài chưa chấm xong");
        if (blockers.AwaitingApproval > 0) parts.Add($"{blockers.AwaitingApproval} phiếu chấm chờ duyệt");
        if (blockers.StillOpen > 0) parts.Add($"{blockers.StillOpen} người còn hạn nộp");
        var message = $"Chưa công bố được: {string.Join(", ", parts)}.";
        return blockers.OwnPaper > 0 ? $"{message} {OwnPaperMessage}" : message;
    }
}

public class PublishPostAssessmentTaskUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
}

public sealed class PublishPostAssessmentTaskUseCaseOutput
{
    public int Passed { get; init; }
    public int Failed { get; init; }
    public int Expired { get; init; }
    /// <summary>The campaign closed with this publication (every task done).</summary>
    public bool CampaignClosed { get; init; }
}

/// <summary>
/// "Công bố kết quả" of one task, once (Q20): graded papers → PASSED / FAILED, papers never handed in → EXPIRED, every
/// grade frozen (R21). A result says whether the work improved after the course and never changes a competency level
/// (spec §22: the course final confirms levels). The employees are told; the campaign closes when its last task is done.
/// </summary>
public class PublishPostAssessmentTaskUseCase : IUseCase<PublishPostAssessmentTaskUseCaseInput, PublishPostAssessmentTaskUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly GradingDesk _desk;
    private readonly PostAssessmentAssignments _assignments;
    private readonly PostAssessmentTasks _tasks;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public PublishPostAssessmentTaskUseCase(IApplicationDbContext context, PostAssessmentAccess access, GradingDesk desk,
        PostAssessmentAssignments assignments, PostAssessmentTasks tasks, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _desk = desk;
        _assignments = assignments;
        _tasks = tasks;
        _audit = audit;
        _clock = clock;
    }

    public async Task<PublishPostAssessmentTaskUseCaseOutput> ExecuteAsync(PublishPostAssessmentTaskUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var (output, label) = await _context.InSerializableTransactionAsync(() => PublishAsync(organizationId, input.TaskId));
        await _audit.LogAsync(PostAssessments.AuditAction.Published, PostAssessments.TaskEntity, input.TaskId,
            newValues: new { output.Passed, output.Failed, output.Expired, output.CampaignClosed }, entityLabel: label);
        return output;
    }

    private async Task<(PublishPostAssessmentTaskUseCaseOutput, string)> PublishAsync(Guid organizationId, Guid taskId)
    {
        var task = await (await _access.VisibleTasksAsync(organizationId)).AsTracking().FirstOrDefaultAsync(t => t.Id == taskId)
                   ?? throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
        if (!await _desk.HandlesAsync(task))
        {
            throw new ForbiddenException("Chỉ người phụ trách nhiệm vụ mới công bố được kết quả.");
        }
        var campaign = await _context.PostAssessmentCampaigns.Include(c => c.Tasks).FirstAsync(c => c.Id == task.CampaignId);
        if (task.Status == Statuses.PostAssessmentTask.Published)
        {
            throw new ConflictException("Kết quả của nhiệm vụ này đã công bố.", "status", "RESULTS_PUBLISHED");
        }
        if (campaign.Status != Statuses.PostAssessmentCampaign.Open || task.Status is not (Statuses.PostAssessmentTask.Open or Statuses.PostAssessmentTask.Assigned))
        {
            throw new ConflictException("Đợt hoặc nhiệm vụ không còn chạy.", "status", "CAMPAIGN_NOT_OPEN");
        }
        var live = await _context.TaskAssignments
            .Where(a => a.ManagerTaskId == task.Id && a.Status != Statuses.TaskAssignment.Cancelled)
            .ToListAsync();
        if (live.Count == 0)
        {
            throw new ConflictException("Chưa giao bài cho ai nên không có kết quả để công bố. Chọn \"Không giao\" nếu bộ phận không làm bài.",
                "status", "NOTHING_TO_PUBLISH");
        }
        var grades = await GradesAsync(live.Select(a => a.Id).ToList());
        var now = _clock.GetUtcNow();
        var blockers = PublishReadiness.Of(live, grades, now, _access.CallerEmployeeId);
        if (blockers.Any)
        {
            throw new ConflictException(PublishReadiness.Message(blockers), "status", "RESULTS_NOT_READY");
        }

        var users = await _assignments.UsersOfAsync(live);
        var caller = _access.CallerUserId!.Value;
        int passed = 0, failed = 0, expired = 0;
        foreach (var assignment in live)
        {
            assignment.PublishedAt = now;
            if (PostAssessmentAssignments.IsPending(assignment.Status))
            {
                assignment.Status = Statuses.TaskAssignment.Expired;
                expired++;
                continue;
            }
            var grade = grades[assignment.Id];
            grade.PublishedAt = now;
            assignment.Status = grade.Verdict == PostAssessments.Verdict.Passed ? Statuses.TaskAssignment.Passed : Statuses.TaskAssignment.Failed;
            if (assignment.Status == Statuses.TaskAssignment.Passed) passed++; else failed++;
            _assignments.Notify(users.GetValueOrDefault(assignment.EmployeeId), PostAssessments.NotificationType.Published,
                "Đã có kết quả bài đánh giá", $"“{assignment.TitleSnapshot}”: xem kết quả và nhận xét của bạn.", assignment);
        }
        task.Status = Statuses.PostAssessmentTask.Published;
        task.PublishedAt = now;
        task.PublishedByUserId = caller;
        await _tasks.EndSupportRequestsAsync(new[] { task.Id }, "Nhiệm vụ đã công bố kết quả.",
            $"Đợt “{campaign.Name}”: nhiệm vụ đã công bố kết quả, yêu cầu hỗ trợ khép lại.", now, workDone: true);
        var closed = PostAssessmentClosing.CloseIfFinished(campaign, now);
        await _context.SaveChangesAsync();

        var label = $"{campaign.Name} · {(task.Kind == PostAssessments.TaskKind.Managers ? PostAssessmentCampaignReader.ManagersTaskTitle
            : await _context.Departments.AsNoTracking().Where(d => d.Id == task.DepartmentId).Select(d => d.Name).FirstOrDefaultAsync())}";
        return (new PublishPostAssessmentTaskUseCaseOutput
        {
            Passed = passed, Failed = failed, Expired = expired, CampaignClosed = closed,
        }, label);
    }

    private async Task<Dictionary<Guid, TaskEvaluation>> GradesAsync(IReadOnlyCollection<Guid> assignmentIds) =>
        (await (
                from submission in _context.TaskSubmissions
                join evaluation in _context.TaskEvaluations on submission.Id equals evaluation.TaskSubmissionId
                where assignmentIds.Contains(submission.TaskAssignmentId) && submission.Status != Statuses.TaskSubmission.Superseded
                select new { submission.TaskAssignmentId, submission.VersionNo, Evaluation = evaluation })
            .ToListAsync())
        .GroupBy(r => r.TaskAssignmentId)
        .ToDictionary(g => g.Key, g => g.OrderByDescending(r => r.VersionNo).First().Evaluation);
}

public class SkipPostAssessmentTaskUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
    public string? Reason { get; set; }
}

public class SkipPostAssessmentTaskUseCaseValidator : AbstractValidator<SkipPostAssessmentTaskUseCaseInput>
{
    public SkipPostAssessmentTaskUseCaseValidator()
    {
        RuleFor(x => x.Reason).Cascade(CascadeMode.Stop)
            .Must(r => (r ?? string.Empty).Trim().Length >= PostAssessments.ReasonMinLength)
            .WithMessage($"Lý do cần ít nhất {PostAssessments.ReasonMinLength} ký tự.")
            .Must(PostAssessmentText.HasWords).WithMessage("Lý do bằng chữ.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage)
            .MaximumLength(PostAssessments.ReasonMaxLength).WithMessage($"Lý do tối đa {PostAssessments.ReasonMaxLength} ký tự.");
    }
}

/// <summary>"Không giao": the person who runs a task leaves it without papers (nobody to assess, or a decision) — OPEN → SKIPPED.</summary>
public class SkipPostAssessmentTaskUseCase : IUseCase<SkipPostAssessmentTaskUseCaseInput, GetPostAssessmentTaskUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly GradingDesk _desk;
    private readonly PostAssessmentTasks _tasks;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;
    private readonly IUseCase<GetPostAssessmentTaskUseCaseInput, GetPostAssessmentTaskUseCaseOutput> _get;

    public SkipPostAssessmentTaskUseCase(IApplicationDbContext context, PostAssessmentAccess access, GradingDesk desk,
        PostAssessmentTasks tasks, IAuditService audit, TimeProvider clock,
        IUseCase<GetPostAssessmentTaskUseCaseInput, GetPostAssessmentTaskUseCaseOutput> get)
    {
        _context = context;
        _access = access;
        _desk = desk;
        _tasks = tasks;
        _audit = audit;
        _clock = clock;
        _get = get;
    }

    public async Task<GetPostAssessmentTaskUseCaseOutput> ExecuteAsync(SkipPostAssessmentTaskUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var reason = input.Reason!.Trim();
        var label = await _context.InSerializableTransactionAsync(async () =>
        {
            var task = await (await _access.VisibleTasksAsync(organizationId)).AsTracking().FirstOrDefaultAsync(t => t.Id == input.TaskId)
                       ?? throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
            if (!await _desk.HandlesAsync(task))
            {
                throw new ForbiddenException("Chỉ người phụ trách nhiệm vụ mới quyết định không giao bài.");
            }
            var campaign = await _context.PostAssessmentCampaigns.Include(c => c.Tasks).FirstAsync(c => c.Id == task.CampaignId);
            if (campaign.Status != Statuses.PostAssessmentCampaign.Open)
            {
                throw new ConflictException("Đợt không còn chạy.", "status", "CAMPAIGN_NOT_OPEN");
            }
            if (task.Status == Statuses.PostAssessmentTask.Assigned
                || await _context.TaskAssignments.AnyAsync(a => a.ManagerTaskId == task.Id && a.Status != Statuses.TaskAssignment.Cancelled))
            {
                throw new ConflictException("Nhiệm vụ đã giao bài: thu hồi hết bài trước, hoặc công bố kết quả.", "status", "TASK_HAS_ASSIGNMENTS");
            }
            if (task.Status != Statuses.PostAssessmentTask.Open)
            {
                throw new ConflictException("Nhiệm vụ không còn chạy.", "status", "TASK_NOT_ACTIVE");
            }
            task.Status = Statuses.PostAssessmentTask.Skipped;
            task.SkipReason = reason;
            await _tasks.EndSupportRequestsAsync(new[] { task.Id }, $"Không giao bài: {reason}",
                $"Đợt “{campaign.Name}”: nhiệm vụ không giao bài nên yêu cầu hỗ trợ khép lại. {reason}", _clock.GetUtcNow());
            PostAssessmentClosing.CloseIfFinished(campaign, _clock.GetUtcNow());
            await _context.SaveChangesAsync();
            return campaign.Name;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.TaskSkipped, PostAssessments.TaskEntity, input.TaskId,
            newValues: new { reason }, entityLabel: label);
        return await _get.ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = input.TaskId });
    }
}

/// <summary>A campaign ends by itself once every task is published, skipped or cancelled.</summary>
public static class PostAssessmentClosing
{
    public static bool IsDone(string taskStatus) => taskStatus is Statuses.PostAssessmentTask.Published or Statuses.PostAssessmentTask.Skipped
        or Statuses.PostAssessmentTask.Cancelled;

    /// <returns>Whether it closed now. The campaign must be loaded with its tasks.</returns>
    public static bool CloseIfFinished(PostAssessmentCampaign campaign, DateTimeOffset now)
    {
        if (campaign.Status != Statuses.PostAssessmentCampaign.Open || campaign.Tasks.Count == 0 || !campaign.Tasks.All(t => IsDone(t.Status)))
        {
            return false;
        }
        campaign.Status = Statuses.PostAssessmentCampaign.Closed;
        campaign.ClosedAt = now;
        return true;
    }
}
