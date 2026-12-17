using FluentValidation;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>An omitted <c>byOwner</c> must not read as "back to the head".</summary>
public class SetPostAssessmentTaskHandlerUseCaseValidator : AbstractValidator<SetPostAssessmentTaskHandlerUseCaseInput>
{
    public SetPostAssessmentTaskHandlerUseCaseValidator()
    {
        RuleFor(x => x.ByOwner).NotNull().WithMessage("Chọn người phụ trách: bạn làm thay hay trả lại cho trưởng phòng.");
    }
}
