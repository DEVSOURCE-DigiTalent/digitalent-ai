using DigiTalent.Domain.Constants;
using FluentValidation;

namespace DigiTalent.Application.UseCases.News.GetDigitalNewsArticles;

public class GetDigitalNewsArticlesUseCaseValidator : AbstractValidator<GetDigitalNewsArticlesUseCaseInput>
{
    public GetDigitalNewsArticlesUseCaseValidator()
    {
        RuleFor(x => x.PageIndex).GreaterThanOrEqualTo(1);
        RuleFor(x => x.PageSize).InclusiveBetween(1, 50);
        RuleFor(x => x.Days).Must(days => days is 7 or 30 or 90).WithMessage("Days must be 7, 30 or 90.");
        RuleFor(x => x.Domain).InclusiveBetween(1, NewsLexicon.DomainNames.Count).When(x => x.Domain.HasValue);
        RuleFor(x => x.Topic)
            .Must(code => NewsLexicon.Topics.Any(t => t.Code == code))
            .When(x => !string.IsNullOrEmpty(x.Topic))
            .WithMessage("Unknown topic.");
        RuleFor(x => x.Region).Must(DigitalNews.Region.IsValid).When(x => !string.IsNullOrEmpty(x.Region))
            .WithMessage("Region must be VN or INTL.");
        RuleFor(x => x.Kind).Must(DigitalNews.Kind.IsValid).When(x => !string.IsNullOrEmpty(x.Kind))
            .WithMessage("Unknown source kind.");
        RuleFor(x => x.Search).MaximumLength(120);
    }
}
