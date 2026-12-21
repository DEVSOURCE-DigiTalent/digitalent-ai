namespace DigiTalent.Application.UseCases.TrialProgram;

public class StartMyTrialAssessmentUseCaseInput
{
    /// <summary>Phiên bản nội dung đồng ý ghi hình mà nhân viên đã tích (<c>ProctoringConsent.CurrentVersion</c>).</summary>
    public string ConsentVersion { get; set; } = string.Empty;
}
