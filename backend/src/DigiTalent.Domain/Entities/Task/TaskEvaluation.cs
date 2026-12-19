using DigiTalent.Domain.Common;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Bảng task_evaluations. Kết quả chấm bài nộp.
/// </summary>
public class TaskEvaluation : IHasTimestamps
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TaskSubmissionId { get; set; }
    public Guid ReviewerUserId { get; set; }
    /// <summary>Course finals only; null for a post-assessment paper (v3.20: Đạt / Chưa đạt + a comment, no score).</summary>
    public decimal? OverallScore { get; set; }
    /// <summary>PASSED | FAILED (NEEDS_REVISION only in old rows); null while a post-assessment grade is a draft.</summary>
    public string? Verdict { get; set; }
    /// <summary>Course finals only; a post-assessment result never raises a competency level (v3.20).</summary>
    public bool CountsAsEvidence { get; set; }
    /// <summary>The grader's comment; required to complete a post-assessment grade.</summary>
    public string? Feedback { get; set; }
    public DateTimeOffset EvaluatedAt { get; set; }
    public Guid? FinalizationKey { get; set; }
    public long RowVersion { get; set; }
    /// <summary>
    /// <see cref="Constants.Statuses.TaskEvaluation"/> (v3.19): DRAFT while written, AWAITING_APPROVAL when R&amp;D or a mentor
    /// graded, FINAL once the person who runs the task stands by it. Old rows are FINAL.
    /// </summary>
    public string Status { get; set; } = Constants.Statuses.TaskEvaluation.Final;
    public Guid? ApprovedByUserId { get; set; }
    public DateTimeOffset? ApprovedAt { get; set; }
    /// <summary>Why the approver sent the grade back to its grader.</summary>
    public string? ReturnNote { get; set; }
    /// <summary>The results were published: nothing changes any more (R21).</summary>
    public DateTimeOffset? PublishedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
