namespace DigiTalent.Application.UseCases.Pulse;

public class StartPulseProctoringUseCaseInput
{
    public Guid CourseId { get; set; }

    /// <summary>PRE_ASSESSMENT (đánh giá trước khi học) | FINAL (bài cuối khóa).</summary>
    public string Kind { get; set; } = string.Empty;

    /// <summary>Phiên bản nội dung đồng ý ghi hình mà nhân viên đã tích (<c>ProctoringConsent.CurrentVersion</c>).</summary>
    public string ConsentVersion { get; set; } = string.Empty;
}
