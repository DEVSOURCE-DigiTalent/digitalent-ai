using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

public class DiscardPlatformCatalogDraftUseCaseInput
{
    public int VersionNo { get; set; }
}

/// <summary>
/// Deletes one draft catalog version with everything edited in it. Published versions cannot be deleted (409);
/// other drafts and the version in use stay as they are.
/// </summary>
public class DiscardPlatformCatalogDraftUseCase : IUseCase<DiscardPlatformCatalogDraftUseCaseInput, PlatformCatalogVersionsOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PlatformCatalogEditor _editor;
    private readonly IAuditService _auditService;

    public DiscardPlatformCatalogDraftUseCase(IApplicationDbContext context, PlatformCatalogEditor editor, IAuditService auditService)
    {
        _context = context;
        _editor = editor;
        _auditService = auditService;
    }

    public async Task<PlatformCatalogVersionsOutput> ExecuteAsync(DiscardPlatformCatalogDraftUseCaseInput input)
    {
        var draft = await _editor.DraftAsync(input.VersionNo);
        var draftId = draft.Id;
        var note = draft.ReleaseNote;
        var name = await PlatformCatalogVersionName.OfAsync(_context, draft);
        await _editor.DiscardDraftAsync(input.VersionNo);
        await _context.SaveChangesAsync();
        await _auditService.LogAsync(
            "PLATFORM_CATALOG_DRAFT_DISCARDED",
            "platform_catalog_versions",
            draftId,
            oldValues: new { versionNo = input.VersionNo, name, note },
            entityLabel: $"Xóa bản nháp phiên bản {name}");

        return await PlatformCatalogVersionReader.ReadListAsync(_context);
    }
}
