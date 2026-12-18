using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetPostAssessmentTaskUseCaseInput
{
    public Guid TaskId { get; set; }
}

public sealed class PostAssessmentCompletionDto
{
    public string Code { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public DateTimeOffset CompletedAt { get; init; }
}

public sealed class PostAssessmentPersonDto
{
    public Guid EmployeeId { get; init; }
    public string FullName { get; init; } = string.Empty;
    public string EmployeeCode { get; init; } = string.Empty;
    public string DepartmentName { get; init; } = string.Empty;
    public string? PositionName { get; init; }
    public List<PostAssessmentCompletionDto> Completed { get; init; } = new();
    /// <summary>Already has a paper in this campaign: not to be picked again.</summary>
    public bool HasPaper { get; init; }
}

public sealed class PostAssessmentTaskCampaignDto
{
    public Guid Id { get; init; }
    public string Name { get; init; } = string.Empty;
    public string Objective { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public DateOnly? CompletedFrom { get; init; }
    public DateTimeOffset StartsAt { get; init; }
    public DateTimeOffset AssignDueAt { get; init; }
    public DateTimeOffset SubmitDueAt { get; init; }
    public DateTimeOffset ReviewDueAt { get; init; }
    public int PassPercent { get; init; }
    public List<PostAssessmentCourseDto> Courses { get; init; } = new();
    public List<PostAssessmentCriterionDto> Criteria { get; init; } = new();
}

public sealed class GetPostAssessmentTaskUseCaseOutput
{
    public PostAssessmentTaskSummaryDto Task { get; init; } = new();
    public PostAssessmentTaskCampaignDto Campaign { get; init; } = new();
    /// <summary>Who the task may assess now (suggested; the head unticks whom they leave out at assignment).</summary>
    public List<PostAssessmentPersonDto> Eligible { get; init; } = new();
    /// <summary>Members without a completed course of the campaign (in time).</summary>
    public int NotCompletedCount { get; init; }
    /// <summary>Members who head a department: the owner assesses them in "Các trưởng phòng".</summary>
    public int HeadsElsewhereCount { get; init; }
    /// <summary>Null = the paper has not been started.</summary>
    public PaperSummaryDto? Paper { get; init; }
    public List<AssignmentDto> Assignments { get; init; } = new();
    /// <summary>The caller is the one who works on this task.</summary>
    public bool CanManage { get; init; }
    /// <summary>The paper can be written and handed out now (the paper itself may still be incomplete).</summary>
    public bool CanAssign { get; init; }
    /// <summary>"Công bố kết quả" may be pressed: the caller runs the task, papers were handed out, nothing blocks (R20).</summary>
    public bool CanPublish { get; init; }
    /// <summary>What still stops the publication; null when nothing was handed out or it is published.</summary>
    public PublishBlockersDto? PublishBlockers { get; init; }
    /// <summary>"Không giao": the task is open and has no paper out.</summary>
    public bool CanSkip { get; init; }
    /// <summary>The company has R&amp;D in charge with an active account, so "Nhờ R&amp;D" can be sent (else RND_NOT_AVAILABLE).</summary>
    public bool ResearchAvailable { get; init; }
}

/// <summary>MG-17 / OW-52: a task with the people it covers, its paper and who does it (heads → only their own department's tasks; else 404).</summary>
public class GetPostAssessmentTaskUseCase : IUseCase<GetPostAssessmentTaskUseCaseInput, GetPostAssessmentTaskUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCatalog _catalog;
    private readonly PostAssessmentEligibility _eligibility;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentCampaignReader _reader;
    private readonly PostAssessmentAssignments _assignments;
    private readonly PaperReader _papers;
    private readonly PostAssessmentSupport _support;
    private readonly TimeProvider _clock;

    public GetPostAssessmentTaskUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentCatalog catalog,
        PostAssessmentEligibility eligibility, PostAssessmentTasks tasks, PostAssessmentCampaignReader reader,
        PostAssessmentAssignments assignments, PaperReader papers, PostAssessmentSupport support, TimeProvider clock)
    {
        _support = support;
        _context = context;
        _access = access;
        _catalog = catalog;
        _eligibility = eligibility;
        _tasks = tasks;
        _reader = reader;
        _assignments = assignments;
        _papers = papers;
        _clock = clock;
    }

    public async Task<GetPostAssessmentTaskUseCaseOutput> ExecuteAsync(GetPostAssessmentTaskUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var task = await (await _access.VisibleTasksAsync(organizationId)).FirstOrDefaultAsync(t => t.Id == input.TaskId)
                   ?? throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
        var campaign = await _context.PostAssessmentCampaigns.AsNoTracking()
                           .Include(c => c.Courses)
                           .Include(c => c.Departments)
                           .Include(c => c.Criteria)
                           .AsSplitQuery()
                           .FirstOrDefaultAsync(c => c.Id == task.CampaignId)
                       ?? throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
        if (campaign.Status == Statuses.PostAssessmentCampaign.Draft)
        {
            throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
        }

        var detail = await _reader.DetailCriteriaAndCoursesAsync(organizationId, campaign);
        var departmentIds = task.DepartmentId is { } departmentId
            ? new[] { departmentId }
            : campaign.Departments.Select(d => d.DepartmentId).ToArray();
        var pools = await _eligibility.ComputeAsync(organizationId, campaign.Courses.Select(c => c.CourseCode).ToList(),
            campaign.CompletedFrom, departmentIds);
        var heads = await _tasks.HeadUsersAsync(organizationId, task.DepartmentId is { } id ? new[] { id } : Array.Empty<Guid>());
        var pool = task.DepartmentId is { } poolId ? pools.Departments.GetValueOrDefault(poolId) : null;
        var people = task.Kind == PostAssessments.TaskKind.Managers ? pools.Managers : pool?.Eligible ?? new List<PostAssessmentPerson>();
        var canManage = _access.Handles(task, heads.GetValueOrDefault(task.DepartmentId ?? Guid.Empty)?.UserId);
        var now = _clock.GetUtcNow();
        var withPaper = (await _context.TaskAssignments.AsNoTracking()
            .Where(a => a.CampaignId == campaign.Id && a.Status != Statuses.TaskAssignment.Cancelled)
            .Select(a => a.EmployeeId)
            .ToListAsync()).ToHashSet();
        var titles = detail.Courses.ToDictionary(c => c.Code, c => c.Title, StringComparer.OrdinalIgnoreCase);
        var live = await _context.TaskAssignments.AsNoTracking()
            .Where(a => a.ManagerTaskId == task.Id && a.Status != Statuses.TaskAssignment.Cancelled)
            .ToListAsync();
        var running = canManage && campaign.Status == Statuses.PostAssessmentCampaign.Open;
        var blockers = live.Count > 0 && task.Status == Statuses.PostAssessmentTask.Assigned
            ? PublishReadiness.Of(live, await _assignments.GradesAsync(live.Select(a => a.Id).ToList()), now)
            : null;

        return new GetPostAssessmentTaskUseCaseOutput
        {
            Task = PostAssessmentCampaignReader.TaskSummary(campaign, task, heads, pools, now,
                await _assignments.CountsAsync(new[] { task.Id })),
            Campaign = new PostAssessmentTaskCampaignDto
            {
                Id = campaign.Id,
                Name = campaign.Name,
                Objective = campaign.Objective,
                Status = campaign.Status,
                CompletedFrom = campaign.CompletedFrom,
                StartsAt = campaign.StartsAt,
                AssignDueAt = campaign.AssignDueAt,
                SubmitDueAt = campaign.SubmitDueAt,
                ReviewDueAt = campaign.ReviewDueAt,
                PassPercent = campaign.PassPercent,
                Courses = detail.Courses,
                Criteria = detail.Criteria,
            },
            Eligible = people.Select(p => new PostAssessmentPersonDto
            {
                EmployeeId = p.EmployeeId,
                FullName = p.FullName,
                EmployeeCode = p.EmployeeCode,
                DepartmentName = p.DepartmentName,
                PositionName = p.PositionName,
                Completed = p.Completed.Select(c => new PostAssessmentCompletionDto
                {
                    Code = c.Code,
                    Title = titles.GetValueOrDefault(c.Code) ?? c.Code,
                    CompletedAt = c.CompletedAt,
                }).ToList(),
                HasPaper = withPaper.Contains(p.EmployeeId),
            }).ToList(),
            Paper = await _papers.SummaryAsync(task.Id),
            Assignments = await _assignments.ListAsync(task.Id, _access.CallerEmployeeId),
            NotCompletedCount = task.Kind == PostAssessments.TaskKind.Managers ? pools.ManagersNotCompletedCount : pool?.NotCompletedCount ?? 0,
            HeadsElsewhereCount = pool?.HeadsElsewhereCount ?? 0,
            CanManage = canManage,
            CanAssign = canManage && campaign.Status == Statuses.PostAssessmentCampaign.Open && now <= campaign.AssignDueAt
                        && task.Status is Statuses.PostAssessmentTask.Open or Statuses.PostAssessmentTask.Assigned,
            CanPublish = running && blockers is { Any: false },
            PublishBlockers = blockers,
            CanSkip = running && task.Status == Statuses.PostAssessmentTask.Open && live.Count == 0,
            ResearchAvailable = canManage && (await _support.ResearchUsersAsync(organizationId)).Count > 0,
        };
    }
}
