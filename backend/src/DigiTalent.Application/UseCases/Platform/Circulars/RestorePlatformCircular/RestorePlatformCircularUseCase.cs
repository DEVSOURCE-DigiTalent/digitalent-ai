using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// "Dùng lại" an archived circular: published again when it had been published (its content did not change while
/// archived), otherwise back to a draft. Another circular with the same number may have been added meanwhile.
/// </summary>
public class RestorePlatformCircularUseCase(IApplicationDbContext context, IAuditService audit)
    : IUseCase<RestorePlatformCircularUseCaseInput, CircularDetailDto>
{
    public async Task<CircularDetailDto> ExecuteAsync(RestorePlatformCircularUseCaseInput input)
    {
        var circular = await CircularRules.FindAsync(context, input.Id);
        if (circular.Status != CircularStatus.Archived)
        {
            throw new ConflictException("Thông tư này đang được dùng.", "status", "CIRCULAR_NOT_ARCHIVED");
        }
        await CircularRules.EnsureNumberFreeAsync(context, circular.DocumentNumber, circular.Id);

        circular.Status = circular.PublishedAt != null ? CircularStatus.Published : CircularStatus.Draft;
        await context.SaveChangesAsync();

        await audit.LogAsync("PLATFORM_CIRCULAR_RESTORED", "platform_circulars", circular.Id,
            oldValues: new { status = CircularStatus.Archived }, newValues: new { circular.Status },
            entityLabel: CircularRules.DisplayName(circular.DocumentNumber));
        return await CircularDtoMapper.DetailAsync(context, circular);
    }
}
