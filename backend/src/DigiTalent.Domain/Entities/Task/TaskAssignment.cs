using DigiTalent.Domain.Common;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Bảng task_assignments. Giao bài tập thực hành cho nhân viên.
/// </summary>
public class TaskAssignment : IHasTimestamps
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid? TaskTemplateId { get; set; }
    public Guid EmployeeId { get; set; }
    public Guid? PromptingCourseId { get; set; }
    public Guid AssignedByUserId { get; set; }
    public Guid ReviewerUserId { get; set; }
    public DateTimeOffset AssignedAt { get; set; }
    public DateTimeOffset? DueAt { get; set; }
    public string Status { get; set; } = string.Empty;
    /// <summary>Đợt đánh giá sau học và nhiệm vụ giao bài này (v3.20); null với nhiệm vụ cũ.</summary>
    public Guid? CampaignId { get; set; }
    public Guid? ManagerTaskId { get; set; }
    public DateTimeOffset? StartedAt { get; set; }
    /// <summary>Được nộp muộn tới lúc này, sau khi trưởng phòng mở lại hạn.</summary>
    public DateTimeOffset? ReopenedUntil { get; set; }
    public Guid? ReopenedByUserId { get; set; }
    public string? ReopenReason { get; set; }
    public string? CancelReason { get; set; }
    /// <summary>Đánh giá sau học (v3.21): when the results of the task were published to this person.</summary>
    public DateTimeOffset? PublishedAt { get; set; }
    public string TitleSnapshot { get; set; } = string.Empty;
    public string DescriptionSnapshot { get; set; } = string.Empty;
    public string ExpectedOutputSnapshot { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
