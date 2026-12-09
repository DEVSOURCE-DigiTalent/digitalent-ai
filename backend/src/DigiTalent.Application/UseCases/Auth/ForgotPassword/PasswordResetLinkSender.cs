using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.IndividualCommerce;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;

namespace DigiTalent.Application.UseCases.Auth;

public enum PasswordResetLinkResult
{
    Sent,
    /// <summary>A link was issued less than a minute ago: nothing is sent again.</summary>
    RecentlySent,
    /// <summary>The e-mail could not be delivered: the new link is dropped and any older one stays usable.</summary>
    NotDelivered,
}

/// <summary>
/// Issues a password reset link (30 minutes, only the hash is stored) and e-mails it; once delivered, the older unused
/// links stop working. Shared by "Quên mật khẩu" (UC-03) and the Platform Admin user page (PA-08).
/// </summary>
public sealed class PasswordResetLinkSender
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(30);
    private static readonly TimeSpan ResendInterval = TimeSpan.FromMinutes(1);

    private readonly IApplicationDbContext _context;
    private readonly IIndividualEmailSender _emailSender;
    private readonly IAppUrlResolver _urlResolver;

    public PasswordResetLinkSender(IApplicationDbContext context, IIndividualEmailSender emailSender, IAppUrlResolver urlResolver)
    {
        _context = context;
        _emailSender = emailSender;
        _urlResolver = urlResolver;
    }

    public async Task<PasswordResetLinkResult> SendAsync(User user)
    {
        var now = DateTimeOffset.UtcNow;
        if (await _context.PasswordResetTokens.AnyAsync(t => t.UserId == user.Id && t.Purpose == TokenPurpose.ResetPassword
            && t.UsedAt == null && t.CreatedAt > now - ResendInterval))
        {
            return PasswordResetLinkResult.RecentlySent;
        }

        // Tạo token đặt lại mật khẩu ngẫu nhiên an toàn
        var rawToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var resetToken = new PasswordResetToken
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            TokenHash = PasswordResetTokenHasher.Hash(rawToken),
            ExpiresAt = now + Lifetime,
            CreatedAt = now,
            UpdatedAt = now,
        };
        _context.PasswordResetTokens.Add(resetToken);
        await _context.SaveChangesAsync();

        var frontendBaseUrl = _urlResolver.GetFrontendBaseUrl();
        var resetLink = $"{frontendBaseUrl.TrimEnd('/')}/reset-password/{rawToken}";

        try
        {
            await _emailSender.SendPasswordResetEmailAsync(
                user.Email,
                string.IsNullOrWhiteSpace(user.DisplayName) ? "Người dùng" : user.DisplayName,
                resetLink);
        }
        catch
        {
            // A failed delivery cannot invalidate an older usable link.
            _context.PasswordResetTokens.Remove(resetToken);
            await _context.SaveChangesAsync();
            return PasswordResetLinkResult.NotDelivered;
        }

        var oldTokens = await _context.PasswordResetTokens
            .Where(t => t.UserId == user.Id && t.Id != resetToken.Id && t.UsedAt == null && t.Purpose == TokenPurpose.ResetPassword)
            .ToListAsync();
        foreach (var oldToken in oldTokens)
        {
            oldToken.UsedAt = now;
            oldToken.UpdatedAt = now;
        }
        await _context.SaveChangesAsync();
        return PasswordResetLinkResult.Sent;
    }
}
