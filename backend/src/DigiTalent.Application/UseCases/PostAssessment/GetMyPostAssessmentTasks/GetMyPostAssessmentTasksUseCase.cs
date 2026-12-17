using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetMyPostAssessmentTasksUseCaseInput
{
}

public sealed class PostAssessmentMyTaskDto
{
    public PostAssessmentTaskSummaryDto Task { get; init; } = new();
    public string CampaignName { get; init; } = string.Empty;
    public string CampaignStatus { get; init; } = string.Empty;
    public DateTimeOffset StartsAt { get; init; }
    public DateTimeOffset AssignDueAt { get; init; }
    public DateTimeOffset SubmitDueAt { get; init; }
    public DateTimeOffset ReviewDueAt { get; init; }
    public List<string> DomainNames { get; init; } = new();
}

/// <summary>
/// MG-15: the tasks the caller works on now — a head: the tasks of the departments they head (not handed to the owner);
/// the owner: the "Các trưởng phòng" tasks, the ones they took over, and a department they head themselves.
/// </summary>
public class GetMyPostAssessmentTasksUseCase : IUseCase<GetMyPostAssessmentTasksUseCaseInput, List<PostAssessmentMyTaskDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCatalog _catalog;
    private readonly PostAssessmentEligibility _eligibility;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentAssignments _assignments;
    private readonly TimeProvider _clock;

    public GetMyPostAssessmentTasksUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentCatalog catalog,
        PostAssessmentEligibility eligibility, PostAssessmentTasks tasks, PostAssessmentAssignments assignments, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _catalog = catalog;
        _eligibility = eligibility;
        _tasks = tasks;
        _assignments = assignments;
        _clock = clock;
    }

    public async Task<List<PostAssessmentMyTaskDto>> ExecuteAsync(GetMyPostAssessmentTasksUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var headed = await _access.HeadedDepartmentIdsAsync(organizationId);
        var owner = _access.IsOwner;

        var tasks = await _context.PostAssessmentManagerTasks.AsNoTracking()
            .Where(t => t.OrganizationId == organizationId
                        && t.Status != Statuses.PostAssessmentTask.Waiting && t.Status != Statuses.PostAssessmentTask.Cancelled
                        && ((t.Kind == PostAssessments.TaskKind.Department && t.DepartmentId != null
                             && headed.Contains(t.DepartmentId.Value) && !t.HandledByOwner)
                            || (owner && (t.Kind == PostAssessments.TaskKind.Managers || t.HandledByOwner))))
            .ToListAsync();
        if (tasks.Count == 0)
        {
            return new List<PostAssessmentMyTaskDto>();
        }

        var campaignIds = tasks.Select(t => t.CampaignId).Distinct().ToList();
        var campaigns = await _context.PostAssessmentCampaigns.AsNoTracking()
            .Include(c => c.Courses)
            .Include(c => c.Departments)
            .AsSplitQuery()
            .Where(c => campaignIds.Contains(c.Id) && c.Status != Statuses.PostAssessmentCampaign.Archived)
            .ToDictionaryAsync(c => c.Id);
        var domains = (await _catalog.DomainsAsync(organizationId)).ToDictionary(d => d.CategoryId);
        var heads = await _tasks.HeadUsersAsync(organizationId,
            tasks.Where(t => t.DepartmentId != null).Select(t => t.DepartmentId!.Value).ToList());
        var counts = await _assignments.CountsAsync(tasks.Select(t => t.Id).ToList());
        var now = _clock.GetUtcNow();

        var result = new List<PostAssessmentMyTaskDto>();
        foreach (var task in tasks)
        {
            if (!campaigns.TryGetValue(task.CampaignId, out var campaign))
            {
                continue;
            }
            var pools = await _eligibility.ComputeAsync(organizationId, campaign.Courses.Select(c => c.CourseCode).ToList(),
                campaign.CompletedFrom,
                task.DepartmentId is { } departmentId ? new[] { departmentId } : campaign.Departments.Select(d => d.DepartmentId).ToArray());
            result.Add(new PostAssessmentMyTaskDto
            {
                Task = PostAssessmentCampaignReader.TaskSummary(campaign, task, heads, pools, now, counts),
                CampaignName = campaign.Name,
                CampaignStatus = campaign.Status,
                StartsAt = campaign.StartsAt,
                AssignDueAt = campaign.AssignDueAt,
                SubmitDueAt = campaign.SubmitDueAt,
                ReviewDueAt = campaign.ReviewDueAt,
                DomainNames = campaign.Courses.Select(c => domains.GetValueOrDefault(c.CategoryId))
                    .OfType<PostAssessmentDomainRef>()
                    .DistinctBy(d => d.CategoryId)
                    .OrderBy(d => d.Number)
                    .Select(d => d.Name)
                    .ToList(),
            });
        }

        return result
            .OrderBy(r => r.Task.Status == Statuses.PostAssessmentTask.Open ? 0 : r.Task.Status == Statuses.PostAssessmentTask.Assigned ? 1 : 2)
            .ThenBy(r => r.AssignDueAt)
            .ToList();
    }
}
