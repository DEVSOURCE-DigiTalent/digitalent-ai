using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>One circular in the Platform Admin list.</summary>
public class CircularSummaryDto
{
    public Guid Id { get; set; }
    public string DocumentNumber { get; set; } = string.Empty;

    /// <summary>"Thông tư 02/2025/TT-BGDĐT".</summary>
    public string Name { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Issuer { get; set; }
    public DateOnly? IssuedOn { get; set; }
    public DateOnly? EffectiveOn { get; set; }
    public Guid? BasedOnId { get; set; }
    public string? BasedOnName { get; set; }
    public string? ChangeNote { get; set; }

    /// <summary><see cref="CircularStatus"/>.</summary>
    public string Status { get; set; } = CircularStatus.Draft;
    public bool IsDefault { get; set; }
    public int Revision { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public string? UpdatedByName { get; set; }
    public DateTimeOffset? PublishedAt { get; set; }
    public int Domains { get; set; }
    public int Competencies { get; set; }
    public int Outcomes { get; set; }

    /// <summary>What is still missing before companies may use it (0 = complete).</summary>
    public int Gaps { get; set; }

    /// <summary>Companies that chose it for their AI (the others use the default).</summary>
    public int CompaniesChoosing { get; set; }
}

/// <summary>A circular with its framework, for the editor.</summary>
public class CircularDetailDto : CircularSummaryDto
{
    public CircularContent Content { get; set; } = new();
    public List<CircularProblemDto> Problems { get; set; } = new();
}

/// <summary>The identity of a circular, typed by Platform Admin (create and update).</summary>
public abstract class CircularInfoInput
{
    public string DocumentNumber { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Issuer { get; set; }
    public DateOnly? IssuedOn { get; set; }
    public DateOnly? EffectiveOn { get; set; }
    public string? ChangeNote { get; set; }
}

public abstract class CircularInfoInputValidator<T> : AbstractValidator<T> where T : CircularInfoInput
{
    protected CircularInfoInputValidator()
    {
        RuleFor(x => x.DocumentNumber).MaximumLength(60).WithMessage("Số hiệu tối đa 60 ký tự.");
        RuleFor(x => x.Title).MaximumLength(300).WithMessage("Tên thông tư tối đa 300 ký tự.");
        RuleFor(x => x.Issuer).MaximumLength(200).WithMessage("Cơ quan ban hành tối đa 200 ký tự.");
        RuleFor(x => x.ChangeNote).MaximumLength(CircularRules.MaxTextLength)
            .WithMessage($"Ghi chú thay đổi tối đa {CircularRules.MaxTextLength} ký tự.");
    }
}

/// <summary>Builds the list and detail DTOs (names of the circular it amends and of the last editor).</summary>
public static class CircularDtoMapper
{
    public static async Task<List<CircularSummaryDto>> SummariesAsync(IApplicationDbContext context, IReadOnlyList<PlatformCircular> circulars)
    {
        var choosing = await CircularRules.CompaniesChoosingAsync(context);
        var names = await NamesAsync(context, circulars);
        return circulars.Select(c => Fill(new CircularSummaryDto(), c, CircularRules.Parse(c.Content), names, choosing)).ToList();
    }

    public static async Task<CircularDetailDto> DetailAsync(IApplicationDbContext context, PlatformCircular circular)
    {
        var choosing = await CircularRules.CompaniesChoosingAsync(context);
        var names = await NamesAsync(context, new[] { circular });
        var content = CircularRules.Parse(circular.Content);
        var dto = Fill(new CircularDetailDto(), circular, content, names, choosing);
        dto.Content = content;
        dto.Problems = CircularRules.Problems(content);
        return dto;
    }

    private static T Fill<T>(T dto, PlatformCircular c, CircularContent content, Names names, IReadOnlyDictionary<Guid, int> choosing)
        where T : CircularSummaryDto
    {
        var (domains, competencies, outcomes) = CircularRules.Counts(content);
        dto.Id = c.Id;
        dto.DocumentNumber = c.DocumentNumber;
        dto.Name = CircularRules.DisplayName(c.DocumentNumber);
        dto.Title = c.Title;
        dto.Issuer = c.Issuer;
        dto.IssuedOn = c.IssuedOn;
        dto.EffectiveOn = c.EffectiveOn;
        dto.BasedOnId = c.BasedOnId;
        dto.BasedOnName = c.BasedOnId is { } basedOn && names.Circulars.TryGetValue(basedOn, out var number) ? CircularRules.DisplayName(number) : null;
        dto.ChangeNote = c.ChangeNote;
        dto.Status = c.Status;
        dto.IsDefault = c.IsDefault;
        dto.Revision = c.Revision;
        dto.UpdatedAt = c.UpdatedAt;
        dto.UpdatedByName = c.UpdatedByUserId is { } user ? names.Users.GetValueOrDefault(user) : null;
        dto.PublishedAt = c.PublishedAt;
        dto.Domains = domains;
        dto.Competencies = competencies;
        dto.Outcomes = outcomes;
        dto.Gaps = CircularRules.Problems(content).Count(p => p.Severity == CircularRules.Gap);
        dto.CompaniesChoosing = choosing.GetValueOrDefault(c.Id);
        return dto;
    }

    private sealed record Names(IReadOnlyDictionary<Guid, string> Circulars, IReadOnlyDictionary<Guid, string> Users);

    private static async Task<Names> NamesAsync(IApplicationDbContext context, IReadOnlyList<PlatformCircular> circulars)
    {
        var basedOn = circulars.Select(c => c.BasedOnId).OfType<Guid>().Distinct().ToList();
        var users = circulars.Select(c => c.UpdatedByUserId).OfType<Guid>().Distinct().ToList();
        var numbers = await context.PlatformCirculars.AsNoTracking().Where(c => basedOn.Contains(c.Id))
            .ToDictionaryAsync(c => c.Id, c => c.DocumentNumber);
        var people = await context.Users.AsNoTracking().Where(u => users.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.DisplayName);
        return new Names(numbers, people);
    }
}
