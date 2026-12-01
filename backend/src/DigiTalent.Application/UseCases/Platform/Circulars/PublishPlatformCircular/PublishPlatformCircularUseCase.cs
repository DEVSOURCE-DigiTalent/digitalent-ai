using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// "Xuất bản": companies may choose the circular for their AI from now on. Only a complete draft is published; the first
/// published circular also becomes the default.
/// </summary>
public class PublishPlatformCircularUseCase(IApplicationDbContext context, ICurrentUser currentUser, IAuditService audit, TimeProvider? time = null)
    : IUseCase<PublishPlatformCircularUseCaseInput, CircularDetailDto>
{
    public async Task<CircularDetailDto> ExecuteAsync(PublishPlatformCircularUseCaseInput input)
    {
        var circular = await CircularRules.FindAsync(context, input.Id);
        if (circular.Status != CircularStatus.Draft)
        {
            throw new ConflictException("Chỉ xuất bản được thông tư đang soạn.", "status", "CIRCULAR_NOT_DRAFT");
        }
        CircularRules.EnsureValid(CircularRules.Problems(CircularRules.Parse(circular.Content)), complete: true);

        circular.Status = CircularStatus.Published;
        circular.PublishedAt = (time ?? TimeProvider.System).GetUtcNow();
        circular.PublishedByUserId = currentUser.UserId;
        circular.IsDefault = !await context.PlatformCirculars.AnyAsync(c => c.IsDefault && c.Id != circular.Id);
        await context.SaveChangesAsync();

        await audit.LogAsync("PLATFORM_CIRCULAR_PUBLISHED", "platform_circulars", circular.Id,
            newValues: new { circular.DocumentNumber, circular.Revision, circular.IsDefault },
            entityLabel: CircularRules.DisplayName(circular.DocumentNumber));
        return await CircularDtoMapper.DetailAsync(context, circular);
    }
}
