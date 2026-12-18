using DigiTalent.Domain.Common;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Table post_assessment_campaigns (schema v3.17): a "đợt đánh giá sau học" of one organization. The owner names it,
/// picks the courses (canonical codes), the departments taking part, four dates and the criteria; opening it gives every
/// department head a task (<see cref="PostAssessmentManagerTask"/>). Dates are stored as instants: the start at 00:00 and
/// every due date at 23:59:59 Vietnam time of the chosen day.
/// </summary>
public class PostAssessmentCampaign : BaseEntity
{
    public Guid OrganizationId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Objective { get; set; } = string.Empty;

    /// <summary><see cref="Statuses.PostAssessmentCampaign"/>.</summary>
    public string Status { get; set; } = Statuses.PostAssessmentCampaign.Draft;

    /// <summary>Only people who completed a course of the campaign on or after this day count; null = any time.</summary>
    public DateOnly? CompletedFrom { get; set; }

    /// <summary>The heads receive their task.</summary>
    public DateTimeOffset StartsAt { get; set; }
    /// <summary>Last moment a head may hand out the paper.</summary>
    public DateTimeOffset AssignDueAt { get; set; }
    /// <summary>Last moment an employee may submit.</summary>
    public DateTimeOffset SubmitDueAt { get; set; }
    /// <summary>Last moment the grading should be done.</summary>
    public DateTimeOffset ReviewDueAt { get; set; }

    /// <summary>Pass mark, percent of the total score (1–100).</summary>
    public short PassPercent { get; set; }

    public Guid CreatedByUserId { get; set; }
    /// <summary>When the owner pressed "Mở đợt" (SCHEDULED, OPEN and CLOSED always have it).</summary>
    public DateTimeOffset? OpenedAt { get; set; }
    public DateTimeOffset? ClosedAt { get; set; }
    public DateTimeOffset? CancelledAt { get; set; }
    public string? CancelReason { get; set; }

    public List<PostAssessmentCampaignCourse> Courses { get; set; } = new();
    public List<PostAssessmentCampaignDepartment> Departments { get; set; } = new();
    public List<PostAssessmentCriterion> Criteria { get; set; } = new();
    public List<PostAssessmentManagerTask> Tasks { get; set; } = new();
}

/// <summary>
/// Table post_assessment_campaign_courses (schema v3.17): a course of the campaign by canonical code — every revision of
/// the code counts. Domain and tier are copied from the catalog so the campaign reads without it.
/// </summary>
public class PostAssessmentCampaignCourse
{
    public Guid CampaignId { get; set; }
    /// <summary>Canonical code, e.g. "M3-I".</summary>
    public string CourseCode { get; set; } = string.Empty;
    /// <summary>Domain (competency_categories) of the course in this organization.</summary>
    public Guid CategoryId { get; set; }
    /// <summary>1 Cơ bản, 2 Trung cấp, 3 Nâng cao.</summary>
    public short Tier { get; set; }
}

/// <summary>Table post_assessment_campaign_departments (schema v3.17): a department taking part.</summary>
public class PostAssessmentCampaignDepartment
{
    public Guid CampaignId { get; set; }
    public Guid DepartmentId { get; set; }
}

/// <summary>
/// Table post_assessment_criteria (schema v3.17): one competency of the framework the campaign measures, the level the
/// company expects (1–3) and the rubric text per level. Level and content are the company's call: no link to the tier
/// or domain of the courses.
/// </summary>
public class PostAssessmentCriterion : BaseEntity
{
    public Guid CampaignId { get; set; }
    public Guid CompetencyId { get; set; }
    /// <summary>1 Cơ bản, 2 Trung cấp, 3 Nâng cao.</summary>
    public short TargetLevel { get; set; }
    /// <summary>jsonb <c>{"levels":[{"level":1,"description":"…"}],"guidance":"…"}</c>.</summary>
    public string Rubric { get; set; } = "{}";
    public int SortOrder { get; set; }
}

/// <summary>
/// Table post_assessment_manager_tasks (schema v3.17): the work of one department in a campaign (kind DEPARTMENT, done by
/// the department's current head, or by the owner when <see cref="HandledByOwner"/>), or the owner's own task over the
/// heads (kind MANAGERS). The person in charge is not stored: it follows departments.manager_employee_id.
/// </summary>
public class PostAssessmentManagerTask : BaseEntity
{
    public Guid CampaignId { get; set; }
    public Guid OrganizationId { get; set; }
    /// <summary><see cref="PostAssessments.TaskKind"/>.</summary>
    public string Kind { get; set; } = PostAssessments.TaskKind.Department;
    public Guid? DepartmentId { get; set; }
    /// <summary>The owner does the department's work instead of a head.</summary>
    public bool HandledByOwner { get; set; }
    /// <summary><see cref="Statuses.PostAssessmentTask"/>.</summary>
    public string Status { get; set; } = Statuses.PostAssessmentTask.Waiting;
    /// <summary>When the task reached the person in charge (the campaign opened).</summary>
    public DateTimeOffset? OpenedAt { get; set; }
    public string? SkipReason { get; set; }
    /// <summary>The results reached the employees (v3.19): once per task (Q20).</summary>
    public DateTimeOffset? PublishedAt { get; set; }
    public Guid? PublishedByUserId { get; set; }
}
