using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.IndividualCommerce;
using DigiTalent.Application.UseCases.Auth;
using DigiTalent.Application.UseCases.Platform.Users;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

using Moq;
using Xunit;

namespace DigiTalent.Tests.Auth;

public sealed class PasswordResetEmailTests
{
    [Fact]
    public async Task Failed_delivery_preserves_previous_reset_link()
    {
        using var db = CreateDatabase();
        var user = new User { Email = "owner@example.test", DisplayName = "Owner", PasswordHash = "old" };
        db.Users.Add(user);
        var previous = new PasswordResetToken { UserId = user.Id, TokenHash = PasswordResetTokenHasher.Hash("earlier-token"), ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(20) };
        db.PasswordResetTokens.Add(previous);
        await db.SaveChangesAsync();
        previous.CreatedAt = DateTimeOffset.UtcNow.AddMinutes(-2);
        await db.SaveChangesAsync();
        var sender = new Mock<IIndividualEmailSender>();
        sender.Setup(x => x.SendPasswordResetEmailAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new InvalidOperationException("SMTP unavailable"));

        var result = await new ForgotPasswordUseCase(db, sender.Object, UrlResolver()).ExecuteAsync(new() { Email = user.Email });

        Assert.Null(result.DebugLink);
        Assert.Single(await db.PasswordResetTokens.ToListAsync());
        Assert.Null(previous.UsedAt);
        Assert.True(await new ValidateResetTokenUseCase(db).ExecuteAsync(new() { Token = "earlier-token" }));
    }

    [Fact]
    public async Task Successful_delivery_stores_only_hash_and_invalidates_previous_link()
    {
        using var db = CreateDatabase();
        var user = new User { Email = "owner@example.test", DisplayName = "Owner", PasswordHash = "old" };
        db.Users.Add(user);
        var previous = new PasswordResetToken { UserId = user.Id, TokenHash = PasswordResetTokenHasher.Hash("earlier-token"), ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(20) };
        db.PasswordResetTokens.Add(previous);
        await db.SaveChangesAsync();
        previous.CreatedAt = DateTimeOffset.UtcNow.AddMinutes(-2);
        await db.SaveChangesAsync();
        string? deliveredLink = null;
        var sender = new Mock<IIndividualEmailSender>();
        sender.Setup(x => x.SendPasswordResetEmailAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .Callback<string, string, string, CancellationToken>((_, _, link, _) => deliveredLink = link)
            .Returns(Task.CompletedTask);

        await new ForgotPasswordUseCase(db, sender.Object, UrlResolver()).ExecuteAsync(new() { Email = user.Email });

        var rawToken = deliveredLink!.Split('/').Last();
        var current = await db.PasswordResetTokens.SingleAsync(x => x.Id != previous.Id);
        Assert.NotEqual(rawToken, current.TokenHash);
        Assert.Equal(64, current.TokenHash.Length);
        Assert.NotNull(previous.UsedAt);
        Assert.True(await new ValidateResetTokenUseCase(db).ExecuteAsync(new() { Token = rawToken }));
        var passwords = new Mock<IPasswordHasher>();
        passwords.Setup(x => x.Hash("new-password-123")).Returns("new-hash");
        Assert.True(await new ResetPasswordUseCase(db, passwords.Object).ExecuteAsync(new()
        {
            Token = rawToken, Password = "new-password-123"
        }));
        Assert.Equal("new-hash", user.PasswordHash);
        Assert.NotNull(current.UsedAt);
    }

    [Fact]
    public async Task Platform_admin_sends_the_user_a_working_reset_link()
    {
        using var db = CreateDatabase();
        var user = new User { Email = "employee@example.test", DisplayName = "Lan", PasswordHash = "old" };
        db.Users.Add(user);
        await db.SaveChangesAsync();
        string? deliveredTo = null, deliveredLink = null;
        var sender = new Mock<IIndividualEmailSender>();
        sender.Setup(x => x.SendPasswordResetEmailAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .Callback<string, string, string, CancellationToken>((to, _, link, _) => (deliveredTo, deliveredLink) = (to, link))
            .Returns(Task.CompletedTask);
        var audit = new Mock<IAuditService>();

        var result = await new SendPlatformUserPasswordResetUseCase(db, sender.Object, UrlResolver(), audit.Object)
            .ExecuteAsync(new() { UserId = user.Id });

        Assert.Equal(user.Email, result.Email);
        Assert.Equal(user.Email, deliveredTo);
        Assert.True(await new ValidateResetTokenUseCase(db).ExecuteAsync(new() { Token = deliveredLink!.Split('/').Last() }));
        audit.Verify(x => x.LogAsync("PLATFORM_USER_PASSWORD_RESET_SENT", "users", user.Id, It.IsAny<object?>(), It.IsAny<object?>(),
            user.Email, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Platform_admin_is_told_when_the_reset_link_was_not_sent()
    {
        using var db = CreateDatabase();
        var inactive = new User { Email = "left@example.test", PasswordHash = "old", Status = Statuses.User.Inactive };
        var active = new User { Email = "lan@example.test", PasswordHash = "old" };
        db.Users.AddRange(inactive, active);
        await db.SaveChangesAsync();
        var sender = new Mock<IIndividualEmailSender>();
        var audit = new Mock<IAuditService>();
        var useCase = new SendPlatformUserPasswordResetUseCase(db, sender.Object, UrlResolver(), audit.Object);

        var refused = await Assert.ThrowsAsync<BadRequestException>(() => useCase.ExecuteAsync(new() { UserId = inactive.Id }));
        Assert.Equal("USER_INACTIVE", refused.Errors.Single().Code);

        await useCase.ExecuteAsync(new() { UserId = active.Id });
        var again = await Assert.ThrowsAsync<ConflictException>(() => useCase.ExecuteAsync(new() { UserId = active.Id }));
        Assert.Equal("RESET_RECENTLY_SENT", again.Code);

        var token = await db.PasswordResetTokens.SingleAsync();
        token.CreatedAt = DateTimeOffset.UtcNow.AddMinutes(-2);
        await db.SaveChangesAsync();
        sender.Setup(x => x.SendPasswordResetEmailAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new InvalidOperationException("SMTP unavailable"));
        var failed = await Assert.ThrowsAsync<ConflictException>(() => useCase.ExecuteAsync(new() { UserId = active.Id }));
        Assert.Equal("RESET_EMAIL_NOT_SENT", failed.Code);
        Assert.Null(token.UsedAt);
        sender.Verify(x => x.SendPasswordResetEmailAsync(inactive.Email, It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
        audit.Verify(x => x.LogAsync("PLATFORM_USER_PASSWORD_RESET_SENT", "users", active.Id, It.IsAny<object?>(), It.IsAny<object?>(),
            It.IsAny<string?>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task The_stored_hash_does_not_open_the_link()
    {
        using var db = CreateDatabase();
        var user = new User { Email = "owner@example.test", DisplayName = "Owner", PasswordHash = "old" };
        db.Users.Add(user);
        var storedHash = PasswordResetTokenHasher.Hash("emailed-token");
        db.PasswordResetTokens.Add(new PasswordResetToken { UserId = user.Id, TokenHash = storedHash, ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(20) });
        await db.SaveChangesAsync();
        var passwords = new Mock<IPasswordHasher>();
        passwords.Setup(x => x.Hash(It.IsAny<string>())).Returns("new-hash");

        // Someone who copied the table only has the hash: it must not work as the link.
        var check = await Assert.ThrowsAsync<BadRequestException>(() => new ValidateResetTokenUseCase(db).ExecuteAsync(new() { Token = storedHash }));
        Assert.Equal("EXPIRED_OR_INVALID_TOKEN", check.Errors.Single().Code);
        await Assert.ThrowsAsync<BadRequestException>(() => new ResetPasswordUseCase(db, passwords.Object).ExecuteAsync(new()
        {
            Token = storedHash, Password = "new-password-123"
        }));
        Assert.Equal("old", user.PasswordHash);

        Assert.True(await new ValidateResetTokenUseCase(db).ExecuteAsync(new() { Token = "emailed-token" }));
    }

    private static AppDbContext CreateDatabase() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    private static IAppUrlResolver UrlResolver() =>
        Mock.Of<IAppUrlResolver>(resolver => resolver.GetFrontendBaseUrl() == "http://localhost:5173");
}
