using FluentValidation;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

public class UpdatePlatformCircularUseCaseValidator : CircularInfoInputValidator<UpdatePlatformCircularUseCaseInput>
{
    public UpdatePlatformCircularUseCaseValidator()
    {
        RuleFor(x => x.Revision).GreaterThanOrEqualTo(1);
    }
}
