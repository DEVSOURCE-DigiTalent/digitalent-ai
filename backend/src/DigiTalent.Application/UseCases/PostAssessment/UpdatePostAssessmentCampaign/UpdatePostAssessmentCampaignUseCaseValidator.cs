using FluentValidation;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class UpdatePostAssessmentCampaignUseCaseValidator : AbstractValidator<UpdatePostAssessmentCampaignUseCaseInput>
{
    public UpdatePostAssessmentCampaignUseCaseValidator()
    {
        Include(new PostAssessmentCampaignFormValidator());
    }
}
