using FluentValidation;

namespace DigiTalent.Application.UseCases.News.GetDigitalNewsOverview;

public class GetDigitalNewsOverviewUseCaseValidator : AbstractValidator<GetDigitalNewsOverviewUseCaseInput>
{
    public GetDigitalNewsOverviewUseCaseValidator()
    {
        RuleFor(x => x.Days).Must(days => days is 7 or 30).WithMessage("Days must be 7 or 30.");
    }
}
