using DigiTalent.Domain.Common;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Bảng practical_task_templates. Đề bài cuối khóa, nhiệm vụ thực hành cũ, hoặc bài đánh giá sau học (v3.20).
/// </summary>
public class PracticalTaskTemplate : IHasTimestamps
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OrganizationId { get; set; }
    /// <summary>PostAssessments.PaperKind: COURSE_FINAL | PRACTICAL | POST_ASSESSMENT.</summary>
    public string Kind { get; set; } = Constants.PostAssessments.PaperKind.Practical;
    /// <summary>Nhiệm vụ của đợt đánh giá mà bài này thuộc về (chỉ POST_ASSESSMENT).</summary>
    public Guid? ManagerTaskId { get; set; }
    public Guid? CopiedFromTemplateId { get; set; }
    /// <summary>Đã giao cho nhân viên: nội dung không sửa nữa.</summary>
    public DateTimeOffset? LockedAt { get; set; }
    public Guid? RelatedCourseId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string ExpectedOutput { get; set; } = string.Empty;
    public string? GeneralMarkingCriteria { get; set; }
    public string SourceType { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public Guid CreatedByUserId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
