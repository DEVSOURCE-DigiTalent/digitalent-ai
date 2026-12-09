using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.IndividualCommerce;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Auth;

/// <summary>
/// POST /auth/forgot-password: e-mails a reset link when the address has an account. The answer is the same whether or
/// not it has one, was just sent one or could not be reached.
/// </summary>
public class ForgotPasswordUseCase : IUseCase<ForgotPasswordInput, ForgotPasswordOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PasswordResetLinkSender _sender;

    public ForgotPasswordUseCase(
        IApplicationDbContext context,
        IIndividualEmailSender emailSender,
        IAppUrlResolver urlResolver)
    {
        _context = context;
        _sender = new PasswordResetLinkSender(context, emailSender, urlResolver);
    }

    public async Task<ForgotPasswordOutput> ExecuteAsync(ForgotPasswordInput input)
    {
        var email = input.Email.Trim().ToLowerInvariant();
        var user = await _context.Users.FirstOrDefaultAsync(u => u.Email == email);
        if (user != null)
        {
            await _sender.SendAsync(user);
        }

        return new ForgotPasswordOutput();
    }
}
