using System.Text.Json.Serialization;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Learning.CourseUpdates;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>A request for help with a task (spec §4, §6.5). A mentor and the Platform Admin never see employee data here.</summary>
public sealed class SupportRequestDto
{
    public Guid Id { get; init; }
    public Guid CampaignId { get; init; }
    public string CampaignName { get; init; } = string.Empty;
    public Guid TaskId { get; init; }
    public string TaskTitle { get; init; } = string.Empty;
    public string OrganizationName { get; init; } = string.Empty;
    /// <summary>RND | MENTOR.</summary>
    public string Target { get; init; } = string.Empty;
    public bool WantsCompose { get; init; }
    public bool WantsGrading { get; init; }
    public string Message { get; init; } = string.Empty;
    /// <summary>OPEN | ASSIGNED | IN_PROGRESS | DONE | DECLINED | CANCELLED.</summary>
    public string Status { get; init; } = string.Empty;
    public string? RequestedByName { get; init; }
    public Guid? HandlerUserId { get; init; }
    public string? HandlerName { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public DateTimeOffset? AssignedAt { get; init; }
    public DateTimeOffset? AcceptedAt { get; init; }
    public DateTimeOffset? ResolvedAt { get; init; }
    public string? ResolutionNote { get; init; }
    public DateTimeOffset SubmitDueAt { get; init; }
    public DateTimeOffset ReviewDueAt { get; init; }
    /// <summary>Papers this handler was chosen to grade, and how many of them still need their grade.</summary>
    public int PapersToGrade { get; init; }
    public int PapersLeft { get; init; }
    /// <summary>What the caller may do with it now.</summary>
    public List<string> Actions { get; init; } = new();
}

public static class SupportAction
{
    public const string Cancel = "CANCEL";
    public const string Accept = "ACCEPT";
    public const string Complete = "COMPLETE";
    public const string Return = "RETURN";
    public const string Decline = "DECLINE";
    public const string AssignMentor = "ASSIGN_MENTOR";
}

/// <summary>Reads and shapes support requests; who may act on one.</summary>
public class PostAssessmentSupport
{
    public const string NotFoundMessage = "Không tìm thấy yêu cầu hỗ trợ.";

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentAssignments _assignments;

    public PostAssessmentSupport(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentAssignments assignments)
    {
        _context = context;
        _access = access;
        _assignments = assignments;
    }

    /// <summary>An active mentor account (a temporary lock over counts as active).</summary>
    public static async Task<bool> IsActiveMentorAsync(IApplicationDbContext context, Guid userId, DateTimeOffset now) =>
        await (
                from user in context.Users.AsNoTracking()
                join userRole in context.UserRoles.AsNoTracking() on user.Id equals userRole.UserId
                join role in context.Roles.AsNoTracking() on userRole.RoleId equals role.Id
                where user.Id == userId && role.Code == Roles.Mentor && user.OrganizationId == null
                      && (user.Status == Statuses.User.Active
                          || (user.Status == Statuses.User.Locked && user.LockedUntil != null && user.LockedUntil <= now))
                select user.Id)
            .AnyAsync();

    /// <summary>The R&amp;D accounts of the company when R&amp;D is in charge (R22), else none.</summary>
    public async Task<IReadOnlyList<Guid>> ResearchUsersAsync(Guid organizationId)
    {
        var deciders = await CourseUpdateDeciders.ForAsync(_context, organizationId);
        return deciders.DecidedBy == CourseUpdateDeciders.Research ? deciders.UserIds : Array.Empty<Guid>();
    }

    public async Task<List<Guid>> PlatformAdminUsersAsync() =>
        await (
                from user in _context.Users.AsNoTracking()
                join userRole in _context.UserRoles.AsNoTracking() on user.Id equals userRole.UserId
                join role in _context.Roles.AsNoTracking() on userRole.RoleId equals role.Id
                where role.Code == Roles.PlatformAdmin && user.Status == Statuses.User.Active
                select user.Id)
            .Distinct()
            .ToListAsync();

    /// <summary>
    /// The requests the caller sees: the Platform Admin every mentor request (<paramref name="platform"/>), a mentor those given
    /// to them, R&amp;D the company's R&amp;D requests, the owner every request of the company, a head those of the tasks they run.
    /// </summary>
    public async Task<List<PostAssessmentSupportRequest>> VisibleAsync(bool platform, Guid? taskId = null)
    {
        var query = _context.PostAssessmentSupportRequests.AsNoTracking();
        if (taskId is { } only)
        {
            query = query.Where(r => r.ManagerTaskId == only);
        }
        if (platform)
        {
            return await query.Where(r => r.Target == PostAssessments.SupportTarget.Mentor).ToListAsync();
        }
        var caller = _access.CallerUserId ?? Guid.Empty;
        if (_access.CallerOrganizationId is not { } organizationId)
        {
            return await query.Where(r => r.Target == PostAssessments.SupportTarget.Mentor && r.HandlerUserId == caller).ToListAsync();
        }
        if (await PostAssessmentAccess.IsTrialLimitedAsync(_context, organizationId))
        {
            throw new ForbiddenException(PostAssessmentAccess.TrialLockedMessage);
        }
        query = query.Where(r => r.OrganizationId == organizationId);
        if (_access.IsOwner)
        {
            return await query.ToListAsync();
        }
        var visibleTaskIds = await (await _access.VisibleTasksAsync(organizationId)).Select(t => t.Id).ToListAsync();
        var research = _access.IsResearch;
        return await query
            .Where(r => visibleTaskIds.Contains(r.ManagerTaskId)
                        || (research && r.Target == PostAssessments.SupportTarget.Research))
            .ToListAsync();
    }

    public async Task<List<SupportRequestDto>> DtosAsync(IReadOnlyCollection<PostAssessmentSupportRequest> requests, bool platform)
    {
        var taskIds = requests.Select(r => r.ManagerTaskId).Distinct().ToList();
        var tasks = await (
                from task in _context.PostAssessmentManagerTasks.AsNoTracking()
                join campaign in _context.PostAssessmentCampaigns.AsNoTracking() on task.CampaignId equals campaign.Id
                join department in _context.Departments.AsNoTracking() on task.DepartmentId equals (Guid?)department.Id into departments
                from department in departments.DefaultIfEmpty()
                join organization in _context.Organizations.AsNoTracking() on task.OrganizationId equals organization.Id into organizations
                from organization in organizations.DefaultIfEmpty()
                where taskIds.Contains(task.Id)
                select new
                {
                    task.Id,
                    task.Kind,
                    Department = department == null ? null : department.Name,
                    Campaign = campaign,
                    Organization = organization == null ? string.Empty : organization.Name,
                })
            .ToDictionaryAsync(t => t.Id);
        var names = await _assignments.UserNamesAsync(requests.SelectMany(r => new[] { r.RequestedByUserId, r.HandlerUserId ?? Guid.Empty })
            .Where(id => id != Guid.Empty).Distinct().ToList());
        var handlers = requests.Where(r => r.HandlerUserId != null).Select(r => r.HandlerUserId!.Value).Distinct().ToList();
        var papers = await (
                from assignment in _context.TaskAssignments.AsNoTracking()
                where assignment.ManagerTaskId != null && taskIds.Contains(assignment.ManagerTaskId.Value)
                      && handlers.Contains(assignment.ReviewerUserId) && assignment.Status != Statuses.TaskAssignment.Cancelled
                select new { TaskId = assignment.ManagerTaskId!.Value, assignment.Id, assignment.ReviewerUserId, assignment.Status })
            .ToListAsync();
        var grades = await _assignments.GradesAsync(papers.Select(p => p.Id).ToList());
        var caller = _access.CallerUserId;

        var result = new List<SupportRequestDto>();
        foreach (var request in requests)
        {
            var task = tasks.GetValueOrDefault(request.ManagerTaskId);
            var mine = papers.Where(p => p.TaskId == request.ManagerTaskId && p.ReviewerUserId == request.HandlerUserId).ToList();
            result.Add(new SupportRequestDto
            {
                Id = request.Id,
                CampaignId = request.CampaignId,
                CampaignName = task?.Campaign.Name ?? string.Empty,
                TaskId = request.ManagerTaskId,
                TaskTitle = task == null ? string.Empty
                    : task.Kind == PostAssessments.TaskKind.Managers ? PostAssessmentCampaignReader.ManagersTaskTitle : task.Department ?? string.Empty,
                OrganizationName = task?.Organization ?? string.Empty,
                Target = request.Target,
                WantsCompose = request.WantsCompose,
                WantsGrading = request.WantsGrading,
                Message = request.Message,
                Status = request.Status,
                RequestedByName = names.GetValueOrDefault(request.RequestedByUserId),
                HandlerUserId = request.HandlerUserId,
                HandlerName = request.HandlerUserId is { } handler ? names.GetValueOrDefault(handler) : null,
                CreatedAt = request.CreatedAt,
                AssignedAt = request.AssignedAt,
                AcceptedAt = request.AcceptedAt,
                ResolvedAt = request.ResolvedAt,
                ResolutionNote = request.ResolutionNote,
                SubmitDueAt = task?.Campaign.SubmitDueAt ?? default,
                ReviewDueAt = task?.Campaign.ReviewDueAt ?? default,
                PapersToGrade = mine.Count,
                PapersLeft = mine.Count(p => GradeLeft(p.Status, grades.GetValueOrDefault(p.Id)?.Status)),
                Actions = platform ? PlatformActions(request) : await ActionsAsync(request, caller),
            });
        }
        return result.OrderBy(r => Statuses.SupportRequest.Live.Contains(r.Status) ? 0 : 1).ThenByDescending(r => r.CreatedAt).ToList();
    }

    /// <summary>A paper the handler still owes a grade: handed in, and its grade neither waiting for approval nor final.</summary>
    public static bool GradeLeft(string assignmentStatus, string? evaluationStatus) =>
        assignmentStatus == Statuses.TaskAssignment.Submitted
        && evaluationStatus is not (Statuses.TaskEvaluation.AwaitingApproval or Statuses.TaskEvaluation.Final);

    private static List<string> PlatformActions(PostAssessmentSupportRequest request) =>
        request.Status is Statuses.SupportRequest.Open or Statuses.SupportRequest.Assigned
            ? new List<string> { SupportAction.AssignMentor, SupportAction.Decline }
            : new List<string>();

    private async Task<List<string>> ActionsAsync(PostAssessmentSupportRequest request, Guid? caller)
    {
        var actions = new List<string>();
        var live = Statuses.SupportRequest.Live.Contains(request.Status);
        if (live && _access.CallerOrganizationId == request.OrganizationId && (_access.IsOwner || request.RequestedByUserId == caller
                                                                            || await RunsTaskAsync(request)))
        {
            actions.Add(SupportAction.Cancel);
        }
        if (request.Target == PostAssessments.SupportTarget.Research && _access.IsResearch
            && _access.CallerOrganizationId == request.OrganizationId)
        {
            if (request.Status == Statuses.SupportRequest.Open)
            {
                actions.Add(SupportAction.Accept);
                actions.Add(SupportAction.Decline);
            }
        }
        if (request.Target == PostAssessments.SupportTarget.Mentor && request.Status == Statuses.SupportRequest.Assigned
            && request.HandlerUserId == caller)
        {
            actions.Add(SupportAction.Accept);
            actions.Add(SupportAction.Return);
        }
        if (request.Status == Statuses.SupportRequest.InProgress && request.HandlerUserId == caller)
        {
            actions.Add(SupportAction.Complete);
            actions.Add(SupportAction.Return);
        }
        return actions;
    }

    /// <summary>Whether the caller runs the request's task now.</summary>
    public async Task<bool> RunsTaskAsync(PostAssessmentSupportRequest request)
    {
        if (_access.CallerOrganizationId != request.OrganizationId)
        {
            return false;
        }
        var task = await _context.PostAssessmentManagerTasks.AsNoTracking().FirstAsync(t => t.Id == request.ManagerTaskId);
        var handlers = await _assignments.HandlerUserIdsAsync(task);
        return _access.CallerUserId is { } caller && handlers.Contains(caller);
    }

    public async Task<PostAssessmentSupportRequest> ForUpdateAsync(Guid id) =>
        await _context.PostAssessmentSupportRequests.FirstOrDefaultAsync(r => r.Id == id)
        ?? throw new NotFoundException(NotFoundMessage);

    /// <summary>Tells the people concerned (a notification row + a push after the commit).</summary>
    public void Notify(IEnumerable<Guid> userIds, string type, string title, string message, PostAssessmentSupportRequest request,
        INotificationSender sender, IAfterCommitQueue afterCommit)
    {
        foreach (var userId in userIds.Distinct().Where(id => id != Guid.Empty && id != _access.CallerUserId))
        {
            _context.Notifications.Add(new Notification
            {
                RecipientUserId = userId,
                Type = type,
                Title = title,
                Message = message,
                RelatedEntityType = PostAssessments.SupportRequestEntity,
                RelatedEntityId = request.Id,
            });
            var payload = new { supportRequestId = request.Id, taskId = request.ManagerTaskId };
            afterCommit.Enqueue($"push {type} to user {userId}",
                ct => sender.SendNotificationToUserAsync(userId, title, message, type, payload, ct));
        }
    }

    public static string TargetLabel(string target) => target == PostAssessments.SupportTarget.Research ? "R&D" : "mentor DigiTalent";

    public static string WorkLabel(PostAssessmentSupportRequest request) => (request.WantsCompose, request.WantsGrading) switch
    {
        (true, true) => "soạn bài và chấm bài",
        (true, false) => "soạn bài",
        _ => "chấm bài",
    };
}

public class GetSupportRequestsUseCaseInput
{
    public Guid? TaskId { get; set; }
}

/// <summary>The requests the caller sends, takes or follows.</summary>
public class GetSupportRequestsUseCase : IUseCase<GetSupportRequestsUseCaseInput, List<SupportRequestDto>>
{
    private readonly PostAssessmentSupport _support;

    public GetSupportRequestsUseCase(PostAssessmentSupport support)
    {
        _support = support;
    }

    public async Task<List<SupportRequestDto>> ExecuteAsync(GetSupportRequestsUseCaseInput input) =>
        await _support.DtosAsync(await _support.VisibleAsync(platform: false, input.TaskId), platform: false);
}

public class CreateSupportRequestUseCaseInput
{
    public Guid TaskId { get; set; }
    /// <summary>RND | MENTOR.</summary>
    public string? Target { get; set; }
    public bool WantsCompose { get; set; }
    public bool WantsGrading { get; set; }
    public string? Message { get; set; }
}

public class CreateSupportRequestUseCaseValidator : AbstractValidator<CreateSupportRequestUseCaseInput>
{
    public CreateSupportRequestUseCaseValidator()
    {
        RuleFor(x => x.TaskId).NotEmpty().WithMessage("Chọn nhiệm vụ cần hỗ trợ.");
        RuleFor(x => x.Target).Must(t => t != null && PostAssessments.SupportTarget.All.Contains(t))
            .WithMessage("Chọn gửi tới R&D hay mentor DigiTalent.");
        RuleFor(x => x).Must(x => x.WantsCompose || x.WantsGrading).WithName("wantsCompose")
            .WithMessage("Chọn việc cần hỗ trợ: soạn bài, chấm bài hoặc cả hai.");
        RuleFor(x => x.Message).Cascade(CascadeMode.Stop)
            .Must(m => (m ?? string.Empty).Trim().Length >= PostAssessments.SupportMessageMinLength)
            .WithMessage($"Lời nhắn cần ít nhất {PostAssessments.SupportMessageMinLength} ký tự.")
            .Must(PostAssessmentText.HasWords).WithMessage("Lời nhắn bằng chữ.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage)
            .MaximumLength(PostAssessments.SupportMessageMaxLength).WithMessage($"Lời nhắn tối đa {PostAssessments.SupportMessageMaxLength} ký tự.");
    }
}

/// <summary>
/// "Nhờ R&amp;D soạn bài" / "Mời R&amp;D chấm" / "Yêu cầu mentor hỗ trợ" (R22): whoever runs a task in a running campaign asks
/// for help; one live request per task and target. R&amp;D only when the company's R&amp;D is in charge.
/// </summary>
public class CreateSupportRequestUseCase : IUseCase<CreateSupportRequestUseCaseInput, SupportRequestDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly GradingDesk _desk;
    private readonly PostAssessmentSupport _support;
    private readonly INotificationSender _sender;
    private readonly IAfterCommitQueue _afterCommit;
    private readonly IAuditService _audit;

    public CreateSupportRequestUseCase(IApplicationDbContext context, PostAssessmentAccess access, GradingDesk desk,
        PostAssessmentSupport support, INotificationSender sender, IAfterCommitQueue afterCommit, IAuditService audit)
    {
        _context = context;
        _access = access;
        _desk = desk;
        _support = support;
        _sender = sender;
        _afterCommit = afterCommit;
        _audit = audit;
    }

    public async Task<SupportRequestDto> ExecuteAsync(CreateSupportRequestUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var target = input.Target!;
        var request = await _context.InSerializableTransactionAsync(async () =>
        {
            var task = await (await _access.VisibleTasksAsync(organizationId)).FirstOrDefaultAsync(t => t.Id == input.TaskId)
                       ?? throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
            if (!await _desk.HandlesAsync(task))
            {
                throw new ConflictException("Chỉ người phụ trách nhiệm vụ mới gửi yêu cầu hỗ trợ.", "taskId", "TASK_NOT_YOURS");
            }
            var campaign = await _context.PostAssessmentCampaigns.AsNoTracking().FirstAsync(c => c.Id == task.CampaignId);
            if (campaign.Status != Statuses.PostAssessmentCampaign.Open
                || task.Status is not (Statuses.PostAssessmentTask.Open or Statuses.PostAssessmentTask.Assigned))
            {
                throw new ConflictException("Đợt hoặc nhiệm vụ không còn chạy.", "status", "CAMPAIGN_NOT_OPEN");
            }
            var research = target == PostAssessments.SupportTarget.Research ? await _support.ResearchUsersAsync(organizationId) : Array.Empty<Guid>();
            if (target == PostAssessments.SupportTarget.Research && research.Count == 0)
            {
                throw new ConflictException("Doanh nghiệp chưa có R&D phụ trách (bật R&D và có tài khoản R&D đang hoạt động).", "target",
                    "RND_NOT_AVAILABLE");
            }
            if (input.WantsCompose && await _context.PracticalTaskTemplates.AsNoTracking()
                    .AnyAsync(p => p.ManagerTaskId == task.Id && p.Status != Statuses.TaskTemplate.Archived && p.LockedAt != null))
            {
                throw new ConflictException("Bài đã giao cho nhân viên nên không soạn lại được. Chỉ nhờ chấm bài.", "wantsCompose", "PAPER_LOCKED");
            }
            if (await _context.PostAssessmentSupportRequests.AnyAsync(r => r.ManagerTaskId == task.Id && r.Target == target
                                                                          && Statuses.SupportRequest.Live.Contains(r.Status)))
            {
                throw new ConflictException("Nhiệm vụ này đã có một yêu cầu đang mở tới " + PostAssessmentSupport.TargetLabel(target) + ".",
                    "target", "SUPPORT_REQUEST_OPEN");
            }
            var created = new PostAssessmentSupportRequest
            {
                OrganizationId = organizationId,
                CampaignId = campaign.Id,
                ManagerTaskId = task.Id,
                Target = target,
                WantsCompose = input.WantsCompose,
                WantsGrading = input.WantsGrading,
                Message = input.Message!.Trim(),
                Status = Statuses.SupportRequest.Open,
                RequestedByUserId = _access.CallerUserId!.Value,
            };
            _context.PostAssessmentSupportRequests.Add(created);
            var recipients = target == PostAssessments.SupportTarget.Research ? research.ToList() : await _support.PlatformAdminUsersAsync();
            _support.Notify(recipients, PostAssessments.NotificationType.SupportRequested, "Có yêu cầu hỗ trợ đánh giá mới",
                $"Đợt “{campaign.Name}” cần {PostAssessmentSupport.WorkLabel(created)}.", created, _sender, _afterCommit);
            await _context.SaveChangesAsync();
            return created;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.SupportRequested, PostAssessments.SupportRequestEntity, request.Id,
            newValues: new { request.Target, request.WantsCompose, request.WantsGrading, taskId = request.ManagerTaskId });
        return (await _support.DtosAsync(new[] { request }, platform: false)).Single();
    }
}

/// <summary>A change of a request; each action has its own input type, so each use case is resolved on its own.</summary>
public abstract class ChangeSupportRequestUseCaseInput
{
    [JsonIgnore]
    public Guid RequestId { get; set; }
    /// <summary>Reason (cancel, decline) or note (complete, return).</summary>
    public string? Note { get; set; }
}

public class ChangeSupportRequestUseCaseValidator : AbstractValidator<ChangeSupportRequestUseCaseInput>
{
    public ChangeSupportRequestUseCaseValidator()
    {
        RuleFor(x => x.Note)
            .MaximumLength(PostAssessments.NoteMaxLength).WithMessage($"Ghi chú tối đa {PostAssessments.NoteMaxLength} ký tự.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);
    }
}

public sealed class CancelSupportRequestUseCaseInput : ChangeSupportRequestUseCaseInput
{
}

public class CancelSupportRequestUseCaseValidator : AbstractValidator<CancelSupportRequestUseCaseInput>
{
    public CancelSupportRequestUseCaseValidator()
    {
        Include(new ChangeSupportRequestUseCaseValidator());
    }
}

public sealed class AcceptSupportRequestUseCaseInput : ChangeSupportRequestUseCaseInput
{
}

public class AcceptSupportRequestUseCaseValidator : AbstractValidator<AcceptSupportRequestUseCaseInput>
{
    public AcceptSupportRequestUseCaseValidator()
    {
        Include(new ChangeSupportRequestUseCaseValidator());
    }
}

public sealed class CompleteSupportRequestUseCaseInput : ChangeSupportRequestUseCaseInput
{
}

public class CompleteSupportRequestUseCaseValidator : AbstractValidator<CompleteSupportRequestUseCaseInput>
{
    public CompleteSupportRequestUseCaseValidator()
    {
        Include(new ChangeSupportRequestUseCaseValidator());
    }
}

public sealed class ReturnSupportRequestUseCaseInput : ChangeSupportRequestUseCaseInput
{
}

public class ReturnSupportRequestUseCaseValidator : AbstractValidator<ReturnSupportRequestUseCaseInput>
{
    public ReturnSupportRequestUseCaseValidator()
    {
        Include(new ChangeSupportRequestUseCaseValidator());
    }
}

public sealed class DeclineSupportRequestUseCaseInput : ChangeSupportRequestUseCaseInput
{
}

public class DeclineSupportRequestUseCaseValidator : AbstractValidator<DeclineSupportRequestUseCaseInput>
{
    public DeclineSupportRequestUseCaseValidator()
    {
        Include(new ChangeSupportRequestUseCaseValidator());
    }
}

public sealed class DeclinePlatformSupportRequestUseCaseInput : ChangeSupportRequestUseCaseInput
{
}

public class DeclinePlatformSupportRequestUseCaseValidator : AbstractValidator<DeclinePlatformSupportRequestUseCaseInput>
{
    public DeclinePlatformSupportRequestUseCaseValidator()
    {
        Include(new ChangeSupportRequestUseCaseValidator());
    }
}

/// <summary>A reason that says something (≥ 10 characters, with words), required to decline, send back or cancel.</summary>
internal static class SupportReason
{
    public static string Require(string? note, string what)
    {
        var text = (note ?? string.Empty).Trim();
        if (text.Length < PostAssessments.ReasonMinLength || !PostAssessmentText.HasWords(text))
        {
            throw new BadRequestException($"{what} cần ít nhất {PostAssessments.ReasonMinLength} ký tự.", "note", "REASON_REQUIRED");
        }
        return text;
    }
}

/// <summary>The one who sent a request (or runs the task, or the owner) withdraws it; papers given to the helper come back.</summary>
public class CancelSupportRequestUseCase : IUseCase<CancelSupportRequestUseCaseInput, SupportRequestDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentSupport _support;
    private readonly INotificationSender _sender;
    private readonly IAfterCommitQueue _afterCommit;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public CancelSupportRequestUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentSupport support,
        INotificationSender sender, IAfterCommitQueue afterCommit, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _support = support;
        _sender = sender;
        _afterCommit = afterCommit;
        _audit = audit;
        _clock = clock;
    }

    public async Task<SupportRequestDto> ExecuteAsync(CancelSupportRequestUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var request = await _context.InSerializableTransactionAsync(async () =>
        {
            var request = await _support.ForUpdateAsync(input.RequestId);
            if (request.OrganizationId != organizationId)
            {
                throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
            }
            if (!_access.IsOwner && request.RequestedByUserId != _access.CallerUserId && !await _support.RunsTaskAsync(request))
            {
                throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
            }
            if (!Statuses.SupportRequest.Live.Contains(request.Status))
            {
                throw new ConflictException("Yêu cầu đã kết thúc.", "status", "SUPPORT_REQUEST_CLOSED");
            }
            request.Status = Statuses.SupportRequest.Cancelled;
            request.ResolvedAt = _clock.GetUtcNow();
            request.ResolutionNote = string.IsNullOrWhiteSpace(input.Note) ? null : input.Note.Trim();
            if (request.HandlerUserId is { } handler)
            {
                _support.Notify(new[] { handler }, PostAssessments.NotificationType.SupportUpdated, "Yêu cầu hỗ trợ đã được hủy",
                    "Doanh nghiệp đã hủy yêu cầu bạn đang nhận.", request, _sender, _afterCommit);
            }
            await _context.SaveChangesAsync();
            return request;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.SupportCancelled, PostAssessments.SupportRequestEntity, request.Id,
            newValues: new { request.ResolutionNote });
        return (await _support.DtosAsync(new[] { request }, platform: false)).Single();
    }
}

/// <summary>
/// R&amp;D takes an open R&amp;D request; a mentor takes the request the Platform Admin gave them. Either way it moves to
/// IN_PROGRESS and the person who runs the task is told.
/// </summary>
public class AcceptSupportRequestUseCase : IUseCase<AcceptSupportRequestUseCaseInput, SupportRequestDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentSupport _support;
    private readonly PostAssessmentAssignments _assignments;
    private readonly INotificationSender _sender;
    private readonly IAfterCommitQueue _afterCommit;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public AcceptSupportRequestUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentSupport support,
        PostAssessmentAssignments assignments, INotificationSender sender, IAfterCommitQueue afterCommit, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _support = support;
        _assignments = assignments;
        _sender = sender;
        _afterCommit = afterCommit;
        _audit = audit;
        _clock = clock;
    }

    public async Task<SupportRequestDto> ExecuteAsync(AcceptSupportRequestUseCaseInput input)
    {
        var caller = _access.CallerUserId ?? throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
        var request = await _context.InSerializableTransactionAsync(async () =>
        {
            var request = await _support.ForUpdateAsync(input.RequestId);
            var now = _clock.GetUtcNow();
            if (request.Target == PostAssessments.SupportTarget.Research)
            {
                if (!_access.IsResearch || _access.CallerOrganizationId != request.OrganizationId)
                {
                    throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
                }
                if (await PostAssessmentAccess.IsTrialLimitedAsync(_context, request.OrganizationId))
                {
                    throw new ForbiddenException(PostAssessmentAccess.TrialLockedMessage);
                }
                if (request.Status != Statuses.SupportRequest.Open)
                {
                    throw new ConflictException(request.Status == Statuses.SupportRequest.InProgress
                        ? "Một tài khoản R&D khác đã nhận yêu cầu này."
                        : "Yêu cầu không còn mở.", "status", "SUPPORT_REQUEST_TAKEN");
                }
                request.HandlerUserId = caller;
            }
            else
            {
                if (request.HandlerUserId != caller)
                {
                    throw new NotFoundException(PostAssessmentSupport.NotFoundMessage); // R19: a mentor not assigned
                }
                if (request.Status != Statuses.SupportRequest.Assigned)
                {
                    throw new ConflictException("Yêu cầu không chờ bạn nhận.", "status", "SUPPORT_REQUEST_TAKEN");
                }
            }
            await EnsureCampaignOpenAsync(request);
            request.Status = Statuses.SupportRequest.InProgress;
            request.AcceptedAt = now;
            var task = await _context.PostAssessmentManagerTasks.AsNoTracking().FirstAsync(t => t.Id == request.ManagerTaskId);
            _support.Notify((await _assignments.HandlerUserIdsAsync(task)).Append(request.RequestedByUserId),
                PostAssessments.NotificationType.SupportUpdated, "Yêu cầu hỗ trợ đã được nhận",
                request.WantsGrading
                    ? $"{PostAssessmentSupport.TargetLabel(request.Target)} đã nhận {PostAssessmentSupport.WorkLabel(request)}. Chọn những bài nhờ chấm ở trang nhiệm vụ."
                    : $"{PostAssessmentSupport.TargetLabel(request.Target)} đã nhận {PostAssessmentSupport.WorkLabel(request)}.",
                request, _sender, _afterCommit);
            await _context.SaveChangesAsync();
            return request;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.SupportAccepted, PostAssessments.SupportRequestEntity, request.Id,
            newValues: new { handlerUserId = caller });
        return (await _support.DtosAsync(new[] { request }, platform: false)).Single();
    }

    private async Task EnsureCampaignOpenAsync(PostAssessmentSupportRequest request)
    {
        var open = await _context.PostAssessmentCampaigns.AsNoTracking()
            .AnyAsync(c => c.Id == request.CampaignId && c.Status == Statuses.PostAssessmentCampaign.Open);
        if (!open)
        {
            throw new ConflictException("Đợt không còn chạy.", "status", "CAMPAIGN_NOT_OPEN");
        }
    }
}

/// <summary>
/// The helper says the work is done (§6.5): a paper must be written when writing was asked, and every paper they were
/// chosen to grade must carry their completed grade (SUPPORT_WORK_PENDING).
/// </summary>
public class CompleteSupportRequestUseCase : IUseCase<CompleteSupportRequestUseCaseInput, SupportRequestDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentSupport _support;
    private readonly PostAssessmentAssignments _assignments;
    private readonly PaperReader _papers;
    private readonly INotificationSender _sender;
    private readonly IAfterCommitQueue _afterCommit;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public CompleteSupportRequestUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentSupport support,
        PostAssessmentAssignments assignments, PaperReader papers, INotificationSender sender, IAfterCommitQueue afterCommit,
        IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _support = support;
        _assignments = assignments;
        _papers = papers;
        _sender = sender;
        _afterCommit = afterCommit;
        _audit = audit;
        _clock = clock;
    }

    public async Task<SupportRequestDto> ExecuteAsync(CompleteSupportRequestUseCaseInput input)
    {
        var caller = _access.CallerUserId ?? throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
        var request = await _context.InSerializableTransactionAsync(async () =>
        {
            var request = await _support.ForUpdateAsync(input.RequestId);
            if (request.HandlerUserId != caller)
            {
                throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
            }
            if (request.Status != Statuses.SupportRequest.InProgress)
            {
                throw new ConflictException("Yêu cầu không ở trạng thái đang làm.", "status", "SUPPORT_REQUEST_CLOSED");
            }
            if (request.WantsCompose)
            {
                var paper = await _context.PracticalTaskTemplates.AsNoTracking()
                    .FirstOrDefaultAsync(p => p.ManagerTaskId == request.ManagerTaskId && p.Status != Statuses.TaskTemplate.Archived);
                if (paper == null)
                {
                    throw new ConflictException("Chưa có bài đánh giá cho nhiệm vụ này.", "paper", "PAPER_MISSING");
                }
                var summary = await _papers.SummaryAsync(request.ManagerTaskId);
                if (summary is { ProblemCount: > 0 })
                {
                    throw new ConflictException($"Bài còn {summary.ProblemCount} chỗ cần sửa trước khi giao.", "paper", "PAPER_INCOMPLETE");
                }
            }
            if (request.WantsGrading)
            {
                var mine = await _context.TaskAssignments.AsNoTracking()
                    .Where(a => a.ManagerTaskId == request.ManagerTaskId && a.ReviewerUserId == caller && a.Status != Statuses.TaskAssignment.Cancelled)
                    .ToListAsync();
                var grades = await _assignments.GradesAsync(mine.Select(a => a.Id).ToList());
                var left = mine.Count(a => PostAssessmentSupport.GradeLeft(a.Status, grades.GetValueOrDefault(a.Id)?.Status));
                var pending = mine.Count(a => PostAssessmentAssignments.IsPending(a.Status) && _clock.GetUtcNow() <= PostAssessmentAssignments.DueOf(a));
                if (left + pending > 0)
                {
                    throw new ConflictException(left > 0
                            ? $"Còn {left} bài bạn được nhờ chấm chưa hoàn tất."
                            : $"Còn {pending} người chưa nộp bài bạn được nhờ chấm.", "status", "SUPPORT_WORK_PENDING");
                }
            }
            request.Status = Statuses.SupportRequest.Done;
            request.ResolvedAt = _clock.GetUtcNow();
            request.ResolutionNote = string.IsNullOrWhiteSpace(input.Note) ? null : input.Note.Trim();
            var task = await _context.PostAssessmentManagerTasks.AsNoTracking().FirstAsync(t => t.Id == request.ManagerTaskId);
            _support.Notify((await _assignments.HandlerUserIdsAsync(task)).Append(request.RequestedByUserId),
                PostAssessments.NotificationType.SupportUpdated, "Yêu cầu hỗ trợ đã xong",
                $"{PostAssessmentSupport.TargetLabel(request.Target)} đã xong {PostAssessmentSupport.WorkLabel(request)}."
                + (request.WantsGrading ? " Duyệt các phiếu chấm rồi công bố kết quả." : string.Empty),
                request, _sender, _afterCommit);
            await _context.SaveChangesAsync();
            return request;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.SupportCompleted, PostAssessments.SupportRequestEntity, request.Id,
            newValues: new { request.ResolutionNote });
        return (await _support.DtosAsync(new[] { request }, platform: false)).Single();
    }
}

/// <summary>
/// The helper hands the request back with a note: a mentor before taking it (ASSIGNED → OPEN, the Platform Admin assigns
/// again), R&amp;D or a mentor while working on it (IN_PROGRESS → OPEN). Papers they were grading go back to whoever runs the task.
/// </summary>
public class ReturnSupportRequestUseCase : IUseCase<ReturnSupportRequestUseCaseInput, SupportRequestDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentSupport _support;
    private readonly PostAssessmentAssignments _assignments;
    private readonly INotificationSender _sender;
    private readonly IAfterCommitQueue _afterCommit;
    private readonly IAuditService _audit;

    public ReturnSupportRequestUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentSupport support,
        PostAssessmentAssignments assignments, INotificationSender sender, IAfterCommitQueue afterCommit, IAuditService audit)
    {
        _context = context;
        _access = access;
        _support = support;
        _assignments = assignments;
        _sender = sender;
        _afterCommit = afterCommit;
        _audit = audit;
    }

    public async Task<SupportRequestDto> ExecuteAsync(ReturnSupportRequestUseCaseInput input)
    {
        var caller = _access.CallerUserId ?? throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
        var note = SupportReason.Require(input.Note, "Ghi chú trả lại");
        var request = await _context.InSerializableTransactionAsync(async () =>
        {
            var request = await _support.ForUpdateAsync(input.RequestId);
            if (request.HandlerUserId != caller)
            {
                throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
            }
            if (request.Status is not (Statuses.SupportRequest.Assigned or Statuses.SupportRequest.InProgress))
            {
                throw new ConflictException("Yêu cầu không còn ở chỗ bạn.", "status", "SUPPORT_REQUEST_CLOSED");
            }
            request.Status = Statuses.SupportRequest.Open;
            request.HandlerUserId = null;
            request.AssignedAt = null;
            request.AcceptedAt = null;
            request.ResolutionNote = note;
            var task = await _context.PostAssessmentManagerTasks.AsNoTracking().FirstAsync(t => t.Id == request.ManagerTaskId);
            var told = (await _assignments.HandlerUserIdsAsync(task)).Append(request.RequestedByUserId).ToList();
            if (request.Target == PostAssessments.SupportTarget.Mentor)
            {
                told.AddRange(await _support.PlatformAdminUsersAsync());
            }
            _support.Notify(told, PostAssessments.NotificationType.SupportUpdated, "Yêu cầu hỗ trợ được trả lại",
                $"{PostAssessmentSupport.TargetLabel(request.Target)}: {note}", request, _sender, _afterCommit);
            await _context.SaveChangesAsync();
            return request;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.SupportReturned, PostAssessments.SupportRequestEntity, request.Id,
            newValues: new { note });
        return (await _support.DtosAsync(new[] { request }, platform: false)).Single();
    }
}

/// <summary>R&amp;D declines an R&amp;D request it cannot take, with a reason.</summary>
public class DeclineSupportRequestUseCase : IUseCase<DeclineSupportRequestUseCaseInput, SupportRequestDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentSupport _support;
    private readonly PostAssessmentAssignments _assignments;
    private readonly INotificationSender _sender;
    private readonly IAfterCommitQueue _afterCommit;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public DeclineSupportRequestUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentSupport support,
        PostAssessmentAssignments assignments, INotificationSender sender, IAfterCommitQueue afterCommit, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _support = support;
        _assignments = assignments;
        _sender = sender;
        _afterCommit = afterCommit;
        _audit = audit;
        _clock = clock;
    }

    public async Task<SupportRequestDto> ExecuteAsync(DeclineSupportRequestUseCaseInput input)
    {
        var reason = SupportReason.Require(input.Note, "Lý do từ chối");
        var request = await _context.InSerializableTransactionAsync(async () =>
        {
            var request = await _support.ForUpdateAsync(input.RequestId);
            if (request.Target != PostAssessments.SupportTarget.Research || !_access.IsResearch
                || _access.CallerOrganizationId != request.OrganizationId)
            {
                throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
            }
            if (request.Status != Statuses.SupportRequest.Open)
            {
                throw new ConflictException("Chỉ từ chối được yêu cầu chưa có người nhận.", "status", "SUPPORT_REQUEST_TAKEN");
            }
            await DeclineAsync(_context, _support, _assignments, request, reason, _clock.GetUtcNow(), _sender, _afterCommit);
            await _context.SaveChangesAsync();
            return request;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.SupportDeclined, PostAssessments.SupportRequestEntity, request.Id,
            newValues: new { reason });
        return (await _support.DtosAsync(new[] { request }, platform: false)).Single();
    }

    public static async Task DeclineAsync(IApplicationDbContext context, PostAssessmentSupport support, PostAssessmentAssignments assignments,
        PostAssessmentSupportRequest request, string reason, DateTimeOffset now, INotificationSender sender, IAfterCommitQueue afterCommit)
    {
        request.Status = Statuses.SupportRequest.Declined;
        request.ResolvedAt = now;
        request.ResolutionNote = reason;
        var task = await context.PostAssessmentManagerTasks.AsNoTracking().FirstAsync(t => t.Id == request.ManagerTaskId);
        support.Notify((await assignments.HandlerUserIdsAsync(task)).Append(request.RequestedByUserId),
            PostAssessments.NotificationType.SupportUpdated, "Yêu cầu hỗ trợ bị từ chối",
            $"{PostAssessmentSupport.TargetLabel(request.Target)}: {reason}", request, sender, afterCommit);
    }
}

// ----- Platform Admin (PA-20) --------------------------------------------------------------------

public class GetPlatformSupportRequestsUseCaseInput
{
    /// <summary>OPEN | ASSIGNED | IN_PROGRESS | DONE | DECLINED | CANCELLED; null = all.</summary>
    public string? Status { get; set; }
}

public sealed class PlatformMentorOptionDto
{
    public Guid UserId { get; init; }
    public string Name { get; init; } = string.Empty;
    /// <summary>Mentor requests they hold now (assigned or in progress).</summary>
    public int OpenRequests { get; init; }
}

public sealed class GetPlatformSupportRequestsUseCaseOutput
{
    public List<SupportRequestDto> Items { get; init; } = new();
    public List<PlatformMentorOptionDto> Mentors { get; init; } = new();
}

/// <summary>PA-20 "Hỗ trợ đánh giá": the mentor requests of every company — the request only, no employee data (Q26).</summary>
public class GetPlatformSupportRequestsUseCase : IUseCase<GetPlatformSupportRequestsUseCaseInput, GetPlatformSupportRequestsUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentSupport _support;
    private readonly TimeProvider _clock;

    public GetPlatformSupportRequestsUseCase(IApplicationDbContext context, PostAssessmentSupport support, TimeProvider clock)
    {
        _context = context;
        _support = support;
        _clock = clock;
    }

    public async Task<GetPlatformSupportRequestsUseCaseOutput> ExecuteAsync(GetPlatformSupportRequestsUseCaseInput input)
    {
        if (input.Status != null && !Statuses.SupportRequest.All.Contains(input.Status))
        {
            throw new BadRequestException("Bộ lọc trạng thái không hợp lệ.", "status", "STATUS_INVALID");
        }
        var requests = (await _support.VisibleAsync(platform: true))
            .Where(r => input.Status == null || r.Status == input.Status)
            .ToList();
        var now = _clock.GetUtcNow();
        var mentors = await (
                from user in _context.Users.AsNoTracking()
                join userRole in _context.UserRoles.AsNoTracking() on user.Id equals userRole.UserId
                join role in _context.Roles.AsNoTracking() on userRole.RoleId equals role.Id
                where role.Code == Roles.Mentor && user.OrganizationId == null
                      && (user.Status == Statuses.User.Active
                          || (user.Status == Statuses.User.Locked && user.LockedUntil != null && user.LockedUntil <= now))
                select new { user.Id, user.DisplayName })
            .Distinct()
            .ToListAsync();
        var mentorIds = mentors.Select(m => m.Id).ToList();
        var load = await _context.PostAssessmentSupportRequests.AsNoTracking()
            .Where(r => r.HandlerUserId != null && mentorIds.Contains(r.HandlerUserId.Value)
                        && (r.Status == Statuses.SupportRequest.Assigned || r.Status == Statuses.SupportRequest.InProgress))
            .GroupBy(r => r.HandlerUserId!.Value)
            .Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Key, g => g.Count);
        return new GetPlatformSupportRequestsUseCaseOutput
        {
            Items = await _support.DtosAsync(requests, platform: true),
            Mentors = mentors
                .Select(m => new PlatformMentorOptionDto { UserId = m.Id, Name = m.DisplayName, OpenRequests = load.GetValueOrDefault(m.Id) })
                .OrderBy(m => m.OpenRequests).ThenBy(m => m.Name, StringComparer.CurrentCulture)
                .ToList(),
        };
    }
}

public class AssignSupportMentorUseCaseInput
{
    [JsonIgnore]
    public Guid RequestId { get; set; }
    public Guid MentorUserId { get; set; }
}

/// <summary>The Platform Admin gives a mentor request to an active mentor (R23), or to another one before it is taken.</summary>
public class AssignSupportMentorUseCase : IUseCase<AssignSupportMentorUseCaseInput, SupportRequestDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentSupport _support;
    private readonly INotificationSender _sender;
    private readonly IAfterCommitQueue _afterCommit;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public AssignSupportMentorUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentSupport support,
        INotificationSender sender, IAfterCommitQueue afterCommit, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _support = support;
        _sender = sender;
        _afterCommit = afterCommit;
        _audit = audit;
        _clock = clock;
    }

    public async Task<SupportRequestDto> ExecuteAsync(AssignSupportMentorUseCaseInput input)
    {
        var request = await _context.InSerializableTransactionAsync(async () =>
        {
            var request = await _support.ForUpdateAsync(input.RequestId);
            if (request.Target != PostAssessments.SupportTarget.Mentor)
            {
                throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
            }
            if (request.Status is not (Statuses.SupportRequest.Open or Statuses.SupportRequest.Assigned))
            {
                throw new ConflictException("Yêu cầu đã có mentor nhận hoặc đã kết thúc.", "status", "SUPPORT_REQUEST_TAKEN");
            }
            var now = _clock.GetUtcNow();
            if (!await PostAssessmentSupport.IsActiveMentorAsync(_context, input.MentorUserId, now))
            {
                throw new BadRequestException("Chọn một mentor đang hoạt động.", "mentorUserId", "MENTOR_INVALID");
            }
            if (!await _context.PostAssessmentCampaigns.AsNoTracking()
                    .AnyAsync(c => c.Id == request.CampaignId && c.Status == Statuses.PostAssessmentCampaign.Open))
            {
                throw new ConflictException("Đợt của doanh nghiệp không còn chạy.", "status", "CAMPAIGN_NOT_OPEN");
            }
            request.Status = Statuses.SupportRequest.Assigned;
            request.HandlerUserId = input.MentorUserId;
            request.AssignedByUserId = _access.CallerUserId;
            request.AssignedAt = now;
            _support.Notify(new[] { input.MentorUserId }, PostAssessments.NotificationType.SupportAssigned, "Bạn được phân công hỗ trợ đánh giá",
                $"Một doanh nghiệp cần {PostAssessmentSupport.WorkLabel(request)}.", request, _sender, _afterCommit);
            await _context.SaveChangesAsync();
            return request;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.MentorAssigned, PostAssessments.SupportRequestEntity, request.Id,
            newValues: new { mentorUserId = input.MentorUserId });
        return (await _support.DtosAsync(new[] { request }, platform: true)).Single();
    }
}

/// <summary>The Platform Admin declines a mentor request, with a reason the company reads.</summary>
public class DeclinePlatformSupportRequestUseCase : IUseCase<DeclinePlatformSupportRequestUseCaseInput, SupportRequestDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentSupport _support;
    private readonly PostAssessmentAssignments _assignments;
    private readonly INotificationSender _sender;
    private readonly IAfterCommitQueue _afterCommit;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public DeclinePlatformSupportRequestUseCase(IApplicationDbContext context, PostAssessmentSupport support, PostAssessmentAssignments assignments,
        INotificationSender sender, IAfterCommitQueue afterCommit, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _support = support;
        _assignments = assignments;
        _sender = sender;
        _afterCommit = afterCommit;
        _audit = audit;
        _clock = clock;
    }

    public async Task<SupportRequestDto> ExecuteAsync(DeclinePlatformSupportRequestUseCaseInput input)
    {
        var reason = SupportReason.Require(input.Note, "Lý do từ chối");
        var request = await _context.InSerializableTransactionAsync(async () =>
        {
            var request = await _support.ForUpdateAsync(input.RequestId);
            if (request.Target != PostAssessments.SupportTarget.Mentor)
            {
                throw new NotFoundException(PostAssessmentSupport.NotFoundMessage);
            }
            if (request.Status is not (Statuses.SupportRequest.Open or Statuses.SupportRequest.Assigned))
            {
                throw new ConflictException("Yêu cầu đã có mentor nhận hoặc đã kết thúc.", "status", "SUPPORT_REQUEST_TAKEN");
            }
            if (request.HandlerUserId is { } mentor)
            {
                _support.Notify(new[] { mentor }, PostAssessments.NotificationType.SupportUpdated, "Yêu cầu hỗ trợ đã được thu hồi",
                    reason, request, _sender, _afterCommit);
            }
            await DeclineSupportRequestUseCase.DeclineAsync(_context, _support, _assignments, request, reason, _clock.GetUtcNow(), _sender, _afterCommit);
            await _context.SaveChangesAsync();
            return request;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.SupportDeclined, PostAssessments.SupportRequestEntity, request.Id,
            newValues: new { reason });
        return (await _support.DtosAsync(new[] { request }, platform: true)).Single();
    }
}

// ----- Who grades a paper (R11) -------------------------------------------------------------------

public class SetAssignmentReviewerUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
    /// <summary>The papers to give; empty = every paper of the task still to grade.</summary>
    public List<Guid>? AssignmentIds { get; set; }
    /// <summary>The R&amp;D account or mentor working on a grading request of the task; null = whoever runs the task grades.</summary>
    public Guid? ReviewerUserId { get; set; }
}

/// <summary>
/// "Mời R&amp;D chấm" after R&amp;D or a mentor took the grading request: the person who runs the task picks the papers they
/// grade, or takes them back (R11: never the person who did the paper, only a helper working on this task's grading).
/// </summary>
public class SetAssignmentReviewerUseCase : IUseCase<SetAssignmentReviewerUseCaseInput, List<AssignmentDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly GradingDesk _desk;
    private readonly PostAssessmentSupportScope _scope;
    private readonly PostAssessmentAssignments _assignments;
    private readonly IAuditService _audit;

    public SetAssignmentReviewerUseCase(IApplicationDbContext context, PostAssessmentAccess access, GradingDesk desk,
        PostAssessmentSupportScope scope, PostAssessmentAssignments assignments, IAuditService audit)
    {
        _context = context;
        _access = access;
        _desk = desk;
        _scope = scope;
        _assignments = assignments;
        _audit = audit;
    }

    public async Task<List<AssignmentDto>> ExecuteAsync(SetAssignmentReviewerUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var changed = await _context.InSerializableTransactionAsync(async () =>
        {
            var task = await (await _access.VisibleTasksAsync(organizationId)).FirstOrDefaultAsync(t => t.Id == input.TaskId)
                       ?? throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
            if (!await _desk.HandlesAsync(task))
            {
                throw new ConflictException("Chỉ người phụ trách nhiệm vụ mới chọn người chấm.", "taskId", "TASK_NOT_YOURS");
            }
            if (task.Status == Statuses.PostAssessmentTask.Published)
            {
                throw new ConflictException("Kết quả đã công bố.", "status", "RESULTS_PUBLISHED");
            }
            var handlers = await _assignments.HandlerUserIdsAsync(task);
            var graders = await _scope.ActiveGradersAsync(task.Id);
            var reviewer = input.ReviewerUserId ?? _access.CallerUserId!.Value;
            if (input.ReviewerUserId is { } chosen && !graders.Contains(chosen) && !handlers.Contains(chosen))
            {
                throw new BadRequestException("Người chấm phải là người phụ trách, hoặc R&D / mentor đang nhận chấm bài của nhiệm vụ này.",
                    "reviewerUserId", "REVIEWER_NOT_ALLOWED");
            }
            var query = _context.TaskAssignments.Where(a => a.ManagerTaskId == task.Id && a.Status != Statuses.TaskAssignment.Cancelled);
            var ids = input.AssignmentIds ?? new List<Guid>();
            var papers = ids.Count == 0 ? await query.ToListAsync() : await query.Where(a => ids.Contains(a.Id)).ToListAsync();
            if (ids.Count > 0 && papers.Count != ids.Distinct().Count())
            {
                throw new BadRequestException("Có bài không thuộc nhiệm vụ này.", "assignmentIds", "ASSIGNMENT_INVALID");
            }
            var reviewerEmployee = await _context.Employees.AsNoTracking().Where(e => e.UserId == reviewer).Select(e => (Guid?)e.Id).FirstOrDefaultAsync();
            if (reviewerEmployee is { } self && papers.Any(p => p.EmployeeId == self))
            {
                throw new BadRequestException("Không ai chấm bài của chính mình.", "reviewerUserId", "SELF_REVIEW");
            }
            var grades = await _assignments.GradesAsync(papers.Select(p => p.Id).ToList());
            var movable = papers.Where(p => !PostAssessmentAssignments.IsGraded(p.Status)
                                            && grades.GetValueOrDefault(p.Id)?.Status != Statuses.TaskEvaluation.AwaitingApproval).ToList();
            if (ids.Count > 0 && movable.Count < papers.Count)
            {
                throw new ConflictException("Có bài đã chấm xong hoặc đang chờ duyệt nên không đổi người chấm được.", "assignmentIds",
                    "REVIEWER_LOCKED");
            }
            foreach (var paper in movable)
            {
                paper.ReviewerUserId = reviewer;
            }
            await _context.SaveChangesAsync();
            return movable.Count;
        });
        await _audit.LogAsync(PostAssessments.AuditAction.ReviewerChanged, PostAssessments.TaskEntity, input.TaskId,
            newValues: new { input.ReviewerUserId, papers = changed });
        return await _assignments.ListAsync(input.TaskId, _access.CallerEmployeeId);
    }
}
