using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// "Thông tư cho AI" (PA-19): every circular — the default first, then the ones companies may choose (newest first),
/// the drafts, and the archived ones last. Few rows: no paging.
/// </summary>
public class GetPlatformCircularsUseCase(IApplicationDbContext context) : IUseCase<GetPlatformCircularsUseCaseInput, List<CircularSummaryDto>>
{
    public async Task<List<CircularSummaryDto>> ExecuteAsync(GetPlatformCircularsUseCaseInput input)
    {
        var circulars = await context.PlatformCirculars.AsNoTracking().ToListAsync();
        var ordered = circulars
            .OrderByDescending(c => c.IsDefault)
            .ThenBy(c => c.Status switch { CircularStatus.Published => 0, CircularStatus.Draft => 1, _ => 2 })
            .ThenByDescending(c => c.IssuedOn ?? DateOnly.MinValue)
            .ThenByDescending(c => c.UpdatedAt)
            .ToList();
        return await CircularDtoMapper.SummariesAsync(context, ordered);
    }
}
