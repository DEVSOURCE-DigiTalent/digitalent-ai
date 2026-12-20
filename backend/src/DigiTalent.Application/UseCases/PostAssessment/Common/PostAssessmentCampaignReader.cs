using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Builds the campaign page (OW-51): definition, departments with who may be assessed, tasks with their flags.</summary>
public class PostAssessmentCampaignReader
{
    public const string ManagersTaskTitle = "Các trưởng phòng";

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCatalog _catalog;
    private readonly PostAssessmentEligibility _eligibility;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentAssignments _assignments;
    private readonly TimeProvider _clock;

    public PostAssessmentCampaignReader(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentCatalog catalog,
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

    public async Task<PostAssessmentCampaignDetailDto> DetailAsync(Guid organizationId, Guid campaignId)
    {
        var campaign = await _context.PostAssessmentCampaigns.AsNoTracking()
                           .Include(c => c.Departments)
                           .Include(c => c.Tasks)
                           .AsSplitQuery()
                           .FirstOrDefaultAsync(c => c.Id == campaignId && c.OrganizationId == organizationId)
                       ?? throw new NotFoundException(PostAssessmentAccess.CampaignNotFoundMessage);

        var visibleTaskIds = await (await _access.VisibleTasksAsync(organizationId))
            .Where(t => t.CampaignId == campaignId)
            .Select(t => t.Id)
            .ToListAsync();
        var owner = _access.IsOwner;
        if (!owner && (visibleTaskIds.Count == 0 || campaign.Status == Statuses.PostAssessmentCampaign.Draft))
        {
            throw new NotFoundException(PostAssessmentAccess.CampaignNotFoundMessage);
        }

        var departmentIds = campaign.Departments.Select(d => d.DepartmentId)
            .Concat(campaign.Tasks.Where(t => t.DepartmentId != null).Select(t => t.DepartmentId!.Value))
            .Distinct()
            .ToList();
        var pools = await _eligibility.ComputeAsync(organizationId, departmentIds);
        var heads = await _tasks.HeadUsersAsync(organizationId, departmentIds);
        var counts = await _assignments.CountsAsync(campaign.Tasks.Select(t => t.Id).ToList());
        var now = _clock.GetUtcNow();

        var tasks = campaign.Tasks
            .Where(t => owner || visibleTaskIds.Contains(t.Id))
            .Where(t => t.Status != Statuses.PostAssessmentTask.Cancelled)
            .Select(t => TaskSummary(campaign, t, heads, pools, now, counts))
            .OrderBy(t => t.Kind == PostAssessments.TaskKind.Managers ? 1 : 0)
            .ThenBy(t => t.Title, StringComparer.CurrentCulture)
            .ToList();

        var editable = campaign.Status is Statuses.PostAssessmentCampaign.Draft or Statuses.PostAssessmentCampaign.Scheduled
            or Statuses.PostAssessmentCampaign.Open;
        return new PostAssessmentCampaignDetailDto
        {
            Id = campaign.Id,
            Name = campaign.Name,
            Objective = campaign.Objective,
            Status = campaign.Status,
            StartDate = PostAssessmentCalendar.DayOf(campaign.StartsAt),
            AssignDueDate = PostAssessmentCalendar.DayOf(campaign.AssignDueAt),
            SubmitDueDate = PostAssessmentCalendar.DayOf(campaign.SubmitDueAt),
            ReviewDueDate = PostAssessmentCalendar.DayOf(campaign.ReviewDueAt),
            StartsAt = campaign.StartsAt,
            AssignDueAt = campaign.AssignDueAt,
            SubmitDueAt = campaign.SubmitDueAt,
            ReviewDueAt = campaign.ReviewDueAt,
            OpenedAt = campaign.OpenedAt,
            ClosedAt = campaign.ClosedAt,
            CancelledAt = campaign.CancelledAt,
            CancelReason = campaign.CancelReason,
            CreatedAt = campaign.CreatedAt,
            UpdatedAt = campaign.UpdatedAt,
            Departments = owner
                ? campaign.Departments
                    .Select(d => pools.Departments.GetValueOrDefault(d.DepartmentId))
                    .OfType<PostAssessmentDepartmentPool>()
                    .Select(DepartmentDto)
                    .OrderBy(d => d.Name, StringComparer.CurrentCulture)
                    .ToList()
                : new List<PostAssessmentDepartmentDto>(),
            Tasks = tasks,
            ManagersEligibleCount = owner ? pools.Managers.Count : 0,
            ManagersNotCompletedCount = owner ? pools.ManagersNotCompletedCount : 0,
            CanManage = owner,
            FieldsLocked = campaign.Status != Statuses.PostAssessmentCampaign.Draft,
            CanEdit = owner && editable,
            CanOpen = owner && campaign.Status == Statuses.PostAssessmentCampaign.Draft,
            CanCancel = owner && campaign.Status is Statuses.PostAssessmentCampaign.Scheduled or Statuses.PostAssessmentCampaign.Open,
            CanArchive = owner && campaign.Status is Statuses.PostAssessmentCampaign.Draft or Statuses.PostAssessmentCampaign.Closed
                or Statuses.PostAssessmentCampaign.Cancelled,
        };
    }

    /// <summary>Who a task may assess now: the department's people, or the heads for "Các trưởng phòng".</summary>
    public async Task<List<PostAssessmentPerson>> PeopleOfAsync(Guid organizationId, PostAssessmentManagerTask task)
    {
        var departmentIds = task.DepartmentId is { } departmentId
            ? new List<Guid> { departmentId }
            : await _context.PostAssessmentCampaignDepartments.AsNoTracking()
                .Where(d => d.CampaignId == task.CampaignId)
                .Select(d => d.DepartmentId)
                .ToListAsync();
        var pools = await _eligibility.ComputeAsync(organizationId, departmentIds);
        return task.Kind == PostAssessments.TaskKind.Managers
            ? pools.Managers
            : pools.Departments.GetValueOrDefault(task.DepartmentId ?? Guid.Empty)?.Eligible ?? new List<PostAssessmentPerson>();
    }

    /// <summary>The courses the people of a task finished for their positions.</summary>
    public async Task<List<PostAssessmentCourseDto>> TaskCoursesAsync(Guid organizationId, PostAssessmentManagerTask task) =>
        await CoursesOfAsync(organizationId, await PeopleOfAsync(organizationId, task));

    /// <summary>
    /// The courses the given people finished for their positions (one list, each course once), as the pages show them:
    /// what a paper may build on and what the AI is told the person learned.
    /// </summary>
    public async Task<List<PostAssessmentCourseDto>> CoursesOfAsync(Guid organizationId, IEnumerable<PostAssessmentPerson> people)
    {
        var codes = people.SelectMany(p => p.Completed).Select(c => c.Code).ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (codes.Count == 0)
        {
            return new List<PostAssessmentCourseDto>();
        }
        var courses = (await _catalog.CoursesAsync(organizationId)).ToDictionary(c => c.Code, StringComparer.OrdinalIgnoreCase);
        var domains = (await _catalog.DomainsAsync(organizationId)).ToDictionary(d => d.CategoryId);
        return codes
            .Select(code => courses.GetValueOrDefault(code))
            .OfType<PostAssessmentCourseRef>()
            .Select(c => CourseDto(c.Code, c.CategoryId, c.Tier, courses, domains))
            .OrderBy(c => c.DomainNumber).ThenBy(c => c.Tier)
            .ToList();
    }

    public static PostAssessmentTaskSummaryDto TaskSummary(PostAssessmentCampaign campaign, PostAssessmentManagerTask task,
        IReadOnlyDictionary<Guid, HeadUser> heads, PostAssessmentPools? pools, DateTimeOffset now,
        IReadOnlyDictionary<Guid, AssignmentCounts>? counts = null)
    {
        var progress = counts?.GetValueOrDefault(task.Id);
        var head = task.DepartmentId is { } departmentId ? heads.GetValueOrDefault(departmentId) : null;
        var eligible = task.Kind == PostAssessments.TaskKind.Managers
            ? pools?.Managers.Count ?? 0
            : task.DepartmentId is { } id ? pools?.Departments.GetValueOrDefault(id)?.Eligible.Count ?? 0 : 0;
        return new PostAssessmentTaskSummaryDto
        {
            Id = task.Id,
            CampaignId = task.CampaignId,
            Kind = task.Kind,
            DepartmentId = task.DepartmentId,
            Title = task.Kind == PostAssessments.TaskKind.Managers ? ManagersTaskTitle : head?.DepartmentName ?? string.Empty,
            Status = task.Status,
            HandledByOwner = task.HandledByOwner,
            Handler = Handler(task, head),
            EligibleCount = eligible,
            AssignedCount = progress?.Assigned ?? 0,
            SubmittedCount = progress?.Submitted ?? 0,
            GradedCount = progress?.Graded ?? 0,
            OpenedAt = task.OpenedAt,
            PublishedAt = task.PublishedAt,
            SkipReason = task.SkipReason,
            Flags = Flags(campaign, task, head, now, pools == null ? null : eligible),
        };
    }

    public static PostAssessmentHandlerDto Handler(PostAssessmentManagerTask task, HeadUser? head)
    {
        if (task.Kind == PostAssessments.TaskKind.Managers || task.HandledByOwner)
        {
            return new PostAssessmentHandlerDto { Kind = PostAssessmentHandlerKind.Owner };
        }
        return head?.UserId is { } userId
            ? new PostAssessmentHandlerDto
            {
                Kind = PostAssessmentHandlerKind.Manager,
                UserId = userId,
                EmployeeId = head.EmployeeId,
                Name = head.Name,
            }
            : new PostAssessmentHandlerDto { Kind = PostAssessmentHandlerKind.None, EmployeeId = head?.EmployeeId, Name = head?.Name };
    }

    /// <param name="eligible">How many people the task may assess now; null = not counted.</param>
    private static List<string> Flags(PostAssessmentCampaign campaign, PostAssessmentManagerTask task, HeadUser? head,
        DateTimeOffset now, int? eligible)
    {
        var flags = new List<string>();
        var live = campaign.Status is Statuses.PostAssessmentCampaign.Scheduled or Statuses.PostAssessmentCampaign.Open
                   && task.Status is Statuses.PostAssessmentTask.Waiting or Statuses.PostAssessmentTask.Open
                       or Statuses.PostAssessmentTask.Assigned;
        // Nobody to assess once the assign due date is behind: nothing is left to hand out, so nothing to warn about.
        var nothingToAssign = eligible == 0 && now > campaign.AssignDueAt && task.Status != Statuses.PostAssessmentTask.Assigned;
        if (!live || nothingToAssign)
        {
            return flags;
        }
        if (task.Kind == PostAssessments.TaskKind.Department && !task.HandledByOwner && head?.UserId == null)
        {
            flags.Add(PostAssessmentFlags.NoManager);
        }
        if (task.Status == Statuses.PostAssessmentTask.Open && now > campaign.AssignDueAt)
        {
            flags.Add(PostAssessmentFlags.AssignOverdue);
        }
        return flags;
    }

    public static PostAssessmentCourseDto CourseDto(string code, Guid categoryId, int tier,
        IReadOnlyDictionary<string, PostAssessmentCourseRef> courses, IReadOnlyDictionary<Guid, PostAssessmentDomainRef> domains)
    {
        var course = courses.GetValueOrDefault(code);
        var domain = domains.GetValueOrDefault(categoryId);
        return new PostAssessmentCourseDto
        {
            Code = code,
            Title = course?.Title ?? code,
            CategoryId = categoryId,
            DomainNumber = domain?.Number ?? 0,
            DomainName = domain?.Name ?? string.Empty,
            Tier = tier,
            Owned = course?.Owned ?? false,
        };
    }

    public static PostAssessmentDepartmentDto DepartmentDto(PostAssessmentDepartmentPool pool) => new()
    {
        DepartmentId = pool.DepartmentId,
        Name = pool.Name,
        Archived = pool.Archived,
        HeadEmployeeId = pool.HeadEmployeeId,
        HeadName = pool.HeadName,
        HasActiveHead = pool.HeadUserId != null,
        EligibleCount = pool.Eligible.Count,
        NotCompletedCount = pool.NotCompletedCount,
        HeadsElsewhereCount = pool.HeadsElsewhereCount,
    };
}
