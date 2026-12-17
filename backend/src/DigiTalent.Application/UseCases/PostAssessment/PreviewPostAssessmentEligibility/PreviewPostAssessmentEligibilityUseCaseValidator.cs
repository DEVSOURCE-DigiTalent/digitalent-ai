using DigiTalent.Domain.Constants;
using FluentValidation;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Same limits as the campaign form: real lists, at most the 18 courses, a real "completed from" day.</summary>
public class PreviewPostAssessmentEligibilityUseCaseValidator : AbstractValidator<PreviewPostAssessmentEligibilityUseCaseInput>
{
    public PreviewPostAssessmentEligibilityUseCaseValidator()
    {
        RuleFor(x => x.CourseCodes).Cascade(CascadeMode.Stop)
            .NotNull().WithMessage("Danh sách khóa học không hợp lệ.")
            .Must(c => c.Count <= PostAssessments.MaxCourses).WithMessage($"Tối đa {PostAssessments.MaxCourses} khóa học.");
        RuleFor(x => x.DepartmentIds).NotNull().WithMessage("Danh sách bộ phận không hợp lệ.");
        RuleFor(x => x.CompletedFrom)
            .Must(d => d == null || PostAssessmentCampaignFormValidator.IsRealDay(d.Value))
            .WithMessage(PostAssessmentCampaignFormValidator.DayInvalidMessage);
    }
}
