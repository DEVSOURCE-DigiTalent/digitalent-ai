using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// "Lưu" in the circular editor. A published circular is edited in place (a correction or a supplement): it must stay
/// complete, and the companies scanning with it use the new text from their next check — the change is logged
/// (PLATFORM_CIRCULAR_UPDATED). A save from an older revision is refused instead of overwriting someone else's work.
/// </summary>
public class UpdatePlatformCircularUseCase(IApplicationDbContext context, ICurrentUser currentUser, IAuditService audit)
    : IUseCase<UpdatePlatformCircularUseCaseInput, CircularDetailDto>
{
    public async Task<CircularDetailDto> ExecuteAsync(UpdatePlatformCircularUseCaseInput input)
    {
        var circular = await CircularRules.FindAsync(context, input.Id);
        if (circular.Status == CircularStatus.Archived)
        {
            throw new ConflictException("Thông tư đã ngừng dùng. Bấm \"Dùng lại\" trước khi sửa.", "status", "CIRCULAR_ARCHIVED");
        }
        CircularRules.EnsureRevision(circular, input.Revision);

        var info = CircularRules.CheckInfo(input.DocumentNumber, input.Title, input.Issuer, input.IssuedOn, input.EffectiveOn, input.ChangeNote);
        if (info.DocumentNumber != circular.DocumentNumber) await CircularRules.EnsureNumberFreeAsync(context, info.DocumentNumber, circular.Id);

        var content = CircularRules.Normalize(input.Content);
        CircularRules.EnsureValid(CircularRules.Problems(content), complete: circular.Status == CircularStatus.Published);

        var before = CircularRules.Counts(CircularRules.Parse(circular.Content));
        var oldNumber = circular.DocumentNumber;
        circular.DocumentNumber = info.DocumentNumber;
        circular.Title = info.Title;
        circular.Issuer = info.Issuer;
        circular.IssuedOn = info.IssuedOn;
        circular.EffectiveOn = info.EffectiveOn;
        circular.ChangeNote = info.ChangeNote;
        circular.Content = CircularRules.Serialize(content);
        circular.Revision += 1;
        circular.UpdatedByUserId = currentUser.UserId;
        await context.SaveChangesAsync();

        var after = CircularRules.Counts(content);
        await audit.LogAsync("PLATFORM_CIRCULAR_UPDATED", "platform_circulars", circular.Id,
            oldValues: new { documentNumber = oldNumber, revision = input.Revision, domains = before.Domains, competencies = before.Competencies, outcomes = before.Outcomes },
            newValues: new { circular.DocumentNumber, circular.Revision, circular.Status, domains = after.Domains, competencies = after.Competencies, outcomes = after.Outcomes },
            entityLabel: CircularRules.DisplayName(circular.DocumentNumber));
        return await CircularDtoMapper.DetailAsync(context, circular);
    }
}
