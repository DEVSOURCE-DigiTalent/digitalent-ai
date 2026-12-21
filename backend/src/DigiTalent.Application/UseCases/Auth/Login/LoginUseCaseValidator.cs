using FluentValidation;

namespace DigiTalent.Application.UseCases.Auth;

public class LoginUseCaseValidator : AbstractValidator<LoginUseCaseInput>
{
    public LoginUseCaseValidator()
    {
        RuleFor(x => x.Email).NotEmpty().MaximumLength(255).EmailAddress();
        // 256 chỉ để chặn payload lớn: đăng nhập không áp luật mật khẩu mới (PasswordPolicy), vì mật khẩu cũ có thể khác luật hiện hành.
        RuleFor(x => x.Password).NotEmpty().MaximumLength(256);
    }
}
