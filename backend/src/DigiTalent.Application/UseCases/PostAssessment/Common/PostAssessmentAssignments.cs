using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>How far a task is: people with a paper (not taken back), how many of them handed it in and how many are graded.</summary>
public sealed record AssignmentCounts(int Assigned, int Submitted, int Graded = 0);

/// <summary>The papers handed out: due dates, lists, counts and the notices around them. The caller saves.</summary>
public class PostAssessmentAssignments
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentTasks _tasks;
    private readonly INotificationSender _notificationSender;
    private readonly IAfterCommitQueue _afterCommit;
    private readonly TimeProvider _clock;

    public PostAssessmentAssignments(IApplicationDbContext context, PostAssessmentTasks tasks, INotificationSender notificationSender,
        IAfterCommitQueue afterCommit, TimeProvider clock)
    {
        _context = context;
        _tasks = tasks;
        _notificationSender = notificationSender;
        _afterCommit = afterCommit;
        _clock = clock;
    }

    /// <summary>The last moment this person may submit: the day the paper was reopened to, else the day given with it.</summary>
    public static DateTimeOffset DueOf(TaskAssignment assignment) => assignment.ReopenedUntil ?? assignment.DueAt!.Value;

    /// <summary>Given and not handed in yet.</summary>
    public static bool IsPending(string status) => status is Statuses.TaskAssignment.Assigned or Statuses.TaskAssignment.InProgress;

    /// <summary>Handed in (graded or published included); a paper that expired unsubmitted is not.</summary>
    public static bool IsSubmitted(string status) => status is Statuses.TaskAssignment.Submitted or Statuses.TaskAssignment.Graded
        or Statuses.TaskAssignment.Passed or Statuses.TaskAssignment.Failed;

    /// <summary>Graded for good (a final grade), published or not.</summary>
    public static bool IsGraded(string status) => status is Statuses.TaskAssignment.Graded or Statuses.TaskAssignment.Passed
        or Statuses.TaskAssignment.Failed;

    public async Task<Dictionary<Guid, AssignmentCounts>> CountsAsync(IReadOnlyCollection<Guid> taskIds)
    {
        var rows = await _context.TaskAssignments.AsNoTracking()
            .Where(a => a.ManagerTaskId != null && taskIds.Contains(a.ManagerTaskId.Value) && a.Status != Statuses.TaskAssignment.Cancelled)
            .GroupBy(a => new { TaskId = a.ManagerTaskId!.Value, a.Status })
            .Select(g => new { g.Key.TaskId, g.Key.Status, Count = g.Count() })
            .ToListAsync();
        return rows.GroupBy(r => r.TaskId).ToDictionary(g => g.Key,
            g => new AssignmentCounts(g.Sum(r => r.Count), g.Where(r => IsSubmitted(r.Status)).Sum(r => r.Count),
                g.Where(r => IsGraded(r.Status)).Sum(r => r.Count)));
    }

    /// <summary>Everyone given a paper in a task; a paper taken back only while the person has no other.</summary>
    public async Task<List<AssignmentDto>> ListAsync(Guid taskId, Guid? callerEmployeeId)
    {
        var assignments = await _context.TaskAssignments.AsNoTracking()
            .Where(a => a.ManagerTaskId == taskId)
            .OrderByDescending(a => a.AssignedAt)
            .ToListAsync();
        var shown = assignments.GroupBy(a => a.EmployeeId)
            .Select(g => g.FirstOrDefault(a => a.Status != Statuses.TaskAssignment.Cancelled) ?? g.First())
            .ToList();
        var employeeIds = shown.Select(a => a.EmployeeId).ToList();
        var people = await (
                from employee in _context.Employees.AsNoTracking()
                join department in _context.Departments.AsNoTracking() on employee.DepartmentId equals department.Id
                join position in _context.JobPositions.AsNoTracking() on employee.JobPositionId equals (Guid?)position.Id into positions
                from position in positions.DefaultIfEmpty()
                where employeeIds.Contains(employee.Id)
                select new
                {
                    employee.Id,
                    employee.FullName,
                    employee.EmployeeCode,
                    Department = department.Name,
                    Position = position == null ? null : position.Name,
                })
            .ToDictionaryAsync(p => p.Id);
        var submitted = await SubmittedAtAsync(shown.Select(a => a.Id).ToList());
        var grades = await GradesAsync(shown.Select(a => a.Id).ToList());
        var graders = await new PostAssessmentSupportScope(_context).ActiveGradersAsync(taskId);
        var reviewerNames = await UserNamesAsync(shown.Select(a => a.ReviewerUserId).Distinct().ToList());
        var now = _clock.GetUtcNow();

        return shown
            .Select(a =>
            {
                var person = people.GetValueOrDefault(a.EmployeeId);
                return new AssignmentDto
                {
                    Id = a.Id,
                    EmployeeId = a.EmployeeId,
                    FullName = person?.FullName ?? string.Empty,
                    EmployeeCode = person?.EmployeeCode ?? string.Empty,
                    DepartmentName = person?.Department ?? string.Empty,
                    PositionName = person?.Position,
                    Status = a.Status,
                    AssignedAt = a.AssignedAt,
                    DueAt = DueOf(a),
                    Reopened = a.ReopenedUntil != null,
                    Overdue = IsPending(a.Status) && now > DueOf(a),
                    StartedAt = a.StartedAt,
                    SubmittedAt = submitted.TryGetValue(a.Id, out var at) ? at : null,
                    CancelReason = a.CancelReason,
                    IsSelf = a.EmployeeId == callerEmployeeId,
                    EvaluationStatus = grades.GetValueOrDefault(a.Id)?.Status,
                    Score = grades.GetValueOrDefault(a.Id) is { Status: not Statuses.TaskEvaluation.Draft } grade ? grade.OverallScore : null,
                    Verdict = grades.GetValueOrDefault(a.Id) is { Status: not Statuses.TaskEvaluation.Draft } final ? final.Verdict : null,
                    ReviewerUserId = PostAssessmentSupportScope.ExternalReviewerOf(a, graders),
                    ReviewerName = PostAssessmentSupportScope.ExternalReviewerOf(a, graders) is { } reviewer
                        ? reviewerNames.GetValueOrDefault(reviewer)
                        : null,
                    PublishedAt = a.PublishedAt,
                };
            })
            .OrderBy(a => a.Status == Statuses.TaskAssignment.Cancelled)
            .ThenBy(a => a.FullName, StringComparer.CurrentCulture)
            .ToList();
    }

    /// <summary>The grade of each paper's current submission.</summary>
    public async Task<Dictionary<Guid, TaskEvaluation>> GradesAsync(IReadOnlyCollection<Guid> assignmentIds) =>
        (await (
                from submission in _context.TaskSubmissions.AsNoTracking()
                join evaluation in _context.TaskEvaluations.AsNoTracking() on submission.Id equals evaluation.TaskSubmissionId
                where assignmentIds.Contains(submission.TaskAssignmentId) && submission.Status != Statuses.TaskSubmission.Superseded
                select new { submission.TaskAssignmentId, submission.VersionNo, Evaluation = evaluation })
            .ToListAsync())
        .GroupBy(r => r.TaskAssignmentId)
        .ToDictionary(g => g.Key, g => g.OrderByDescending(r => r.VersionNo).First().Evaluation);

    /// <summary>The name shown for a user: their employee profile, else the account's display name (R&amp;D, mentors).</summary>
    public async Task<Dictionary<Guid, string>> UserNamesAsync(IReadOnlyCollection<Guid> userIds)
    {
        var names = await _context.Users.AsNoTracking()
            .Where(u => userIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.DisplayName);
        foreach (var employee in await _context.Employees.AsNoTracking()
                     .Where(e => e.UserId != null && userIds.Contains(e.UserId.Value))
                     .Select(e => new { UserId = e.UserId!.Value, e.FullName })
                     .ToListAsync())
        {
            names[employee.UserId] = employee.FullName;
        }
        return names;
    }

    public async Task<Dictionary<Guid, DateTimeOffset>> SubmittedAtAsync(IReadOnlyCollection<Guid> assignmentIds) =>
        (await _context.TaskSubmissions.AsNoTracking()
            .Where(s => assignmentIds.Contains(s.TaskAssignmentId))
            .Select(s => new { s.TaskAssignmentId, s.SubmittedAt })
            .ToListAsync())
        .GroupBy(s => s.TaskAssignmentId)
        .ToDictionary(g => g.Key, g => g.Max(s => s.SubmittedAt));

    public async Task NotifyAssignedAsync(PostAssessmentCampaign campaign, IReadOnlyCollection<TaskAssignment> assignments)
    {
        var users = await UsersOfAsync(assignments);
        foreach (var assignment in assignments)
        {
            Notify(users.GetValueOrDefault(assignment.EmployeeId), PostAssessments.NotificationType.Assigned, "Bạn có bài đánh giá mới",
                $"“{assignment.TitleSnapshot}” trong đợt “{campaign.Name}”. Nộp trước hết ngày {Day(DueOf(assignment))}.", assignment);
        }
    }

    public async Task NotifyReopenedAsync(TaskAssignment assignment)
    {
        var users = await UsersOfAsync(new[] { assignment });
        Notify(users.GetValueOrDefault(assignment.EmployeeId), PostAssessments.NotificationType.Reopened, "Bài đánh giá được gia hạn",
            $"“{assignment.TitleSnapshot}”: bạn nộp được đến hết ngày {Day(DueOf(assignment))}.", assignment);
    }

    public async Task NotifyCancelledAsync(IReadOnlyCollection<TaskAssignment> assignments, string reason)
    {
        var users = await UsersOfAsync(assignments);
        foreach (var assignment in assignments)
        {
            Notify(users.GetValueOrDefault(assignment.EmployeeId), PostAssessments.NotificationType.AssignmentCancelled,
                "Bài đánh giá đã được thu hồi", $"Bạn không cần làm “{assignment.TitleSnapshot}” nữa: {reason}", assignment);
        }
    }

    /// <summary>Tells whoever runs the task now — the head, else the owners — that a paper is in.</summary>
    public async Task NotifySubmittedAsync(PostAssessmentManagerTask task, TaskAssignment assignment, string employeeName)
    {
        foreach (var userId in await HandlerUserIdsAsync(task))
        {
            Notify(userId, PostAssessments.NotificationType.Submitted, "Có bài đánh giá vừa nộp",
                $"{employeeName} đã nộp “{assignment.TitleSnapshot}”.", assignment);
        }
    }

    public async Task<List<Guid>> HandlerUserIdsAsync(PostAssessmentManagerTask task)
    {
        if (task.Kind == PostAssessments.TaskKind.Department && !task.HandledByOwner && task.DepartmentId is { } departmentId)
        {
            var heads = await _tasks.HeadUsersAsync(task.OrganizationId, new[] { departmentId });
            if (heads.GetValueOrDefault(departmentId)?.UserId is { } headUserId)
            {
                return new List<Guid> { headUserId };
            }
        }
        return await PostAssessmentTasks.OwnerUserIdsAsync(_context, task.OrganizationId);
    }

    public async Task<Dictionary<Guid, Guid>> UsersOfAsync(IReadOnlyCollection<TaskAssignment> assignments)
    {
        var ids = assignments.Select(a => a.EmployeeId).Distinct().ToList();
        return await _context.Employees.AsNoTracking()
            .Where(e => ids.Contains(e.Id) && e.UserId != null)
            .ToDictionaryAsync(e => e.Id, e => e.UserId!.Value);
    }

    public void Notify(Guid userId, string type, string title, string message, TaskAssignment assignment)
    {
        if (userId == Guid.Empty)
        {
            return;
        }
        _context.Notifications.Add(new Notification
        {
            RecipientUserId = userId,
            Type = type,
            Title = title,
            Message = message,
            RelatedEntityType = PostAssessments.AssignmentEntity,
            RelatedEntityId = assignment.Id,
        });
        var payload = new { assignmentId = assignment.Id, taskId = assignment.ManagerTaskId };
        _afterCommit.Enqueue($"push {type} to user {userId}",
            ct => _notificationSender.SendNotificationToUserAsync(userId, title, message, type, payload, ct));
    }

    public static string Day(DateTimeOffset instant) => PostAssessmentCalendar.DayOf(instant).ToString("dd/MM/yyyy");
}
