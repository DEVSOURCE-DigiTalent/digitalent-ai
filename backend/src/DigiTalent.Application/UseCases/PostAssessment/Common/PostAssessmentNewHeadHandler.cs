using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Events;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// A department got a head (spec §16, Q10: the task follows the current head): the head is told about the department's
/// tasks of running campaigns still to do — the usual answer to "Chưa có trưởng phòng" on OW-51. A task the owner took
/// over stays with the owner; a campaign not started yet tells the head on its start day, as for everyone.
/// </summary>
public class PostAssessmentNewHeadHandler : IDomainEventHandler<DepartmentManagerAssigned>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentTasks _tasks;

    public PostAssessmentNewHeadHandler(IApplicationDbContext context, PostAssessmentTasks tasks)
    {
        _context = context;
        _tasks = tasks;
    }

    public async Task HandleAsync(IReadOnlyList<DepartmentManagerAssigned> events, CancellationToken cancellationToken)
    {
        var departmentIds = events.Select(e => e.DepartmentId).Distinct().ToList();
        var tasks = await _context.PostAssessmentManagerTasks.AsNoTracking()
            .Where(t => t.Kind == PostAssessments.TaskKind.Department && t.DepartmentId != null
                        && departmentIds.Contains(t.DepartmentId.Value) && !t.HandledByOwner
                        && (t.Status == Statuses.PostAssessmentTask.Open || t.Status == Statuses.PostAssessmentTask.Assigned))
            .ToListAsync(cancellationToken);
        if (tasks.Count == 0)
        {
            return;
        }

        var campaignIds = tasks.Select(t => t.CampaignId).Distinct().ToList();
        var campaigns = await _context.PostAssessmentCampaigns.AsNoTracking()
            .Where(c => campaignIds.Contains(c.Id) && c.Status == Statuses.PostAssessmentCampaign.Open)
            .ToDictionaryAsync(c => c.Id, cancellationToken);
        foreach (var group in tasks.GroupBy(t => t.CampaignId))
        {
            if (campaigns.TryGetValue(group.Key, out var campaign))
            {
                await _tasks.NotifyOpenedAsync(campaign, group.ToList());
            }
        }
    }
}
