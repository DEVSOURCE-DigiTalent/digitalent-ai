using DigiTalent.Domain.Constants;
using FluentValidation;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class CancelPostAssessmentCampaignUseCaseValidator : AbstractValidator<CancelPostAssessmentCampaignUseCaseInput>
{
    public CancelPostAssessmentCampaignUseCaseValidator()
    {
        RuleFor(x => x.Reason)
            .Must(r => (r ?? string.Empty).Trim().Length >= PostAssessments.ReasonMinLength)
            .WithMessage($"Lý do hủy cần ít nhất {PostAssessments.ReasonMinLength} ký tự.")
            .Must(PostAssessmentText.HasWords).WithMessage("Ghi lý do hủy bằng chữ: trưởng phòng nhận lý do này.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage)
            .MaximumLength(PostAssessments.ReasonMaxLength)
            .WithMessage($"Lý do tối đa {PostAssessments.ReasonMaxLength} ký tự.");
    }
}
