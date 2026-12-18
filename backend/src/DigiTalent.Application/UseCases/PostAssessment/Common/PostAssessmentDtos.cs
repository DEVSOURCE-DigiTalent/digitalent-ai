namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Flags computed on read (nothing stored), spec §6.2.</summary>
public static class PostAssessmentFlags
{
    /// <summary>A department task nobody can take: no head, or the head's account cannot sign in.</summary>
    public const string NoManager = "NO_MANAGER";
    /// <summary>The task is still open after the campaign's assign due date.</summary>
    public const string AssignOverdue = "ASSIGN_OVERDUE";
}

/// <summary>Who works on a task: the department's current head, the owner, or nobody yet.</summary>
public static class PostAssessmentHandlerKind
{
    public const string Manager = "MANAGER";
    public const string Owner = "OWNER";
    public const string None = "NONE";
}

public sealed class PostAssessmentCourseDto
{
    public string Code { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public Guid CategoryId { get; init; }
    public int DomainNumber { get; init; }
    public string DomainName { get; init; } = string.Empty;
    public int Tier { get; init; }
    public bool Owned { get; init; }
}

public sealed class PostAssessmentCriterionDto
{
    public Guid Id { get; init; }
    public Guid CompetencyId { get; init; }
    public string CompetencyCode { get; init; } = string.Empty;
    public string CompetencyName { get; init; } = string.Empty;
    public Guid CategoryId { get; init; }
    public int DomainNumber { get; init; }
    public string DomainName { get; init; } = string.Empty;
    public int TargetLevel { get; init; }
    public PostAssessmentRubricDto Rubric { get; init; } = new();
}

public sealed class PostAssessmentHandlerDto
{
    public string Kind { get; init; } = PostAssessmentHandlerKind.None;
    public Guid? UserId { get; init; }
    public Guid? EmployeeId { get; init; }
    public string? Name { get; init; }
}

/// <summary>One department of a campaign as the owner sees it before and after opening.</summary>
public sealed class PostAssessmentDepartmentDto
{
    public Guid DepartmentId { get; init; }
    public string Name { get; init; } = string.Empty;
    public bool Archived { get; init; }
    public Guid? HeadEmployeeId { get; init; }
    public string? HeadName { get; init; }
    public bool HasActiveHead { get; init; }
    public int EligibleCount { get; init; }
    public int NotCompletedCount { get; init; }
    public int HeadsElsewhereCount { get; init; }
}

public sealed class PostAssessmentTaskSummaryDto
{
    public Guid Id { get; init; }
    public Guid CampaignId { get; init; }
    public string Kind { get; init; } = string.Empty;
    public Guid? DepartmentId { get; init; }
    /// <summary>Department name; "Các trưởng phòng" for the MANAGERS task.</summary>
    public string Title { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public bool HandledByOwner { get; init; }
    public PostAssessmentHandlerDto Handler { get; init; } = new();
    public int EligibleCount { get; init; }
    /// <summary>People who have a paper of this task, and how many of them handed it in.</summary>
    public int AssignedCount { get; init; }
    public int SubmittedCount { get; init; }
    /// <summary>Papers with a final grade (published or not).</summary>
    public int GradedCount { get; init; }
    public DateTimeOffset? OpenedAt { get; init; }
    public DateTimeOffset? PublishedAt { get; init; }
    public string? SkipReason { get; init; }
    public List<string> Flags { get; init; } = new();
}

public sealed class PostAssessmentTaskCountsDto
{
    public int Total { get; init; }
    public int Waiting { get; init; }
    public int Open { get; init; }
    public int Assigned { get; init; }
    public int Skipped { get; init; }
    public int Published { get; init; }
}

/// <summary>
/// OW-48 status chips: the campaigns the caller sees that match the search, per status, whatever status is picked.
/// <see cref="All"/> leaves ARCHIVED out, like the list without a status.
/// </summary>
public sealed class PostAssessmentStatusCountsDto
{
    public int All { get; init; }
    public int Draft { get; init; }
    public int Scheduled { get; init; }
    public int Open { get; init; }
    public int Closed { get; init; }
    public int Cancelled { get; init; }
    public int Archived { get; init; }
}

public sealed class PostAssessmentCampaignListItemDto
{
    public Guid Id { get; init; }
    public string Name { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public DateTimeOffset StartsAt { get; init; }
    public DateTimeOffset AssignDueAt { get; init; }
    public DateTimeOffset SubmitDueAt { get; init; }
    public DateTimeOffset ReviewDueAt { get; init; }
    public int CourseCount { get; init; }
    public int DepartmentCount { get; init; }
    public int CriteriaCount { get; init; }
    public List<string> DomainNames { get; init; } = new();
    public PostAssessmentTaskCountsDto Tasks { get; init; } = new();
    public int AttentionCount { get; init; }
    public DateTimeOffset? OpenedAt { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public DateTimeOffset UpdatedAt { get; init; }
}

/// <summary>An item of the owner's "Cần xử lý" strip.</summary>
public sealed class PostAssessmentAttentionDto
{
    public Guid CampaignId { get; init; }
    public string CampaignName { get; init; } = string.Empty;
    public Guid TaskId { get; init; }
    public Guid? DepartmentId { get; init; }
    public string DepartmentName { get; init; } = string.Empty;
    /// <summary><see cref="PostAssessmentFlags"/>.</summary>
    public string Reason { get; init; } = string.Empty;
    /// <summary>NO_MANAGER of a department that has a head whose account is locked: the owner cannot choose another one.</summary>
    public string? BlockedHeadName { get; init; }
    public DateTimeOffset AssignDueAt { get; init; }
}

public sealed class PostAssessmentCampaignDetailDto
{
    public Guid Id { get; init; }
    public string Name { get; init; } = string.Empty;
    public string Objective { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public DateOnly? CompletedFrom { get; init; }
    public DateOnly StartDate { get; init; }
    public DateOnly AssignDueDate { get; init; }
    public DateOnly SubmitDueDate { get; init; }
    public DateOnly ReviewDueDate { get; init; }
    public DateTimeOffset StartsAt { get; init; }
    public DateTimeOffset AssignDueAt { get; init; }
    public DateTimeOffset SubmitDueAt { get; init; }
    public DateTimeOffset ReviewDueAt { get; init; }
    public int PassPercent { get; init; }
    public DateTimeOffset? OpenedAt { get; init; }
    public DateTimeOffset? ClosedAt { get; init; }
    public DateTimeOffset? CancelledAt { get; init; }
    public string? CancelReason { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
    public DateTimeOffset UpdatedAt { get; init; }
    public List<PostAssessmentCourseDto> Courses { get; init; } = new();
    public List<PostAssessmentDepartmentDto> Departments { get; init; } = new();
    public List<PostAssessmentCriterionDto> Criteria { get; init; } = new();
    public List<PostAssessmentTaskSummaryDto> Tasks { get; init; } = new();
    /// <summary>Heads who completed a course: the people of the owner's "Các trưởng phòng" task.</summary>
    public int ManagersEligibleCount { get; init; }
    public int ManagersNotCompletedCount { get; init; }
    /// <summary>The caller may change the campaign (owner).</summary>
    public bool CanManage { get; init; }
    /// <summary>Opened: courses, "completed from", criteria, pass mark and start day are locked; deadlines only move later.</summary>
    public bool FieldsLocked { get; init; }
    public bool CanEdit { get; init; }
    public bool CanOpen { get; init; }
    public bool CanCancel { get; init; }
    public bool CanArchive { get; init; }
}
