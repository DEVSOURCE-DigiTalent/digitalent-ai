using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// "Đặt làm mặc định": the circular of every company that chose none (or chose one that was archived). Exactly one
/// published circular is the default (ux_platform_circulars_default): the old one is unset first, in the same transaction.
/// </summary>
public class SetDefaultPlatformCircularUseCase(IApplicationDbContext context, IAuditService audit)
    : IUseCase<SetDefaultPlatformCircularUseCaseInput, CircularDetailDto>
{
    public async Task<CircularDetailDto> ExecuteAsync(SetDefaultPlatformCircularUseCaseInput input)
    {
        var circular = await CircularRules.FindAsync(context, input.Id);
        if (circular.Status != CircularStatus.Published)
        {
            throw new ConflictException("Chỉ thông tư đã xuất bản mới đặt làm mặc định được.", "status", "CIRCULAR_NOT_PUBLISHED");
        }
        if (circular.IsDefault) return await CircularDtoMapper.DetailAsync(context, circular);

        var previous = await context.PlatformCirculars.FirstOrDefaultAsync(c => c.IsDefault);
        await context.ExecuteInTransactionAsync(async () =>
        {
            if (previous != null)
            {
                previous.IsDefault = false;
                await context.SaveChangesAsync();
            }
            circular.IsDefault = true;
            await context.SaveChangesAsync();
        });

        await audit.LogAsync("PLATFORM_CIRCULAR_DEFAULT_SET", "platform_circulars", circular.Id,
            oldValues: new { previous = previous?.DocumentNumber }, newValues: new { circular.DocumentNumber },
            entityLabel: CircularRules.DisplayName(circular.DocumentNumber));
        return await CircularDtoMapper.DetailAsync(context, circular);
    }
}
