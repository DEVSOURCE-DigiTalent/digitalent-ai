using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// Run by the background job: two days before a due date (Q15) the employee who has not submitted, and whoever has not
/// handed out a paper, are told once. Someone who got the paper (or the task) inside those two days just heard the date.
/// </summary>
public class PostAssessmentReminders
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAssignments _assignments;
    private readonly PostAssessmentEligibility _eligibility;
    private readonly PostAssessmentTasks _tasks;
    private readonly TimeProvider _clock;

    public PostAssessmentReminders(IApplicationDbContext context, PostAssessmentAssignments assignments,
        PostAssessmentEligibility eligibility, PostAssessmentTasks tasks, TimeProvider clock)
    {
        _context = context;
        _assignments = assignments;
        _eligibility = eligibility;
        _tasks = tasks;
        _clock = clock;
    }

    /// <returns>How many people were told.</returns>
    public async Task<int> SendAsync(CancellationToken cancellationToken = default) =>
        await _context.InSerializableTransactionAsync(async () =>
        {
            var now = _clock.GetUtcNow();
            var sent = await RemindEmployeesAsync(now, cancellationToken) + await RemindHandlersAsync(now, cancellationToken);
            if (sent > 0)
            {
                await _context.SaveChangesAsync(cancellationToken);
            }
            return sent;
        }, cancellationToken);

    private async Task<int> RemindEmployeesAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var until = now.AddDays(PostAssessments.ReminderDays);
        var due = (await (
                    from assignment in _context.TaskAssignments.AsNoTracking()
                    join campaign in _context.PostAssessmentCampaigns.AsNoTracking() on assignment.CampaignId equals (Guid?)campaign.Id
                    where campaign.Status == Statuses.PostAssessmentCampaign.Open
                          && (assignment.Status == Statuses.TaskAssignment.Assigned || assignment.Status == Statuses.TaskAssignment.InProgress)
                          && (assignment.ReopenedUntil ?? assignment.DueAt) > now && (assignment.ReopenedUntil ?? assignment.DueAt) <= until
                    select assignment)
                .ToListAsync(cancellationToken))
            .Where(a => a.AssignedAt < WindowStart(PostAssessmentAssignments.DueOf(a)))
            .ToList();
        var told = await ToldAsync(due.Select(a => a.Id).ToList(), cancellationToken);
        var users = await _assignments.UsersOfAsync(due);
        var sent = 0;
        foreach (var assignment in due)
        {
            var dueAt = PostAssessmentAssignments.DueOf(assignment);
            if (users.TryGetValue(assignment.EmployeeId, out var userId) && !WasTold(told, userId, assignment.Id, dueAt))
            {
                _assignments.Notify(userId, PostAssessments.NotificationType.DueSoon, "Bài đánh giá sắp hết hạn",
                    $"“{assignment.TitleSnapshot}” cần nộp trước hết ngày {PostAssessmentAssignments.Day(dueAt)}.", assignment);
                sent++;
            }
        }
        return sent;
    }

    private async Task<int> RemindHandlersAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var until = now.AddDays(PostAssessments.ReminderDays);
        var campaigns = await _context.PostAssessmentCampaigns.AsNoTracking()
            .Include(c => c.Courses)
            .Include(c => c.Departments)
            .Include(c => c.Tasks)
            .AsSplitQuery()
            .Where(c => c.Status == Statuses.PostAssessmentCampaign.Open && c.AssignDueAt > now && c.AssignDueAt <= until
                        && c.Tasks.Any(t => t.Status == Statuses.PostAssessmentTask.Open))
            .ToListAsync(cancellationToken);
        var sent = 0;
        foreach (var campaign in campaigns)
        {
            var open = campaign.Tasks
                .Where(t => t.Status == Statuses.PostAssessmentTask.Open && t.OpenedAt < WindowStart(campaign.AssignDueAt))
                .ToList();
            var told = await ToldAsync(open.Select(t => t.Id).ToList(), cancellationToken);
            var pools = await _eligibility.ComputeAsync(campaign.OrganizationId, campaign.Courses.Select(c => c.CourseCode).ToList(),
                campaign.CompletedFrom, campaign.Departments.Select(d => d.DepartmentId).ToList());
            foreach (var task in open)
            {
                var people = task.DepartmentId is { } id ? pools.Departments.GetValueOrDefault(id)?.Eligible.Count ?? 0 : pools.Managers.Count;
                var handlers = people == 0 ? new List<Guid>() : await _assignments.HandlerUserIdsAsync(task);
                foreach (var userId in handlers.Where(u => !WasTold(told, u, task.Id, campaign.AssignDueAt)))
                {
                    _tasks.NotifyDueSoon(campaign, task, userId, people);
                    sent++;
                }
            }
        }
        return sent;
    }

    /// <summary>A reminder already sent for this due date; after the date moved by more than the window, a new one is due.</summary>
    private static bool WasTold(IEnumerable<(Guid UserId, Guid EntityId, DateTimeOffset At)> told, Guid userId, Guid entityId, DateTimeOffset dueAt) =>
        told.Any(t => t.UserId == userId && t.EntityId == entityId && t.At >= WindowStart(dueAt));

    private static DateTimeOffset WindowStart(DateTimeOffset dueAt) => dueAt.AddDays(-PostAssessments.ReminderDays);

    private async Task<List<(Guid UserId, Guid EntityId, DateTimeOffset At)>> ToldAsync(List<Guid> entityIds, CancellationToken cancellationToken)
    {
        var rows = await _context.Notifications.AsNoTracking()
            .Where(n => n.Type == PostAssessments.NotificationType.DueSoon && n.RelatedEntityId != null && entityIds.Contains(n.RelatedEntityId.Value))
            .Select(n => new { n.RecipientUserId, EntityId = n.RelatedEntityId!.Value, n.CreatedAt })
            .ToListAsync(cancellationToken);
        return rows.Select(r => (r.RecipientUserId, r.EntityId, r.CreatedAt)).ToList();
    }
}
