namespace DigiTalent.Application.UseCases.Platform.Catalog;

public class CreatePlatformCatalogDraftUseCaseInput
{
    /// <summary>What the draft is for (optional), shown on its card and offered as the release note when it is published.</summary>
    public string? Note { get; set; }
}
