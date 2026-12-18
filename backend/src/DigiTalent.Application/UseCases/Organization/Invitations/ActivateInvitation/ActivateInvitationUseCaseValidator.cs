using DigiTalent.Application.Common;
using FluentValidation;

namespace DigiTalent.Application.UseCases.Organization.Invitations;

/// <summary>
/// Password policy of the platform (<see cref="PasswordPolicy"/>): 8 characters, 72 bytes at most, not a common password.
/// "Not the e-mail address" needs the invitation, so the use case checks it.
/// </summary>
public class ActivateInvitationUseCaseValidator : AbstractValidator<ActivateInvitationUseCaseInput>
{
    public ActivateInvitationUseCaseValidator()
    {
        RuleFor(x => x.Token).NotEmpty().MaximumLength(200);
        RuleFor(x => x.FullName).MaximumLength(200);
        RuleFor(x => x.Password)
            .NotEmpty().WithMessage("Vui lòng nhập mật khẩu.")
            .Must(PasswordPolicy.HasValidLength).WithMessage(PasswordPolicy.LengthMessage)
            .Must(password => !PasswordPolicy.IsCommon(password))
            .WithMessage(PasswordPolicy.CommonMessage);
    }
}
