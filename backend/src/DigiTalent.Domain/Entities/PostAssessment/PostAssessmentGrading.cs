using DigiTalent.Domain.Common;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Domain.Entities;

/// <summary>Table task_rubric_scores (schema v3.19): the points a grader gave one score line of a paper.</summary>
public class TaskRubricScore
{
    public Guid EvaluationId { get; set; }
    public Guid RubricItemId { get; set; }
    public decimal Points { get; set; }
    /// <summary>What the AI suggested when the grader saved, kept to compare.</summary>
    public decimal? AiPoints { get; set; }
    public string? Comment { get; set; }
}

/// <summary>
/// Table task_evaluation_domains (schema v3.19): the level the grader settles for a domain the campaign's criteria belong
/// to — "sau đánh giá" in the report (spec §9). It may be below the level reached by the courses: it is a measure, the
/// level now never goes down.
/// </summary>
public class TaskEvaluationDomain
{
    public Guid EvaluationId { get; set; }
    public Guid CategoryId { get; set; }
    public short AchievedLevel { get; set; }
}

/// <summary>
/// Table post_assessment_support_requests (schema v3.19): the person who runs a task asks the company's R&amp;D or a
/// DigiTalent mentor to write the paper and / or grade it. A mentor request goes through a Platform Admin first.
/// </summary>
public class PostAssessmentSupportRequest : BaseEntity
{
    public Guid OrganizationId { get; set; }
    public Guid CampaignId { get; set; }
    public Guid ManagerTaskId { get; set; }
    /// <summary><see cref="PostAssessments.SupportTarget"/>.</summary>
    public string Target { get; set; } = PostAssessments.SupportTarget.Research;
    public bool WantsCompose { get; set; }
    public bool WantsGrading { get; set; }
    public string Message { get; set; } = string.Empty;
    /// <summary><see cref="Statuses.SupportRequest"/>.</summary>
    public string Status { get; set; } = Statuses.SupportRequest.Open;
    public Guid RequestedByUserId { get; set; }
    /// <summary>The R&amp;D account that took it, or the mentor it was given to.</summary>
    public Guid? HandlerUserId { get; set; }
    public Guid? AssignedByUserId { get; set; }
    public DateTimeOffset? AssignedAt { get; set; }
    public DateTimeOffset? AcceptedAt { get; set; }
    public DateTimeOffset? ResolvedAt { get; set; }
    /// <summary>What the handler said when they finished, sent it back or declined it; the requester's reason to cancel.</summary>
    public string? ResolutionNote { get; set; }
}
