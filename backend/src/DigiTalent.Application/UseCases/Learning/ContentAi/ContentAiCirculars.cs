using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Circulars;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Learning.ContentAi;

/// <summary>Which circular the course builder's AI checks a module against.</summary>
public interface IContentAiCircularSource
{
    /// <summary>
    /// <paramref name="circularId"/> = the circular the builder asks for. Without it: the company's choice (system_settings
    /// <see cref="CircularRules.CompanySettingKey"/>) when still published, else the default circular.
    /// </summary>
    Task<CircularFramework> ResolveAsync(Guid? circularId);
}

/// <summary>
/// The rule (schema v3.14): a company scans with a published circular — the one it asked for, the one it chose, or the
/// default. DigiTalent staff (no organization) may also scan with a draft, to try a circular before publishing it.
/// </summary>
public sealed class ContentAiCirculars(IApplicationDbContext context, ICurrentUser currentUser) : IContentAiCircularSource
{
    public const string NotAvailableMessage = "Thông tư này không còn dùng được để AI quét. Chọn thông tư khác.";
    public const string NoneMessage = "Chưa có thông tư nào để AI quét. Platform Admin cần xuất bản một thông tư.";

    public async Task<CircularFramework> ResolveAsync(Guid? circularId)
    {
        var staff = currentUser.OrganizationId == null;
        if (circularId is { } requested)
        {
            var circular = await context.PlatformCirculars.AsNoTracking().FirstOrDefaultAsync(c => c.Id == requested);
            if (circular == null || !Usable(circular.Status, staff))
            {
                throw new BadRequestException(NotAvailableMessage, "circularId", "CIRCULAR_NOT_AVAILABLE");
            }
            return CircularRules.Framework(circular);
        }

        var chosen = await ChosenIdAsync(context, currentUser.OrganizationId);
        var row = chosen is { } id
            ? await context.PlatformCirculars.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id && c.Status == CircularStatus.Published)
            : null;
        row ??= await context.PlatformCirculars.AsNoTracking().FirstOrDefaultAsync(c => c.IsDefault && c.Status == CircularStatus.Published);
        return row != null
            ? CircularRules.Framework(row)
            : throw new BadRequestException(NoneMessage, "circularId", "CIRCULAR_NOT_CONFIGURED");
    }

    public static bool Usable(string status, bool staff) =>
        status == CircularStatus.Published || (staff && status == CircularStatus.Draft);

    /// <summary>The circular the company chose (it may since have been archived); null = none chosen, or no company.</summary>
    public static async Task<Guid?> ChosenIdAsync(IApplicationDbContext context, Guid? organizationId)
    {
        if (organizationId == null) return null;
        var value = await context.SystemSettings.AsNoTracking()
            .Where(s => s.OrganizationId == organizationId && s.Key == CircularRules.CompanySettingKey)
            .Select(s => s.Value).FirstOrDefaultAsync();
        return CircularRules.ReadChoice(value);
    }
}
