using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// Keeps a campaign's tasks in step with its departments (one DEPARTMENT task per participating department, one MANAGERS
/// task) and tells the people in charge. The caller saves.
/// </summary>
public class PostAssessmentTasks
{
    public const string DepartmentInUseMessage =
        "Bộ phận này đã được giao bài trong đợt, không bỏ ra được.";

    private readonly IApplicationDbContext _context;
    private readonly INotificationSender _notificationSender;
    private readonly IAfterCommitQueue _afterCommit;

    public PostAssessmentTasks(IApplicationDbContext context, INotificationSender notificationSender, IAfterCommitQueue afterCommit)
    {
        _context = context;
        _notificationSender = notificationSender;
        _afterCommit = afterCommit;
    }

    /// <summary>
    /// Creates the missing tasks (a department added back reuses its cancelled task) and cancels the tasks of departments
    /// that left. Returns the tasks that just became OPEN (to notify). Only for an opened campaign.
    /// </summary>
    public List<PostAssessmentManagerTask> Sync(PostAssessmentCampaign campaign, DateTimeOffset now)
    {
        var opening = campaign.Status == Statuses.PostAssessmentCampaign.Open;
        var activeStatus = opening ? Statuses.PostAssessmentTask.Open : Statuses.PostAssessmentTask.Waiting;
        var opened = new List<PostAssessmentManagerTask>();
        var wanted = campaign.Departments.Select(d => d.DepartmentId).ToHashSet();

        foreach (var task in campaign.Tasks.Where(t => t.Kind == PostAssessments.TaskKind.Department).ToList())
        {
            var keep = task.DepartmentId is { } id && wanted.Contains(id);
            if (!keep && task.Status != Statuses.PostAssessmentTask.Cancelled)
            {
                if (task.Status is Statuses.PostAssessmentTask.Assigned or Statuses.PostAssessmentTask.Published)
                {
                    throw new ConflictException(DepartmentInUseMessage, "departmentIds", "DEPARTMENT_IN_USE");
                }
                task.Status = Statuses.PostAssessmentTask.Cancelled;
            }
            else if (keep && task.Status == Statuses.PostAssessmentTask.Cancelled)
            {
                task.HandledByOwner = false; // it starts over with the department's head, whoever did it before it left
                Activate(task, activeStatus, now, opened);
            }
        }

        foreach (var departmentId in wanted.Where(id => campaign.Tasks.All(t => t.DepartmentId != id)))
        {
            var task = new PostAssessmentManagerTask
            {
                CampaignId = campaign.Id,
                OrganizationId = campaign.OrganizationId,
                Kind = PostAssessments.TaskKind.Department,
                DepartmentId = departmentId,
            };
            Activate(task, activeStatus, now, opened);
            campaign.Tasks.Add(task);
            _context.PostAssessmentManagerTasks.Add(task);
        }

        if (campaign.Tasks.All(t => t.Kind != PostAssessments.TaskKind.Managers))
        {
            var managers = new PostAssessmentManagerTask
            {
                CampaignId = campaign.Id,
                OrganizationId = campaign.OrganizationId,
                Kind = PostAssessments.TaskKind.Managers,
            };
            Activate(managers, activeStatus, now, opened);
            campaign.Tasks.Add(managers);
            _context.PostAssessmentManagerTasks.Add(managers);
        }

        return opened;
    }

    /// <summary>The campaign reached its start: every waiting task opens. Returns them.</summary>
    public List<PostAssessmentManagerTask> OpenWaiting(PostAssessmentCampaign campaign, DateTimeOffset now)
    {
        var opened = new List<PostAssessmentManagerTask>();
        foreach (var task in campaign.Tasks.Where(t => t.Status == Statuses.PostAssessmentTask.Waiting))
        {
            Activate(task, Statuses.PostAssessmentTask.Open, now, opened);
        }
        return opened;
    }

    private static void Activate(PostAssessmentManagerTask task, string status, DateTimeOffset now, List<PostAssessmentManagerTask> opened)
    {
        task.Status = status;
        task.SkipReason = null;
        if (status == Statuses.PostAssessmentTask.Open)
        {
            task.OpenedAt = now;
            opened.Add(task);
        }
        else
        {
            task.OpenedAt = null;
        }
    }

    /// <summary>
    /// Tells whoever has a task that just opened: the head (or the owners when nobody heads the department, or when the
    /// owner does it). Writes notification rows; pushes after the commit.
    /// </summary>
    /// <param name="takenOverBy">The owner who just pressed "Tôi làm thay": the other owners are told, not them.</param>
    public async Task NotifyOpenedAsync(PostAssessmentCampaign campaign, IReadOnlyCollection<PostAssessmentManagerTask> tasks,
        Guid? takenOverBy = null)
    {
        if (tasks.Count == 0)
        {
            return;
        }
        var heads = await HeadUsersAsync(campaign.OrganizationId, tasks.Select(t => t.DepartmentId).OfType<Guid>().ToList());
        var owners = await OwnerUserIdsAsync(_context, campaign.OrganizationId);
        var due = PostAssessmentCalendar.DayOf(campaign.AssignDueAt).ToString("dd/MM/yyyy");

        foreach (var task in tasks)
        {
            if (task.Kind == PostAssessments.TaskKind.Managers)
            {
                foreach (var owner in owners)
                {
                    Notify(owner, PostAssessments.NotificationType.TaskReceived, "Đánh giá các trưởng phòng",
                        $"Đợt “{campaign.Name}”: bạn đánh giá trực tiếp các trưởng phòng đã học xong khóa, giao bài trước {due}.",
                        campaign, task);
                }
                continue;
            }

            var head = task.DepartmentId is { } departmentId ? heads.GetValueOrDefault(departmentId) : null;
            if (task.HandledByOwner)
            {
                foreach (var owner in owners.Where(o => o != takenOverBy))
                {
                    Notify(owner, PostAssessments.NotificationType.TaskReceived, "Nhiệm vụ đánh giá sau học",
                        $"Đợt “{campaign.Name}”: chủ doanh nghiệp làm thay trưởng phòng của {head?.DepartmentName}, giao bài trước {due}.",
                        campaign, task);
                }
            }
            else if (head?.UserId is { } headUserId)
            {
                Notify(headUserId, PostAssessments.NotificationType.TaskReceived, "Nhiệm vụ đánh giá sau học",
                    $"Đợt “{campaign.Name}”: chọn người làm bài và giao bài cho {head.DepartmentName} trước {due}.",
                    campaign, task);
            }
            else
            {
                // A department keeps its head while the account is locked: no other head can be chosen, the owner can only step in.
                var (title, message) = head?.Name is { } blocked
                    ? ("Trưởng phòng không đăng nhập được",
                        $"Đợt “{campaign.Name}”: tài khoản của {blocked}, trưởng phòng {head.DepartmentName}, đang bị khóa nên không nhận được nhiệm vụ. Bạn có thể tự làm thay.")
                    : ("Bộ phận chưa có trưởng phòng",
                        $"Đợt “{campaign.Name}”: {head?.DepartmentName ?? "một bộ phận"} chưa có trưởng phòng nhận nhiệm vụ. Chọn trưởng phòng hoặc tự làm thay.");
                foreach (var owner in owners)
                {
                    Notify(owner, PostAssessments.NotificationType.NeedsManager, title, message, campaign, task);
                }
            }
        }
    }

    /// <summary>
    /// A head who had the task (open, not done by the owner) learns that it is no longer theirs: the owner took it over, or
    /// took the department out of the campaign. Without it the task would just vanish from their list.
    /// </summary>
    public async Task NotifyWithdrawnAsync(PostAssessmentCampaign campaign, IReadOnlyCollection<PostAssessmentManagerTask> tasks,
        bool takenOver, Guid? actorUserId)
    {
        if (tasks.Count == 0)
        {
            return;
        }
        var heads = await HeadUsersAsync(campaign.OrganizationId, tasks.Select(t => t.DepartmentId).OfType<Guid>().ToList());
        foreach (var task in tasks)
        {
            if (task.DepartmentId is { } departmentId && heads.GetValueOrDefault(departmentId) is { UserId: { } userId } head
                && userId != actorUserId)
            {
                Notify(userId, PostAssessments.NotificationType.TaskWithdrawn, "Bạn không còn phụ trách nhiệm vụ đánh giá",
                    takenOver
                        ? $"Đợt “{campaign.Name}”: chủ doanh nghiệp làm thay bạn phần của {head.DepartmentName}."
                        : $"Đợt “{campaign.Name}”: {head.DepartmentName} không còn tham gia đợt.",
                    campaign, task);
            }
        }
    }

    /// <summary>The assign due date is close and nobody of the task has a paper yet.</summary>
    public void NotifyDueSoon(PostAssessmentCampaign campaign, PostAssessmentManagerTask task, Guid userId, int people) =>
        Notify(userId, PostAssessments.NotificationType.DueSoon, "Sắp hết hạn giao bài",
            $"Đợt “{campaign.Name}”: còn {people} người chưa được giao bài, hạn giao {PostAssessmentCalendar.DayOf(campaign.AssignDueAt):dd/MM/yyyy}.",
            campaign, task);

    /// <summary>A head who had the task learns that the campaign was cancelled.</summary>
    public async Task NotifyCancelledAsync(PostAssessmentCampaign campaign, IReadOnlyCollection<PostAssessmentManagerTask> tasks)
    {
        var departmentTasks = tasks
            .Where(t => t.Kind == PostAssessments.TaskKind.Department && !t.HandledByOwner && t.DepartmentId != null)
            .ToList();
        if (departmentTasks.Count == 0)
        {
            return;
        }
        var heads = await HeadUsersAsync(campaign.OrganizationId, departmentTasks.Select(t => t.DepartmentId!.Value).ToList());
        foreach (var task in departmentTasks)
        {
            if (heads.GetValueOrDefault(task.DepartmentId!.Value)?.UserId is { } userId)
            {
                Notify(userId, PostAssessments.NotificationType.CampaignCancelled, "Đợt đánh giá đã hủy",
                    $"Đợt “{campaign.Name}” đã hủy: {campaign.CancelReason}", campaign, task);
            }
        }
    }

    /// <summary>Department → its current head's account (null when nobody heads it or the account cannot sign in).</summary>
    public async Task<Dictionary<Guid, HeadUser>> HeadUsersAsync(Guid organizationId, IReadOnlyCollection<Guid> departmentIds)
    {
        var ids = departmentIds.Distinct().ToList();
        var departments = await _context.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == organizationId && ids.Contains(d.Id))
            .Select(d => new { d.Id, d.Name, d.Status, d.ManagerEmployeeId })
            .ToListAsync();
        var headIds = departments.Where(d => d.ManagerEmployeeId != null).Select(d => d.ManagerEmployeeId!.Value).Distinct().ToList();
        var heads = await _context.Employees.AsNoTracking()
            .Where(e => headIds.Contains(e.Id))
            .Select(e => new { e.Id, e.FullName, e.Status, e.UserId })
            .ToDictionaryAsync(e => e.Id);
        var userIds = heads.Values.Where(e => e.UserId != null).Select(e => e.UserId!.Value).ToList();
        var users = await _context.Users.AsNoTracking()
            .Where(u => userIds.Contains(u.Id))
            .Select(u => new { u.Id, u.Status, u.LockedUntil })
            .ToDictionaryAsync(u => u.Id, u => LoginPolicy.CanSignIn(u.Status, u.LockedUntil));

        return departments.ToDictionary(d => d.Id, d =>
        {
            var head = d.ManagerEmployeeId is { } headId ? heads.GetValueOrDefault(headId) : null;
            var usable = d.Status != Statuses.MasterData.Archived && head != null && head.Status == Statuses.Employee.Active
                         && head.UserId is { } userId && users.GetValueOrDefault(userId);
            return new HeadUser(d.Name, head?.Id, head?.FullName, usable ? head!.UserId : null);
        });
    }

    /// <summary>The owners who can sign in (<see cref="LoginPolicy.CanSignIn"/>): a short lock-out must not cost them a notice.</summary>
    public static async Task<List<Guid>> OwnerUserIdsAsync(IApplicationDbContext context, Guid organizationId)
    {
        return await (
                from user in context.Users.AsNoTracking()
                join userRole in context.UserRoles.AsNoTracking() on user.Id equals userRole.UserId
                join role in context.Roles.AsNoTracking() on userRole.RoleId equals role.Id
                where user.OrganizationId == organizationId && role.Code == Roles.Owner
                      && (user.Status == Statuses.User.Active || (user.Status == Statuses.User.Locked && user.LockedUntil != null))
                select user.Id)
            .Distinct()
            .ToListAsync();
    }

    /// <summary>
    /// A task that stops running (results published, "không giao bài", its department left the campaign, the campaign
    /// cancelled) ends the support requests still live on it, so nobody is given or takes work on a closed task. A request
    /// being worked on becomes DONE when the work is necessarily finished (<paramref name="workDone"/>: publishing needs the
    /// paper handed out and every paper graded), any other CANCELLED; whoever holds it is told. The caller saves.
    /// </summary>
    public async Task EndSupportRequestsAsync(IReadOnlyCollection<Guid> taskIds, string note, string message, DateTimeOffset now,
        bool workDone = false)
    {
        if (taskIds.Count == 0)
        {
            return;
        }
        var requests = await _context.PostAssessmentSupportRequests
            .Where(r => taskIds.Contains(r.ManagerTaskId) && Statuses.SupportRequest.Live.Contains(r.Status))
            .ToListAsync();
        var stored = note.Length > PostAssessments.NoteMaxLength ? note[..PostAssessments.NoteMaxLength] : note;
        foreach (var request in requests)
        {
            request.Status = workDone && request.Status == Statuses.SupportRequest.InProgress
                ? Statuses.SupportRequest.Done
                : Statuses.SupportRequest.Cancelled;
            request.ResolvedAt = now;
            request.ResolutionNote = stored;
            if (request.HandlerUserId is not { } userId)
            {
                continue;
            }
            const string title = "Yêu cầu hỗ trợ đã kết thúc";
            _context.Notifications.Add(new Notification
            {
                RecipientUserId = userId,
                Type = PostAssessments.NotificationType.SupportUpdated,
                Title = title,
                Message = message,
                RelatedEntityType = PostAssessments.SupportRequestEntity,
                RelatedEntityId = request.Id,
            });
            var payload = new { supportRequestId = request.Id, taskId = request.ManagerTaskId };
            _afterCommit.Enqueue($"push {PostAssessments.NotificationType.SupportUpdated} to user {userId}",
                ct => _notificationSender.SendNotificationToUserAsync(userId, title, message,
                    PostAssessments.NotificationType.SupportUpdated, payload, ct));
        }
    }

    private void Notify(Guid userId, string type, string title, string message, PostAssessmentCampaign campaign,
        PostAssessmentManagerTask task)
    {
        _context.Notifications.Add(new Notification
        {
            RecipientUserId = userId,
            Type = type,
            Title = title,
            Message = message,
            RelatedEntityType = PostAssessments.TaskEntity,
            RelatedEntityId = task.Id,
        });
        var payload = new { campaignId = campaign.Id, taskId = task.Id };
        _afterCommit.Enqueue($"push {type} to user {userId}",
            ct => _notificationSender.SendNotificationToUserAsync(userId, title, message, type, payload, ct));
    }
}

/// <summary>A department's current head; <see cref="UserId"/> is null when nobody can take the task.</summary>
public sealed record HeadUser(string DepartmentName, Guid? EmployeeId, string? Name, Guid? UserId);
