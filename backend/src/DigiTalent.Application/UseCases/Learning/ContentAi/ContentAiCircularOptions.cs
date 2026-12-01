using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Organization.Research;
using DigiTalent.Application.UseCases.Platform.Circulars;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Learning.ContentAi;

public static class ContentAiCircularOptions
{
    public static async Task<ContentAiCircularOptionsDto> ReadAsync(IApplicationDbContext context, ICurrentUser currentUser)
    {
        var organizationId = currentUser.OrganizationId;
        var canChoose = false;
        if (organizationId is { } orgId)
        {
            var access = await EnterpriseResearch.AccessAsync(context, orgId, currentUser.UserId);
            if (!access.CanView) throw new ForbiddenException(access.Reason!);
            canChoose = access.CanEdit;
        }

        var staff = organizationId == null;
        var circulars = await context.PlatformCirculars.AsNoTracking()
            .Where(c => c.Status == CircularStatus.Published || (staff && c.Status == CircularStatus.Draft))
            .Select(c => new { c.Id, c.DocumentNumber, c.Title, c.Status, c.IsDefault, c.IssuedOn, c.EffectiveOn, c.ChangeNote, c.UpdatedAt })
            .ToListAsync();
        var items = circulars
            .OrderByDescending(c => c.IsDefault)
            .ThenBy(c => c.Status == CircularStatus.Published ? 0 : 1)
            .ThenByDescending(c => c.IssuedOn ?? DateOnly.MinValue)
            .ThenByDescending(c => c.UpdatedAt)
            .Select(c => new ContentAiCircularOptionDto
            {
                Id = c.Id,
                Name = CircularRules.DisplayName(c.DocumentNumber),
                Title = c.Title,
                Status = c.Status,
                IsDefault = c.IsDefault,
                IssuedOn = c.IssuedOn,
                EffectiveOn = c.EffectiveOn,
                ChangeNote = c.ChangeNote,
            })
            .ToList();

        var chosenId = await ContentAiCirculars.ChosenIdAsync(context, organizationId);
        var defaultId = items.FirstOrDefault(i => i.IsDefault)?.Id;
        var chosenUsable = chosenId is { } chosen && items.Any(i => i.Id == chosen && i.Status == CircularStatus.Published);
        return new ContentAiCircularOptionsDto
        {
            Items = items,
            Company = !staff,
            CanChoose = canChoose,
            ChosenId = chosenId,
            ChosenUnavailable = chosenId != null && !chosenUsable,
            DefaultId = defaultId,
            EffectiveId = chosenUsable ? chosenId : defaultId,
        };
    }
}

public class ContentAiCircularOptionDto
{
    public Guid Id { get; set; }

    /// <summary>"Thông tư 02/2025/TT-BGDĐT".</summary>
    public string Name { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;

    /// <summary>PUBLISHED, or DRAFT (DigiTalent staff only, to try a circular before publishing it).</summary>
    public string Status { get; set; } = CircularStatus.Published;
    public bool IsDefault { get; set; }
    public DateOnly? IssuedOn { get; set; }
    public DateOnly? EffectiveOn { get; set; }
    public string? ChangeNote { get; set; }
}

public class ContentAiCircularOptionsDto
{
    public List<ContentAiCircularOptionDto> Items { get; set; } = new();

    /// <summary>True for a company (its choice is saved for everyone in it); false for DigiTalent staff.</summary>
    public bool Company { get; set; }

    /// <summary>The caller may change the company's choice (R&amp;D, or the owner of a company without R&amp;D).</summary>
    public bool CanChoose { get; set; }

    /// <summary>The company's saved choice, if any.</summary>
    public Guid? ChosenId { get; set; }

    /// <summary>The company chose a circular that was archived since: it scans with the default until it chooses again.</summary>
    public bool ChosenUnavailable { get; set; }
    public Guid? DefaultId { get; set; }

    /// <summary>What a scan without a circular uses: the company's choice when still published, else the default.</summary>
    public Guid? EffectiveId { get; set; }
}
