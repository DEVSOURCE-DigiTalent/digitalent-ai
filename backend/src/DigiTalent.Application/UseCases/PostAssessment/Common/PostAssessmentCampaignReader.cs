using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using CompetencyEntity = DigiTalent.Domain.Entities.Competency;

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
                           .Include(c => c.Courses)
                           .Include(c => c.Departments)
                           .Include(c => c.Criteria)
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

        var courses = (await _catalog.CoursesAsync(organizationId)).ToDictionary(c => c.Code, StringComparer.OrdinalIgnoreCase);
        var domains = (await _catalog.DomainsAsync(organizationId)).ToDictionary(d => d.CategoryId);
        var criterionIds = campaign.Criteria.Select(c => c.CompetencyId).ToList();
        var competencies = await _context.Competencies.AsNoTracking()
            .Where(c => criterionIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id);

        var departmentIds = campaign.Departments.Select(d => d.DepartmentId)
            .Concat(campaign.Tasks.Where(t => t.DepartmentId != null).Select(t => t.DepartmentId!.Value))
            .Distinct()
            .ToList();
        var pools = await _eligibility.ComputeAsync(organizationId,
            campaign.Courses.Select(c => c.CourseCode).ToList(), campaign.CompletedFrom, departmentIds);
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
            CompletedFrom = campaign.CompletedFrom,
            StartDate = PostAssessmentCalendar.DayOf(campaign.StartsAt),
            AssignDueDate = PostAssessmentCalendar.DayOf(campaign.AssignDueAt),
            SubmitDueDate = PostAssessmentCalendar.DayOf(campaign.SubmitDueAt),
            ReviewDueDate = PostAssessmentCalendar.DayOf(campaign.ReviewDueAt),
            StartsAt = campaign.StartsAt,
            AssignDueAt = campaign.AssignDueAt,
            SubmitDueAt = campaign.SubmitDueAt,
            ReviewDueAt = campaign.ReviewDueAt,
            PassPercent = campaign.PassPercent,
            OpenedAt = campaign.OpenedAt,
            ClosedAt = campaign.ClosedAt,
            CancelledAt = campaign.CancelledAt,
            CancelReason = campaign.CancelReason,
            CreatedAt = campaign.CreatedAt,
            UpdatedAt = campaign.UpdatedAt,
            Courses = campaign.Courses
                .Select(c => CourseDto(c.CourseCode, c.CategoryId, c.Tier, courses, domains))
                .OrderBy(c => c.DomainNumber).ThenBy(c => c.Tier)
                .ToList(),
            Departments = owner
                ? campaign.Departments
                    .Select(d => pools.Departments.GetValueOrDefault(d.DepartmentId))
                    .OfType<PostAssessmentDepartmentPool>()
                    .Select(DepartmentDto)
                    .OrderBy(d => d.Name, StringComparer.CurrentCulture)
                    .ToList()
                : new List<PostAssessmentDepartmentDto>(),
            Criteria = campaign.Criteria
                .OrderBy(c => c.SortOrder)
                .Select(c => CriterionDto(c, competencies.GetValueOrDefault(c.CompetencyId), domains))
                .ToList(),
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

    /// <summary>The campaign's courses and criteria as the pages show them.</summary>
    public async Task<(List<PostAssessmentCourseDto> Courses, List<PostAssessmentCriterionDto> Criteria)> DetailCriteriaAndCoursesAsync(
        Guid organizationId, PostAssessmentCampaign campaign)
    {
        var courses = (await _catalog.CoursesAsync(organizationId)).ToDictionary(c => c.Code, StringComparer.OrdinalIgnoreCase);
        var domains = (await _catalog.DomainsAsync(organizationId)).ToDictionary(d => d.CategoryId);
        var criterionIds = campaign.Criteria.Select(c => c.CompetencyId).ToList();
        var competencies = await _context.Competencies.AsNoTracking()
            .Where(c => criterionIds.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id);
        return (
            campaign.Courses
                .Select(c => CourseDto(c.CourseCode, c.CategoryId, c.Tier, courses, domains))
                .OrderBy(c => c.DomainNumber).ThenBy(c => c.Tier)
                .ToList(),
            campaign.Criteria
                .OrderBy(c => c.SortOrder)
                .Select(c => CriterionDto(c, competencies.GetValueOrDefault(c.CompetencyId), domains))
                .ToList());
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

    private static PostAssessmentCriterionDto CriterionDto(PostAssessmentCriterion criterion, CompetencyEntity? competency,
        IReadOnlyDictionary<Guid, PostAssessmentDomainRef> domains)
    {
        var domain = competency != null ? domains.GetValueOrDefault(competency.CategoryId) : null;
        return new PostAssessmentCriterionDto
        {
            Id = criterion.Id,
            CompetencyId = criterion.CompetencyId,
            CompetencyCode = competency?.Code ?? string.Empty,
            CompetencyName = competency?.Name ?? string.Empty,
            CategoryId = competency?.CategoryId ?? Guid.Empty,
            DomainNumber = domain?.Number ?? 0,
            DomainName = domain?.Name ?? string.Empty,
            TargetLevel = criterion.TargetLevel,
            Rubric = PostAssessmentRubric.Parse(criterion.Rubric),
        };
    }
}
