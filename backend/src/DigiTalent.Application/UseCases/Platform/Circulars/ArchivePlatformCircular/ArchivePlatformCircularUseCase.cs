using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// "Ngừng dùng" (delete = archive): companies can no longer choose it; those that had chosen it scan with the default
/// until they choose again. The default cannot be archived: another circular must become the default first, so the AI
/// always has one.
/// </summary>
public class ArchivePlatformCircularUseCase(IApplicationDbContext context, IAuditService audit)
    : IUseCase<ArchivePlatformCircularUseCaseInput, CircularDetailDto>
{
    public async Task<CircularDetailDto> ExecuteAsync(ArchivePlatformCircularUseCaseInput input)
    {
        var circular = await CircularRules.FindAsync(context, input.Id);
        if (circular.IsDefault)
        {
            throw new ConflictException("Đây là thông tư mặc định. Đặt thông tư khác làm mặc định trước khi ngừng dùng.",
                "isDefault", "CIRCULAR_IS_DEFAULT");
        }
        if (circular.Status == CircularStatus.Archived) return await CircularDtoMapper.DetailAsync(context, circular);

        var previous = circular.Status;
        circular.Status = CircularStatus.Archived;
        await context.SaveChangesAsync();

        await audit.LogAsync("PLATFORM_CIRCULAR_ARCHIVED", "platform_circulars", circular.Id,
            oldValues: new { status = previous }, newValues: new { circular.Status },
            entityLabel: CircularRules.DisplayName(circular.DocumentNumber));
        return await CircularDtoMapper.DetailAsync(context, circular);
    }
}
