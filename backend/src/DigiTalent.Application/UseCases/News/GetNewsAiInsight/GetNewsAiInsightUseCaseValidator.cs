using FluentValidation;

namespace DigiTalent.Application.UseCases.News.GetNewsAiInsight;

public class GetNewsAiInsightUseCaseValidator : AbstractValidator<GetNewsAiInsightUseCaseInput>
{
    public GetNewsAiInsightUseCaseValidator()
    {
        RuleFor(x => x.Days).Must(days => days is 7 or 30).WithMessage("Days must be 7 or 30.");
        RuleFor(x => x.Q)
            .Must(q => q!.Trim().Length is >= 2 and <= 120)
            .When(x => !string.IsNullOrWhiteSpace(x.Q))
            .WithMessage("Nhập từ 2 đến 120 ký tự.");
    }
}
