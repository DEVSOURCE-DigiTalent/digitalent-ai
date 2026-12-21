namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>The person whose paper is graded. A mentor sees the name and the department only.</summary>
public sealed class GradingPersonDto
{
    public Guid AssignmentId { get; init; }
    public Guid EmployeeId { get; init; }
    public string FullName { get; init; } = string.Empty;
    public string EmployeeCode { get; init; } = string.Empty;
    public string DepartmentName { get; init; } = string.Empty;
    public string? PositionName { get; init; }
    public string Status { get; init; } = string.Empty;
    public DateTimeOffset DueAt { get; init; }
    public DateTimeOffset? SubmittedAt { get; init; }
}

public sealed class GradingEvaluationDto
{
    public Guid Id { get; init; }
    /// <summary>DRAFT | AWAITING_APPROVAL | FINAL.</summary>
    public string Status { get; init; } = string.Empty;
    /// <summary>Sent back with the next save: a grade saved elsewhere since → EVALUATION_CHANGED.</summary>
    public long Revision { get; init; }
    /// <summary>PASSED | FAILED; null while nothing is chosen.</summary>
    public string? Verdict { get; init; }
    public string? Feedback { get; init; }
    public string? ReturnNote { get; init; }
    public string? GraderName { get; init; }
    /// <summary>R&amp;D or a mentor wrote it.</summary>
    public bool GradedByOutside { get; init; }
    public string? ApprovedByName { get; init; }
    public DateTimeOffset? ApprovedAt { get; init; }
    public DateTimeOffset EvaluatedAt { get; init; }
    public DateTimeOffset? PublishedAt { get; init; }
}

/// <summary>
/// The AI's reading of the whole paper (spec §22): a suggested conclusion and a draft comment, with what it based them on.
/// Shown beside the grader's choice; never copied in by itself.
/// </summary>
public sealed class GradingAiReviewDto
{
    /// <summary>PASSED | FAILED.</summary>
    public string Verdict { get; init; } = string.Empty;
    public string Comment { get; init; } = string.Empty;
    public List<string> Reasons { get; init; } = new();
    public string? Model { get; init; }
    public DateTimeOffset? ReviewedAt { get; init; }
}

public sealed class GradingSheetDto
{
    public GradingPersonDto Person { get; init; } = new();
    public Guid TaskId { get; init; }
    public string TaskTitle { get; init; } = string.Empty;
    public Guid CampaignId { get; init; }
    public string CampaignName { get; init; } = string.Empty;
    /// <summary>What the company wants to see after the courses: the yardstick of the conclusion.</summary>
    public string CampaignObjective { get; init; } = string.Empty;
    public DateTimeOffset ReviewDueAt { get; init; }
    public string PaperTitle { get; init; } = string.Empty;
    public List<PaperSectionDto> Sections { get; init; } = new();
    public List<SubmissionAnswerDto> Answers { get; init; } = new();
    public GradingEvaluationDto? Evaluation { get; init; }
    /// <summary>The AI suggestion saved for this paper, still valid for its answers; null = none yet.</summary>
    public GradingAiReviewDto? AiReview { get; init; }
    /// <summary>The paper has an answer written in words the AI can read.</summary>
    public bool AiAvailable { get; init; }
    public bool AiConfigured { get; init; }
    public bool CanGrade { get; init; }
    public bool CanApprove { get; init; }
    /// <summary>The caller runs the task.</summary>
    public bool IsHandler { get; init; }
    /// <summary>Somebody else (R&amp;D, a mentor) grades this paper for the person who runs the task.</summary>
    public string? ExternalReviewerName { get; init; }
    public Guid? PreviousId { get; init; }
    public Guid? NextId { get; init; }
}

/// <summary>A paper in the grading queue (MG-15 "Cần chấm / cần duyệt", RD-02, MT-08).</summary>
public sealed class GradingQueueItemDto
{
    public Guid AssignmentId { get; init; }
    public Guid TaskId { get; init; }
    public Guid CampaignId { get; init; }
    public string CampaignName { get; init; } = string.Empty;
    public string TaskTitle { get; init; } = string.Empty;
    public string OrganizationName { get; init; } = string.Empty;
    public string FullName { get; init; } = string.Empty;
    public string DepartmentName { get; init; } = string.Empty;
    public string PaperTitle { get; init; } = string.Empty;
    /// <summary>TO_GRADE | TO_APPROVE | WITH_REVIEWER (an outside grader has it) | AWAITING (waits for the approver) | GRADED | PUBLISHED.</summary>
    public string Bucket { get; init; } = string.Empty;
    public string? EvaluationStatus { get; init; }
    public string? Verdict { get; init; }
    public string? ReviewerName { get; init; }
    public DateTimeOffset? SubmittedAt { get; init; }
    public DateTimeOffset ReviewDueAt { get; init; }
    public bool ReviewOverdue { get; init; }
}

public sealed class GradingQueueDto
{
    public List<GradingQueueItemDto> Items { get; init; } = new();
    public int ToGrade { get; init; }
    public int ToApprove { get; init; }
    public int WithReviewer { get; init; }
    public int Awaiting { get; init; }
    public int Graded { get; init; }
    public int Published { get; init; }
}

public static class GradingBucket
{
    public const string ToGrade = "TO_GRADE";
    public const string ToApprove = "TO_APPROVE";
    public const string WithReviewer = "WITH_REVIEWER";
    public const string Awaiting = "AWAITING";
    public const string Graded = "GRADED";
    public const string Published = "PUBLISHED";

    public static readonly string[] All = { ToGrade, ToApprove, WithReviewer, Awaiting, Graded, Published };
}
