using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Organization.Research;
using DigiTalent.Application.UseCases.Platform.Circulars;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Learning.ContentAi;

/// <summary>
/// The whole text of a circular the AI can scan with, to read beside "AI quét theo" in the course builder (read only).
/// The same circulars and the same people as the picker: a company reads the published ones when it may view its course
/// customisation; DigiTalent staff also read the drafts.
/// </summary>
public class GetContentAiCircularUseCase(IApplicationDbContext context, ICurrentUser currentUser)
    : IUseCase<GetContentAiCircularUseCaseInput, ContentAiCircularDocumentDto>
{
    public async Task<ContentAiCircularDocumentDto> ExecuteAsync(GetContentAiCircularUseCaseInput input)
    {
        if (currentUser.OrganizationId is { } orgId)
        {
            var access = await EnterpriseResearch.AccessAsync(context, orgId, currentUser.UserId);
            if (!access.CanView) throw new ForbiddenException(access.Reason!);
        }

        var staff = currentUser.OrganizationId == null;
        var circular = await context.PlatformCirculars.AsNoTracking()
            .Where(c => c.Id == input.Id && (c.Status == CircularStatus.Published || (staff && c.Status == CircularStatus.Draft)))
            .FirstOrDefaultAsync()
            ?? throw new NotFoundException("Không tìm thấy thông tư.");

        return new ContentAiCircularDocumentDto
        {
            Id = circular.Id,
            Name = CircularRules.DisplayName(circular.DocumentNumber),
            DocumentNumber = circular.DocumentNumber,
            Title = circular.Title,
            Issuer = circular.Issuer,
            IssuedOn = circular.IssuedOn,
            EffectiveOn = circular.EffectiveOn,
            Status = circular.Status,
            IsDefault = circular.IsDefault,
            Content = CircularRules.Parse(circular.Content),
        };
    }
}

public class ContentAiCircularDocumentDto
{
    public Guid Id { get; set; }

    /// <summary>"Thông tư 02/2025/TT-BGDĐT".</summary>
    public string Name { get; set; } = string.Empty;
    public string DocumentNumber { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Issuer { get; set; }
    public DateOnly? IssuedOn { get; set; }
    public DateOnly? EffectiveOn { get; set; }

    /// <summary>PUBLISHED, or DRAFT (DigiTalent staff only).</summary>
    public string Status { get; set; } = CircularStatus.Published;
    public bool IsDefault { get; set; }
    public CircularContent Content { get; set; } = new();
}
