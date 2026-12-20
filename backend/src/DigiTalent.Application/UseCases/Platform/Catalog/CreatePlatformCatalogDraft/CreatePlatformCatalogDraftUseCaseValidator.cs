using FluentValidation;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

public class CreatePlatformCatalogDraftUseCaseValidator : AbstractValidator<CreatePlatformCatalogDraftUseCaseInput>
{
    public CreatePlatformCatalogDraftUseCaseValidator()
    {
        RuleFor(x => x.Note).MaximumLength(1000);
    }
}
