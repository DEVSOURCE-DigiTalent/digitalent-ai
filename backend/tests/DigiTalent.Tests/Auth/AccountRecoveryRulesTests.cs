using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Account;
using DigiTalent.Application.UseCases.Auth;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Auth;

/// <summary>
/// Password reset, password change, token refresh and e-mail verification must not re-open an account that a
/// platform admin locked or its organization deactivated, and they share one password policy.
/// </summary>
public sealed class AccountRecoveryRulesTests
{
    private const string ResetToken = "reset-link-token";

    [Fact]
    public async Task Reset_keeps_a_lock_set_by_the_platform_admin()
    {
        await using var db = Database();
        var user = await SeedUserWithResetLinkAsync(db, Statuses.User.Locked, lockedUntil: null);

        var reset = await new ResetPasswordUseCase(db, Hasher().Object)
            .ExecuteAsync(new() { Token = ResetToken, Password = "MatKhauMoi@2026" });

        reset.Should().BeTrue();
        user.Status.Should().Be(Statuses.User.Locked, "an admin lock is lifted only by an admin");
        user.LockedUntil.Should().BeNull();
        user.PasswordHash.Should().Be("new-hash");
    }

    [Fact]
    public async Task Reset_lifts_the_temporary_lock_from_wrong_passwords()
    {
        await using var db = Database();
        var user = await SeedUserWithResetLinkAsync(db, Statuses.User.Locked, DateTimeOffset.UtcNow.AddMinutes(10));

        await new ResetPasswordUseCase(db, Hasher().Object)
            .ExecuteAsync(new() { Token = ResetToken, Password = "MatKhauMoi@2026" });

        user.Status.Should().Be(Statuses.User.Active);
        user.LockedUntil.Should().BeNull();
    }

    [Fact]
    public async Task Reset_does_not_reactivate_a_deactivated_account_with_an_unverified_email()
    {
        await using var db = Database();
        var user = await SeedUserWithResetLinkAsync(db, Statuses.User.Inactive, lockedUntil: null, emailVerified: false);

        await new ResetPasswordUseCase(db, Hasher().Object)
            .ExecuteAsync(new() { Token = ResetToken, Password = "MatKhauMoi@2026" });

        user.Status.Should().Be(Statuses.User.Inactive);
        user.EmailVerifiedAt.Should().NotBeNull("opening the link proves the mailbox");
    }

    [Theory]
    [InlineData("12345678", "PASSWORD_TOO_COMMON")]
    [InlineData("Ngan@1", "PASSWORD_TOO_SHORT")]
    [InlineData("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "PASSWORD_TOO_LONG")] // 73 bytes
    [InlineData("ếếếếếếếếếếếếếếếếếếếếếếếếếếếếếế", "PASSWORD_TOO_LONG")] // 30 accented letters = 90 bytes
    [InlineData("NV@example.test", "PASSWORD_SAME_AS_EMAIL")]
    public async Task Reset_applies_the_password_policy(string password, string code)
    {
        await using var db = Database();
        var user = await SeedUserWithResetLinkAsync(db, Statuses.User.Active, lockedUntil: null);

        var act = () => new ResetPasswordUseCase(db, Hasher().Object)
            .ExecuteAsync(new() { Token = ResetToken, Password = password });

        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == code);
        user.PasswordHash.Should().Be("old-hash");
    }

    [Fact]
    public async Task Change_password_keeps_the_current_session_and_signs_out_the_others()
    {
        await using var db = Database();
        var user = new User { Email = "nv@example.test", DisplayName = "NV", PasswordHash = "old-hash", Status = Statuses.User.Active };
        db.Users.Add(user);
        var current = new RefreshToken { UserId = user.Id, TokenHash = "hash-current", ExpiresAt = DateTimeOffset.UtcNow.AddDays(7) };
        var otherDevice = new RefreshToken { UserId = user.Id, TokenHash = "hash-other", ExpiresAt = DateTimeOffset.UtcNow.AddDays(7) };
        db.RefreshTokens.AddRange(current, otherDevice);
        await db.SaveChangesAsync();

        await ChangePassword(db, user).ExecuteAsync(new()
        {
            CurrentPassword = "BanDau@2026", NewPassword = "MoiMoi@2026", RefreshToken = "raw-current",
        });

        user.PasswordHash.Should().Be("new-hash");
        current.RevokedAt.Should().BeNull("the browser that changed the password stays signed in");
        otherDevice.RevokedAt.Should().NotBeNull();
    }

    [Fact]
    public async Task Change_password_without_a_session_token_signs_out_every_session()
    {
        await using var db = Database();
        var user = new User { Email = "nv@example.test", DisplayName = "NV", PasswordHash = "old-hash", Status = Statuses.User.Active };
        db.Users.Add(user);
        var token = new RefreshToken { UserId = user.Id, TokenHash = "hash-current", ExpiresAt = DateTimeOffset.UtcNow.AddDays(7) };
        db.RefreshTokens.Add(token);
        await db.SaveChangesAsync();

        await ChangePassword(db, user).ExecuteAsync(new() { CurrentPassword = "BanDau@2026", NewPassword = "MoiMoi@2026" });

        token.RevokedAt.Should().NotBeNull();
    }

    [Theory]
    [InlineData("ếếếếếếếếếếếếếếếếếếếếếếếếếếếếếế", "PASSWORD_TOO_LONG")]
    [InlineData("nv@example.test", "PASSWORD_SAME_AS_EMAIL")]
    public async Task Change_password_applies_the_byte_and_email_rules(string password, string code)
    {
        await using var db = Database();
        var user = new User { Email = "nv@example.test", DisplayName = "NV", PasswordHash = "old-hash", Status = Statuses.User.Active };
        db.Users.Add(user);
        await db.SaveChangesAsync();

        var act = () => ChangePassword(db, user).ExecuteAsync(new() { CurrentPassword = "BanDau@2026", NewPassword = password });

        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == code);
        user.PasswordHash.Should().Be("old-hash");
    }

    [Fact]
    public async Task Change_password_refuses_a_common_password()
    {
        await using var db = Database();
        var user = new User { Email = "nv@example.test", DisplayName = "NV", PasswordHash = "old-hash", Status = Statuses.User.Active };
        db.Users.Add(user);
        await db.SaveChangesAsync();

        var act = () => ChangePassword(db, user).ExecuteAsync(new() { CurrentPassword = "BanDau@2026", NewPassword = "12345678" });

        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "PASSWORD_TOO_COMMON");
        user.PasswordHash.Should().Be("old-hash");
    }

    [Fact]
    public async Task Refresh_works_once_a_temporary_lock_has_run_out()
    {
        await using var db = Database();
        var user = new User
        {
            Email = "nv@example.test", DisplayName = "NV", Status = Statuses.User.Locked,
            LockedUntil = DateTimeOffset.UtcNow.AddMinutes(-1),
        };
        user.UserRoles.Add(new UserRole { User = user, Role = new Role { Code = Roles.Employee, Name = "Employee", ScopeType = "SELF" } });
        db.Users.Add(user);
        db.RefreshTokens.Add(new RefreshToken { UserId = user.Id, TokenHash = "hash-old", ExpiresAt = DateTimeOffset.UtcNow.AddDays(7) });
        await db.SaveChangesAsync();
        var jwt = new Mock<IJwtTokenService>();
        jwt.Setup(j => j.HashRefreshToken(It.IsAny<string>())).Returns<string>(raw => "hash-" + raw);
        jwt.Setup(j => j.CreateToken(It.IsAny<User>(), It.IsAny<IEnumerable<string>>(), It.IsAny<Guid?>(), It.IsAny<Guid?>()))
            .Returns(new JwtTokenResult
            {
                AccessToken = "access", RefreshToken = "new",
                ExpiresAt = DateTimeOffset.UtcNow.AddHours(8), RefreshTokenExpiresAt = DateTimeOffset.UtcNow.AddDays(7),
            });

        var output = await new RefreshTokenUseCase(db, jwt.Object).ExecuteAsync(new() { RefreshToken = "old" });

        output.AccessToken.Should().Be("access");
    }

    [Fact]
    public async Task Refresh_ends_the_session_of_a_deactivated_account()
    {
        await using var db = Database();
        var user = new User { Email = "nv@example.test", DisplayName = "NV", Status = Statuses.User.Inactive };
        db.Users.Add(user);
        db.RefreshTokens.Add(new RefreshToken { UserId = user.Id, TokenHash = "hash-old", ExpiresAt = DateTimeOffset.UtcNow.AddDays(7) });
        await db.SaveChangesAsync();
        var jwt = new Mock<IJwtTokenService>();
        jwt.Setup(j => j.HashRefreshToken("old")).Returns("hash-old");

        var act = () => new RefreshTokenUseCase(db, jwt.Object).ExecuteAsync(new() { RefreshToken = "old" });

        await act.Should().ThrowAsync<UnauthorizedException>();
    }

    [Theory]
    [InlineData(Statuses.User.Inactive)]
    [InlineData(Statuses.User.Locked)] // LockedUntil = null: locked by the platform admin
    public async Task Email_verification_does_not_reopen_a_closed_account(string status)
    {
        await using var db = Database();
        var user = new User { Email = "owner@example.test", DisplayName = "Owner", PasswordHash = "hash", Status = status };
        db.Users.Add(user);
        db.PasswordResetTokens.Add(new PasswordResetToken
        {
            UserId = user.Id, Purpose = TokenPurpose.VerifyEmail,
            TokenHash = SendEmailVerificationUseCase.HashOtp("123456"), ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(10),
        });
        await db.SaveChangesAsync();

        var act = () => new VerifyBusinessEmailUseCase(db).ExecuteAsync(new() { Email = user.Email, Otp = "123456" });

        await act.Should().ThrowAsync<ForbiddenException>();
        user.Status.Should().Be(status);
        user.EmailVerifiedAt.Should().BeNull();
    }

    [Fact]
    public async Task Login_tells_an_admin_lock_from_a_temporary_lock()
    {
        await using var db = Database();
        db.Users.AddRange(
            new User { Email = "admin-lock@example.test", DisplayName = "A", PasswordHash = "hash", Status = Statuses.User.Locked },
            new User
            {
                Email = "temp-lock@example.test", DisplayName = "B", PasswordHash = "hash", Status = Statuses.User.Locked,
                LockedUntil = DateTimeOffset.UtcNow.AddMinutes(10),
            });
        await db.SaveChangesAsync();
        var login = new LoginUseCase(db, Mock.Of<IPasswordHasher>(), Mock.Of<IJwtTokenService>());

        var admin = () => login.ExecuteAsync(new() { Email = "admin-lock@example.test", Password = "x" });
        var temporary = () => login.ExecuteAsync(new() { Email = "temp-lock@example.test", Password = "x" });

        await admin.Should().ThrowAsync<ForbiddenException>().WithMessage("*liên hệ quản trị viên*");
        await temporary.Should().ThrowAsync<ForbiddenException>().WithMessage($"*thử lại sau {LoginPolicy.LockoutMinutes} phút*");
    }

    private static async Task<User> SeedUserWithResetLinkAsync(
        AppDbContext db, string status, DateTimeOffset? lockedUntil, bool emailVerified = true)
    {
        var user = new User
        {
            Email = "nv@example.test", DisplayName = "NV", PasswordHash = "old-hash", Status = status,
            LockedUntil = lockedUntil, EmailVerifiedAt = emailVerified ? DateTimeOffset.UtcNow.AddDays(-1) : null,
        };
        db.Users.Add(user);
        // The use case also accepts a link stored before hashing, which keeps the test free of the hash helper
        db.PasswordResetTokens.Add(new PasswordResetToken
        {
            UserId = user.Id, TokenHash = ResetToken, ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(30),
        });
        await db.SaveChangesAsync();
        return user;
    }

    private static ChangePasswordUseCase ChangePassword(AppDbContext db, User user)
    {
        var currentUser = new Mock<ICurrentUser>();
        currentUser.SetupGet(c => c.UserId).Returns(user.Id);
        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Verify("BanDau@2026", "old-hash")).Returns(true);
        hasher.Setup(h => h.Hash(It.IsAny<string>())).Returns("new-hash");
        var jwt = new Mock<IJwtTokenService>();
        jwt.Setup(j => j.HashRefreshToken(It.IsAny<string>())).Returns<string>(raw => raw.Replace("raw-", "hash-"));
        return new ChangePasswordUseCase(db, currentUser.Object, hasher.Object, jwt.Object);
    }

    private static Mock<IPasswordHasher> Hasher()
    {
        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Hash(It.IsAny<string>())).Returns("new-hash");
        return hasher;
    }

    private static AppDbContext Database() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
}
