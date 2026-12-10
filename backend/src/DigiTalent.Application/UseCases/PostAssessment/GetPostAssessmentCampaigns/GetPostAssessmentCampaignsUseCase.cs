using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.Models;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetPostAssessmentCampaignsUseCaseInput
{
    public int PageIndex { get; set; } = 1;
    public int PageSize { get; set; } = 20;
    public string? Search { get; set; }
    /// <summary>One status; empty = every status but ARCHIVED.</summary>
    public string? Status { get; set; }
}

public sealed class GetPostAssessmentCampaignsUseCaseOutput
{
    public PagedList<PostAssessmentCampaignListItemDto> Campaigns { get; init; } = new();
    /// <summary>Owner only: departments of running campaigns nobody can take, tasks still open after the assign due date.</summary>
    public List<PostAssessmentAttentionDto> NeedsAttention { get; init; } = new();
}

/// <summary>OW-48: the campaigns (a head: only those with a task of theirs) and the owner's "Cần xử lý".</summary>
public class GetPostAssessmentCampaignsUseCase : IUseCase<GetPostAssessmentCampaignsUseCaseInput, GetPostAssessmentCampaignsUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCatalog _catalog;
    private readonly PostAssessmentTasks _tasks;
    private readonly TimeProvider _clock;

    public GetPostAssessmentCampaignsUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentCatalog catalog,
        PostAssessmentTasks tasks, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _catalog = catalog;
        _tasks = tasks;
        _clock = clock;
    }

    public async Task<GetPostAssessmentCampaignsUseCaseOutput> ExecuteAsync(GetPostAssessmentCampaignsUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var owner = _access.IsOwner;
        var visibleTasks = await _access.VisibleTasksAsync(organizationId);

        var query = _context.PostAssessmentCampaigns.AsNoTracking().Where(c => c.OrganizationId == organizationId);
        if (!owner)
        {
            var campaignIds = visibleTasks.Select(t => t.CampaignId);
            query = query.Where(c => campaignIds.Contains(c.Id) && c.Status != Statuses.PostAssessmentCampaign.Draft);
        }
        query = string.IsNullOrWhiteSpace(input.Status)
            ? query.Where(c => c.Status != Statuses.PostAssessmentCampaign.Archived)
            : query.Where(c => c.Status == input.Status);
        if (!string.IsNullOrWhiteSpace(input.Search))
        {
            var search = input.Search.Trim().ToLower();
            query = query.Where(c => c.Name.ToLower().Contains(search));
        }

        var pageSize = Math.Clamp(input.PageSize, 1, 100);
        var pageIndex = Math.Max(input.PageIndex, 1);
        var total = await query.CountAsync();
        var campaigns = await query
            .Include(c => c.Courses)
            .Include(c => c.Departments)
            .Include(c => c.Criteria)
            .Include(c => c.Tasks)
            .AsSplitQuery()
            .OrderByDescending(c => c.Status == Statuses.PostAssessmentCampaign.Open)
            .ThenByDescending(c => c.Status == Statuses.PostAssessmentCampaign.Scheduled)
            .ThenByDescending(c => c.UpdatedAt)
            .Skip((pageIndex - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync();

        var visibleIds = owner ? null : (await visibleTasks.Select(t => t.Id).ToListAsync()).ToHashSet();
        var domains = (await _catalog.DomainsAsync(organizationId)).ToDictionary(d => d.CategoryId);
        var now = _clock.GetUtcNow();

        var running = owner
            ? await _context.PostAssessmentCampaigns.AsNoTracking()
                .Include(c => c.Tasks)
                .Where(c => c.OrganizationId == organizationId && (c.Status == Statuses.PostAssessmentCampaign.Open
                                                                   || c.Status == Statuses.PostAssessmentCampaign.Scheduled))
                .ToListAsync()
            : new();
        var departmentIds = campaigns.Concat(running).SelectMany(c => c.Tasks)
            .Where(t => t.DepartmentId != null).Select(t => t.DepartmentId!.Value).Distinct().ToList();
        var heads = await _tasks.HeadUsersAsync(organizationId, departmentIds);

        var items = campaigns.Select(c =>
        {
            var tasks = c.Tasks.Where(t => t.Status != Statuses.PostAssessmentTask.Cancelled
                                           && (visibleIds == null || visibleIds.Contains(t.Id))).ToList();
            return new PostAssessmentCampaignListItemDto
            {
                Id = c.Id,
                Name = c.Name,
                Status = c.Status,
                StartsAt = c.StartsAt,
                AssignDueAt = c.AssignDueAt,
                SubmitDueAt = c.SubmitDueAt,
                ReviewDueAt = c.ReviewDueAt,
                CourseCount = c.Courses.Count,
                DepartmentCount = c.Departments.Count,
                CriteriaCount = c.Criteria.Count,
                DomainNames = c.Courses.Select(course => domains.GetValueOrDefault(course.CategoryId))
                    .OfType<PostAssessmentDomainRef>()
                    .DistinctBy(d => d.CategoryId)
                    .OrderBy(d => d.Number)
                    .Select(d => d.Name)
                    .ToList(),
                Tasks = new PostAssessmentTaskCountsDto
                {
                    Total = tasks.Count,
                    Waiting = tasks.Count(t => t.Status == Statuses.PostAssessmentTask.Waiting),
                    Open = tasks.Count(t => t.Status == Statuses.PostAssessmentTask.Open),
                    Assigned = tasks.Count(t => t.Status == Statuses.PostAssessmentTask.Assigned),
                    Skipped = tasks.Count(t => t.Status == Statuses.PostAssessmentTask.Skipped),
                    Published = tasks.Count(t => t.Status == Statuses.PostAssessmentTask.Published),
                },
                AttentionCount = owner
                    ? tasks.Count(t => PostAssessmentCampaignReader.Flags(c, t, HeadOf(heads, t), now).Count > 0)
                    : 0,
                OpenedAt = c.OpenedAt,
                CreatedAt = c.CreatedAt,
                UpdatedAt = c.UpdatedAt,
            };
        }).ToList();

        var attention = running
            .SelectMany(c => c.Tasks.Select(t => (Campaign: c, Task: t)))
            .SelectMany(x => PostAssessmentCampaignReader.Flags(x.Campaign, x.Task, HeadOf(heads, x.Task), now)
                .Select(flag => new PostAssessmentAttentionDto
                {
                    CampaignId = x.Campaign.Id,
                    CampaignName = x.Campaign.Name,
                    TaskId = x.Task.Id,
                    DepartmentId = x.Task.DepartmentId,
                    DepartmentName = x.Task.Kind == PostAssessments.TaskKind.Managers
                        ? PostAssessmentCampaignReader.ManagersTaskTitle
                        : HeadOf(heads, x.Task)?.DepartmentName ?? string.Empty,
                    Reason = flag,
                    AssignDueAt = x.Campaign.AssignDueAt,
                }))
            .OrderBy(a => a.Reason == PostAssessmentFlags.NoManager ? 0 : 1)
            .ThenBy(a => a.AssignDueAt)
            .ToList();

        return new GetPostAssessmentCampaignsUseCaseOutput
        {
            Campaigns = new PagedList<PostAssessmentCampaignListItemDto>
            {
                Items = items,
                PageIndex = pageIndex,
                PageSize = pageSize,
                TotalItems = total,
            },
            NeedsAttention = attention,
        };
    }

    private static HeadUser? HeadOf(IReadOnlyDictionary<Guid, HeadUser> heads, Domain.Entities.PostAssessmentManagerTask task) =>
        task.DepartmentId is { } id ? heads.GetValueOrDefault(id) : null;
}
