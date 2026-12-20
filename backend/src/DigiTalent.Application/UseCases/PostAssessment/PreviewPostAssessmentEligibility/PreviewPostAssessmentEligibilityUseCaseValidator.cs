using FluentValidation;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Same limit as the campaign form: a real list of departments.</summary>
public class PreviewPostAssessmentEligibilityUseCaseValidator : AbstractValidator<PreviewPostAssessmentEligibilityUseCaseInput>
{
    public PreviewPostAssessmentEligibilityUseCaseValidator()
    {
        RuleFor(x => x.DepartmentIds).NotNull().WithMessage("Danh sách bộ phận không hợp lệ.");
    }
}
