using FluentValidation;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class CreatePostAssessmentCampaignUseCaseValidator : AbstractValidator<CreatePostAssessmentCampaignUseCaseInput>
{
    public CreatePostAssessmentCampaignUseCaseValidator()
    {
        Include(new PostAssessmentCampaignFormValidator());
    }
}
