using FluentValidation;

namespace DigiTalent.Application.UseCases.Auth;

public class ForgotPasswordUseCaseValidator : AbstractValidator<ForgotPasswordInput>
{
    public ForgotPasswordUseCaseValidator()
    {
        RuleFor(x => x.Email)
            .NotEmpty().WithMessage("Vui lòng nhập email.")
            .MaximumLength(255).WithMessage("Email tối đa 255 ký tự.")
            .EmailAddress().WithMessage("Email không đúng định dạng.");
    }
}
