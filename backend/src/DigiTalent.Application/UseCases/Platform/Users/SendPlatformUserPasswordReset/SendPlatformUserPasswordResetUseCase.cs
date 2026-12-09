using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.IndividualCommerce;
using DigiTalent.Application.UseCases.Auth;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Users;

/// <summary>
/// POST /platform/users/{id}/password-reset (PA-08): e-mails the account the same reset link as "Quên mật khẩu" (UC-03).
/// The administrator never sees the link. A deactivated account gets nothing; a locked one may reset, but a platform-admin
/// lock stays closed. Written to the audit log.
/// </summary>
public class SendPlatformUserPasswordResetUseCase
    : IUseCase<SendPlatformUserPasswordResetUseCaseInput, SendPlatformUserPasswordResetUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly IAuditService _auditService;
    private readonly PasswordResetLinkSender _sender;

    public SendPlatformUserPasswordResetUseCase(
        IApplicationDbContext context,
        IIndividualEmailSender emailSender,
        IAppUrlResolver urlResolver,
        IAuditService auditService)
    {
        _context = context;
        _auditService = auditService;
        _sender = new PasswordResetLinkSender(context, emailSender, urlResolver);
    }

    public async Task<SendPlatformUserPasswordResetUseCaseOutput> ExecuteAsync(SendPlatformUserPasswordResetUseCaseInput input)
    {
        var user = await _context.Users.FirstOrDefaultAsync(u => u.Id == input.UserId)
            ?? throw new NotFoundException($"User '{input.UserId}' not found.");
        if (user.Status == Statuses.User.Inactive)
        {
            throw new BadRequestException("Tài khoản đã ngừng hoạt động, không gửi liên kết đặt lại mật khẩu.", "userId", "USER_INACTIVE");
        }

        var result = await _sender.SendAsync(user);
        if (result == PasswordResetLinkResult.RecentlySent)
        {
            throw new ConflictException("Vừa gửi một liên kết cho tài khoản này. Thử lại sau 1 phút.", "userId", "RESET_RECENTLY_SENT");
        }

        if (result == PasswordResetLinkResult.NotDelivered)
        {
            throw new ConflictException("Không gửi được e-mail đặt lại mật khẩu. Thử lại sau.", "userId", "RESET_EMAIL_NOT_SENT");
        }

        var expiresAt = DateTimeOffset.UtcNow + PasswordResetLinkSender.Lifetime;
        await _auditService.LogAsync(
            "PLATFORM_USER_PASSWORD_RESET_SENT",
            "users",
            user.Id,
            newValues: new { expiresAt },
            entityLabel: user.Email);

        return new SendPlatformUserPasswordResetUseCaseOutput { Email = user.Email, ExpiresAt = expiresAt };
    }
}
