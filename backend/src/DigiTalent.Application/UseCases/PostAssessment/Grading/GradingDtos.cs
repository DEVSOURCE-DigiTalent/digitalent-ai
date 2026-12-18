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

/// <summary>A criterion of the campaign as the grader sees it: what it asks, and the points the paper gave it so far.</summary>
public sealed class GradingCriterionDto
{
    public Guid CompetencyId { get; init; }
    public string CompetencyCode { get; init; } = string.Empty;
    public string CompetencyName { get; init; } = string.Empty;
    public Guid CategoryId { get; init; }
    public int DomainNumber { get; init; }
    public string DomainName { get; init; } = string.Empty;
    public int TargetLevel { get; init; }
    public PostAssessmentRubricDto Rubric { get; init; } = new();
    public decimal Earned { get; init; }
    public decimal Max { get; init; }
    /// <summary>Share of the points, null when nothing on the paper measures it.</summary>
    public decimal? Percent { get; init; }
    /// <summary>A starting point only: the expected level at the pass mark, one below otherwise.</summary>
    public int SuggestedLevel { get; init; }
}

/// <summary>A domain the criteria belong to, with the person's milestones (spec §9).</summary>
public sealed class GradingDomainDto
{
    public Guid CategoryId { get; init; }
    public int Number { get; init; }
    public string Name { get; init; } = string.Empty;
    /// <summary>The highest level the grader may settle: the highest expected level of its criteria.</summary>
    public int MaxLevel { get; init; }
    /// <summary>Survey result, null without one.</summary>
    public int? Survey { get; init; }
    /// <summary>The survey raised by the courses completed.</summary>
    public int? AfterCourse { get; init; }
    /// <summary>The level of the person's position; null without a position.</summary>
    public int? Required { get; init; }
}

public sealed class GradingScoreDto
{
    public Guid RubricItemId { get; init; }
    public decimal Points { get; init; }
    public decimal? AiPoints { get; init; }
    public string? Comment { get; init; }
}

public sealed class GradingCriterionResultDto
{
    public Guid CompetencyId { get; init; }
    public int? AchievedLevel { get; init; }
    public decimal? Score { get; init; }
    public string? Comment { get; init; }
    /// <summary>Written as evidence when the results were published.</summary>
    public bool Confirming { get; init; }
}

public sealed class GradingDomainResultDto
{
    public Guid CategoryId { get; init; }
    public int AchievedLevel { get; init; }
}

public sealed class GradingEvaluationDto
{
    public Guid Id { get; init; }
    /// <summary>DRAFT | AWAITING_APPROVAL | FINAL.</summary>
    public string Status { get; init; } = string.Empty;
    /// <summary>Sent back with the next save: a grade saved elsewhere since → EVALUATION_CHANGED.</summary>
    public long Revision { get; init; }
    public decimal OverallScore { get; init; }
    public string? Verdict { get; init; }
    public bool CountsAsEvidence { get; init; }
    public string? Feedback { get; init; }
    public string? ReturnNote { get; init; }
    public string? GraderName { get; init; }
    /// <summary>R&amp;D or a mentor wrote it.</summary>
    public bool GradedByOutside { get; init; }
    public string? ApprovedByName { get; init; }
    public DateTimeOffset? ApprovedAt { get; init; }
    public DateTimeOffset EvaluatedAt { get; init; }
    public DateTimeOffset? PublishedAt { get; init; }
    public List<GradingScoreDto> Scores { get; init; } = new();
    public List<GradingCriterionResultDto> Criteria { get; init; } = new();
    public List<GradingDomainResultDto> Domains { get; init; } = new();
}

public sealed class GradingAiItemDto
{
    public Guid RubricItemId { get; init; }
    public decimal Points { get; init; }
    public string Reason { get; init; } = string.Empty;
}

/// <summary>The AI's suggestion for one block — shown beside the boxes, never copied into them.</summary>
public sealed class GradingAiReviewDto
{
    public Guid SectionId { get; init; }
    public List<GradingAiItemDto> Items { get; init; } = new();
    public string Summary { get; init; } = string.Empty;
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
    public int PassPercent { get; init; }
    public DateTimeOffset ReviewDueAt { get; init; }
    public string PaperTitle { get; init; } = string.Empty;
    public List<PaperSectionDto> Sections { get; init; } = new();
    public List<SubmissionAnswerDto> Answers { get; init; } = new();
    public decimal TotalPoints { get; init; }
    /// <summary>The machine's points for the multiple-choice blocks.</summary>
    public decimal AutoPoints { get; init; }
    public List<GradingCriterionDto> Criteria { get; init; } = new();
    public List<GradingDomainDto> Domains { get; init; } = new();
    public GradingEvaluationDto? Evaluation { get; init; }
    public List<GradingAiReviewDto> AiReviews { get; init; } = new();
    /// <summary>Blocks the AI may suggest points for: answered in writing, with a score sheet.</summary>
    public List<Guid> AiSectionIds { get; init; } = new();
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
    public decimal? Score { get; init; }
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
