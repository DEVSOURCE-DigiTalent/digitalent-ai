using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>One submitted paper with everything grading it needs, and what the caller may do with it.</summary>
public sealed class GradingWork
{
    public Guid OrganizationId { get; init; }
    public TaskAssignment Assignment { get; init; } = null!;
    public PostAssessmentManagerTask Task { get; init; } = null!;
    /// <summary>With its criteria.</summary>
    public PostAssessmentCampaign Campaign { get; init; } = null!;
    /// <summary>Null = nothing handed in yet.</summary>
    public TaskSubmission? Submission { get; init; }
    public TaskEvaluation? Evaluation { get; init; }
    /// <summary>The caller runs the task (the head, the owner for "Các trưởng phòng" / a task taken over): approves and publishes.</summary>
    public bool IsHandler { get; init; }
    /// <summary>R&amp;D or a mentor grading this paper for the person who runs the task; null = that person grades.</summary>
    public Guid? ExternalReviewerUserId { get; init; }
    /// <summary>The caller is that outside grader.</summary>
    public bool IsExternalGrader { get; init; }
    /// <summary>The caller sees every paper of the task (runs it, or is the owner); R&amp;D and mentors see only theirs.</summary>
    public bool ReadsAll { get; init; }

    public bool Published => Evaluation?.PublishedAt != null || Assignment.PublishedAt != null;

    /// <summary>The paper may be graded by the caller now (R19: anyone else reads at most).</summary>
    public bool CanGrade => Submission != null && !Published && Campaign.Status == Statuses.PostAssessmentCampaign.Open
                            && Assignment.Status is Statuses.TaskAssignment.Submitted or Statuses.TaskAssignment.Graded
                            && (IsExternalGrader || (IsHandler && ExternalReviewerUserId == null))
                            && Evaluation?.Status != Statuses.TaskEvaluation.AwaitingApproval
                            && !(IsExternalGrader && Evaluation?.Status == Statuses.TaskEvaluation.Final);

    public bool CanApprove => IsHandler && !Published && Campaign.Status == Statuses.PostAssessmentCampaign.Open
                              && Evaluation?.Status == Statuses.TaskEvaluation.AwaitingApproval;

    public IReadOnlyList<PostAssessmentCriterion> Criteria => Campaign.Criteria.OrderBy(c => c.SortOrder).ToList();
}

/// <summary>
/// The grading desk (spec §6.4, §8 R18–R21): who reaches a submitted paper and how. The person who runs the task grades
/// and stands by every grade; R&amp;D or a mentor grades only the papers they were chosen for, while their grading request
/// is being worked on, and their grade waits for that person's approval. The owner reads every paper. Anyone else → 404.
/// </summary>
public class GradingDesk
{
    public const string NotFoundMessage = "Không tìm thấy bài cần chấm.";

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentSupportScope _support;

    public GradingDesk(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentTasks tasks,
        PostAssessmentSupportScope support)
    {
        _context = context;
        _access = access;
        _tasks = tasks;
        _support = support;
    }

    public async Task<GradingWork> LoadAsync(Guid assignmentId, bool tracking = false)
    {
        var callerUserId = _access.CallerUserId ?? throw new NotFoundException(NotFoundMessage);
        var mode = tracking ? QueryTrackingBehavior.TrackAll : QueryTrackingBehavior.NoTracking;
        var assignment = await _context.TaskAssignments.AsTracking(mode)
                             .FirstOrDefaultAsync(a => a.Id == assignmentId && a.ManagerTaskId != null)
                         ?? throw new NotFoundException(NotFoundMessage);
        var task = await _context.PostAssessmentManagerTasks.AsTracking(mode).FirstAsync(t => t.Id == assignment.ManagerTaskId);
        var callerOrganization = _access.CallerOrganizationId;
        if (callerOrganization != null && callerOrganization != task.OrganizationId)
        {
            throw new NotFoundException(NotFoundMessage);
        }
        if (callerOrganization is { } organizationId && await PostAssessmentAccess.IsTrialLimitedAsync(_context, organizationId))
        {
            throw new ForbiddenException(PostAssessmentAccess.TrialLockedMessage);
        }
        var campaign = await _context.PostAssessmentCampaigns.AsTracking(mode)
            .Include(c => c.Criteria)
            .FirstAsync(c => c.Id == task.CampaignId);
        if (campaign.Status == Statuses.PostAssessmentCampaign.Draft)
        {
            throw new NotFoundException(NotFoundMessage);
        }

        var isHandler = false;
        var ownerReads = false;
        if (callerOrganization is { } organization
            && await (await _access.VisibleTasksAsync(organization)).AnyAsync(t => t.Id == task.Id))
        {
            isHandler = await HandlesAsync(task);
            ownerReads = _access.IsOwner;
        }
        var graders = await _support.ActiveGradersAsync(task.Id);
        var external = PostAssessmentSupportScope.ExternalReviewerOf(assignment, graders);
        var isExternalGrader = external == callerUserId;
        // Q26: what R&D or a mentor graded stays readable until the campaign ends.
        var readsWhatTheyGraded = !isExternalGrader && assignment.ReviewerUserId == callerUserId
                                  && campaign.Status == Statuses.PostAssessmentCampaign.Open
                                  && await _support.HandledAsync(task.Id, callerUserId) is { WantsGrading: true };
        if (!isHandler && !ownerReads && !isExternalGrader && !readsWhatTheyGraded)
        {
            throw new NotFoundException(NotFoundMessage);
        }
        if (_access.CallerEmployeeId is { } employeeId && assignment.EmployeeId == employeeId)
        {
            throw new ForbiddenException("Bạn không chấm bài của chính mình.");
        }

        var submission = await _context.TaskSubmissions.AsNoTracking()
            .Where(s => s.TaskAssignmentId == assignment.Id && s.Status != Statuses.TaskSubmission.Superseded)
            .OrderByDescending(s => s.VersionNo)
            .FirstOrDefaultAsync();
        var evaluation = submission == null
            ? null
            : await _context.TaskEvaluations.AsTracking(mode).FirstOrDefaultAsync(e => e.TaskSubmissionId == submission.Id);
        return new GradingWork
        {
            OrganizationId = task.OrganizationId,
            Assignment = assignment,
            Task = task,
            Campaign = campaign,
            Submission = submission,
            Evaluation = evaluation,
            IsHandler = isHandler,
            ExternalReviewerUserId = external,
            IsExternalGrader = isExternalGrader,
            ReadsAll = isHandler || ownerReads,
        };
    }

    /// <summary>Whether the caller runs the task now (Q10: a task follows its current head).</summary>
    public async Task<bool> HandlesAsync(PostAssessmentManagerTask task)
    {
        var head = task.DepartmentId is { } departmentId
            ? (await _tasks.HeadUsersAsync(task.OrganizationId, new[] { departmentId })).GetValueOrDefault(departmentId)
            : null;
        return _access.Handles(task, head?.UserId);
    }

    public static void EnsureCanGrade(GradingWork work)
    {
        if (work.Submission == null)
        {
            throw new ConflictException("Nhân viên chưa nộp bài này.", "status", "NOT_SUBMITTED");
        }
        if (work.Published)
        {
            throw new ConflictException("Kết quả đã công bố nên không sửa được nữa.", "evaluation", "RESULTS_PUBLISHED");
        }
        if (work.Assignment.Status == Statuses.TaskAssignment.Cancelled || work.Campaign.Status != Statuses.PostAssessmentCampaign.Open)
        {
            throw new ConflictException("Đợt hoặc bài này không còn chạy nên không chấm được.", "status", "CAMPAIGN_NOT_OPEN");
        }
        if (work.Evaluation?.Status == Statuses.TaskEvaluation.AwaitingApproval)
        {
            throw new ConflictException(work.IsHandler
                    ? "Phiếu chấm đang chờ bạn duyệt: duyệt hoặc trả lại trước khi sửa."
                    : "Phiếu chấm đang chờ người phụ trách duyệt.",
                "evaluation", "EVALUATION_AWAITING_APPROVAL");
        }
        if (work.IsExternalGrader && work.Evaluation?.Status == Statuses.TaskEvaluation.Final)
        {
            throw new ConflictException("Phiếu chấm đã được duyệt.", "evaluation", "EVALUATION_FINAL");
        }
        if (!work.CanGrade)
        {
            // R19: someone else grades this paper now.
            throw new ConflictException(work.ExternalReviewerUserId != null && work.IsHandler
                    ? "Người được mời đang chấm bài này. Đổi người chấm về bạn nếu muốn tự chấm."
                    : "Bạn không phải người chấm bài này.",
                "reviewer", "NOT_THE_GRADER");
        }
    }
}
