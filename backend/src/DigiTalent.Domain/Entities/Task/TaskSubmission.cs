using DigiTalent.Domain.Common;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Bảng task_submissions. Bài nộp của nhân viên, có đánh phiên bản.
/// </summary>
public class TaskSubmission : IHasTimestamps
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TaskAssignmentId { get; set; }
    public int VersionNo { get; set; }
    public Guid? SupersedesSubmissionId { get; set; }
    public string? SubmissionNote { get; set; }
    public string? SubmissionUrl { get; set; }
    public DateTimeOffset SubmittedAt { get; set; }
    public string Status { get; set; } = string.Empty;
    /// <summary>
    /// Đánh giá sau học (v3.20): the AI's suggested conclusion and comment for the whole paper, JSON. Shown beside the
    /// grader's choice, never copied in by itself.
    /// </summary>
    public string? AiReview { get; set; }
    public string? AiModel { get; set; }
    public DateTimeOffset? AiReviewedAt { get; set; }
    /// <summary>SHA-256 of what was sent: the suggestion is reused while the paper and the answers stay the same.</summary>
    public string? AiInputHash { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
