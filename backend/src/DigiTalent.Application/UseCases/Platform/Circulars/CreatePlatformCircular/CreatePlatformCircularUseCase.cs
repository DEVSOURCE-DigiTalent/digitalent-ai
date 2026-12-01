using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Entities;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// "Thêm thông tư": a draft nobody else sees until it is published. Content with errors is refused; gaps are listed in
/// the editor and only block publishing.
/// </summary>
public class CreatePlatformCircularUseCase(IApplicationDbContext context, ICurrentUser currentUser, IAuditService audit)
    : IUseCase<CreatePlatformCircularUseCaseInput, CircularDetailDto>
{
    public async Task<CircularDetailDto> ExecuteAsync(CreatePlatformCircularUseCaseInput input)
    {
        var info = CircularRules.CheckInfo(input.DocumentNumber, input.Title, input.Issuer, input.IssuedOn, input.EffectiveOn, input.ChangeNote);
        await CircularRules.EnsureNumberFreeAsync(context, info.DocumentNumber);

        var basedOn = input.BasedOnId is { } basedOnId ? await CircularRules.FindAsync(context, basedOnId) : null;
        var content = CircularRules.Normalize(input.Content ?? (basedOn != null ? CircularRules.Parse(basedOn.Content) : CircularRules.Empty()));
        CircularRules.EnsureValid(CircularRules.Problems(content), complete: false);

        var circular = new PlatformCircular
        {
            DocumentNumber = info.DocumentNumber,
            Title = info.Title,
            Issuer = info.Issuer,
            IssuedOn = info.IssuedOn,
            EffectiveOn = info.EffectiveOn,
            ChangeNote = info.ChangeNote,
            BasedOnId = basedOn?.Id,
            Status = CircularStatus.Draft,
            Content = CircularRules.Serialize(content),
            CreatedByUserId = currentUser.UserId,
            UpdatedByUserId = currentUser.UserId,
        };
        context.PlatformCirculars.Add(circular);
        await context.SaveChangesAsync();

        var (domains, competencies, outcomes) = CircularRules.Counts(content);
        await audit.LogAsync("PLATFORM_CIRCULAR_CREATED", "platform_circulars", circular.Id,
            newValues: new { circular.DocumentNumber, basedOn = basedOn?.DocumentNumber, imported = input.Content != null, domains, competencies, outcomes },
            entityLabel: CircularRules.DisplayName(circular.DocumentNumber));
        return await CircularDtoMapper.DetailAsync(context, circular);
    }
}
