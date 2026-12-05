using FluentValidation;

namespace DigiTalent.Application.UseCases.News.SearchDigitalNews;

public class SearchDigitalNewsUseCaseValidator : AbstractValidator<SearchDigitalNewsUseCaseInput>
{
    public SearchDigitalNewsUseCaseValidator()
    {
        RuleFor(x => x.Q)
            .Must(q => q is not null && q.Trim().Length is >= 2 and <= 120)
            .WithMessage("Nhập từ 2 đến 120 ký tự.");
        RuleFor(x => x.Days).Must(days => days is 7 or 30 or 90).WithMessage("Days must be 7, 30 or 90.");
    }
}
