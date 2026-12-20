using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// Creates a draft version as a copy of the version in use. Courses are added and edited only in drafts; several
/// drafts may be open at once (each one a separate piece of work), and any of them can be deleted.
/// </summary>
public class CreatePlatformCatalogDraftUseCase : IUseCase<CreatePlatformCatalogDraftUseCaseInput, PlatformCatalogVersionDetail>
{
    private readonly IApplicationDbContext _context;
    private readonly PlatformCatalogEditor _editor;
    private readonly IAuditService _auditService;

    public CreatePlatformCatalogDraftUseCase(IApplicationDbContext context, PlatformCatalogEditor editor, IAuditService auditService)
    {
        _context = context;
        _editor = editor;
        _auditService = auditService;
    }

    public async Task<PlatformCatalogVersionDetail> ExecuteAsync(CreatePlatformCatalogDraftUseCaseInput input)
    {
        var draft = await _editor.CreateDraftAsync(input.Note);
        await _context.SaveChangesAsync();
        var name = await PlatformCatalogVersionName.OfAsync(_context, draft);
        await _auditService.LogAsync(
            "PLATFORM_CATALOG_DRAFT_CREATED",
            "platform_catalog_versions",
            draft.Id,
            newValues: new { versionNo = draft.VersionNo, name, note = draft.ReleaseNote },
            entityLabel: $"Bản nháp phiên bản {name}");

        return await PlatformCatalogVersionReader.ReadDetailAsync(_context, draft.VersionNo);
    }
}
