using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Auth;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Tests.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Auth;

/// <summary>
/// IT-04: refresh token rotation on PostgreSQL. The revoked_at concurrency token must let exactly one of two parallel
/// refreshes win, which EF InMemory cannot prove.
/// </summary>
[Collection("PostgresIntegration")]
[Trait("Category", "Integration")]
[Trait("Case", "IT-04")]
public class RefreshTokenPostgresTests
{
    [Fact]
    public async Task ExecuteAsync_ValidToken_RevokesTheOldRowAndStoresItsReplacement()
    {
        // Arrange
        var (userId, raw) = await SeedAsync();
        await using var context = PostgresTestDatabase.CreateContext();

        // Act
        var output = await new RefreshTokenUseCase(context, Jwt().Object).ExecuteAsync(new RefreshTokenUseCaseInput { RefreshToken = raw });

        // Assert
        await using var db = PostgresTestDatabase.CreateContext();
        var tokens = await db.RefreshTokens.AsNoTracking().Where(t => t.UserId == userId).ToListAsync();
        var old = tokens.Single(t => t.TokenHash == Hash(raw));
        var replacement = tokens.Single(t => t.TokenHash == Hash(output.RefreshToken));
        old.RevokedAt.Should().NotBeNull();
        old.ReplacedByTokenId.Should().Be(replacement.Id);
        replacement.RevokedAt.Should().BeNull();
    }

    [Fact]
    public async Task ExecuteAsync_TwoParallelRefreshesOfOneToken_OnlyOneRotationIsStored()
    {
        // Arrange
        var (userId, raw) = await SeedAsync();
        await using var first = PostgresTestDatabase.CreateContext();
        await using var second = PostgresTestDatabase.CreateContext();
        var jwt = Jwt();

        // Act
        var results = await Task.WhenAll(
            TryAsync(() => new RefreshTokenUseCase(first, jwt.Object).ExecuteAsync(new RefreshTokenUseCaseInput { RefreshToken = raw })),
            TryAsync(() => new RefreshTokenUseCase(second, jwt.Object).ExecuteAsync(new RefreshTokenUseCaseInput { RefreshToken = raw })));

        // Assert
        results.Count(r => r is null).Should().Be(1, "one refresh wins");
        results.Single(r => r is not null).Should().BeOfType<UnauthorizedException>();
        await using var db = PostgresTestDatabase.CreateContext();
        var active = await db.RefreshTokens.AsNoTracking().Where(t => t.UserId == userId && t.RevokedAt == null).ToListAsync();
        active.Should().ContainSingle("only the winner's new token is stored");
        (await db.RefreshTokens.AsNoTracking().SingleAsync(t => t.TokenHash == Hash(raw))).ReplacedByTokenId.Should().Be(active[0].Id);
    }

    [Fact]
    public async Task ExecuteAsync_ReusedRevokedToken_RevokesEveryActiveTokenOfTheUser()
    {
        // Arrange
        var (userId, raw) = await SeedAsync();
        await using (var context = PostgresTestDatabase.CreateContext())
        {
            await new RefreshTokenUseCase(context, Jwt().Object).ExecuteAsync(new RefreshTokenUseCaseInput { RefreshToken = raw });
        }

        await using var replay = PostgresTestDatabase.CreateContext();

        // Act
        var act = () => new RefreshTokenUseCase(replay, Jwt().Object).ExecuteAsync(new RefreshTokenUseCaseInput { RefreshToken = raw });

        // Assert
        await act.Should().ThrowAsync<UnauthorizedException>();
        await using var db = PostgresTestDatabase.CreateContext();
        (await db.RefreshTokens.AsNoTracking().AnyAsync(t => t.UserId == userId && t.RevokedAt == null)).Should().BeFalse();
    }

    private static async Task<Exception?> TryAsync(Func<Task> action)
    {
        try
        {
            await action();
            return null;
        }
        catch (Exception ex)
        {
            return ex;
        }
    }

    private static string Hash(string raw) => "h:" + raw;

    private static Mock<IJwtTokenService> Jwt()
    {
        var jwt = new Mock<IJwtTokenService>();
        jwt.Setup(j => j.HashRefreshToken(It.IsAny<string>())).Returns<string>(Hash);
        jwt.Setup(j => j.CreateToken(It.IsAny<User>(), It.IsAny<IEnumerable<string>>(), It.IsAny<Guid?>(), It.IsAny<Guid?>()))
            .Returns(() => new JwtTokenResult
            {
                AccessToken = Guid.NewGuid().ToString("N"),
                RefreshToken = Guid.NewGuid().ToString("N"),
                ExpiresAt = DateTimeOffset.UtcNow.AddHours(8),
                RefreshTokenExpiresAt = DateTimeOffset.UtcNow.AddDays(7),
            });
        return jwt;
    }

    /// <summary>A personal account (no organization, no role row) with one live refresh token, in the shared _test database.</summary>
    private static async Task<(Guid UserId, string RawToken)> SeedAsync()
    {
        await using var context = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(context);
        var user = new User
        {
            Email = $"it04_{Guid.NewGuid():N}@test.local",
            PasswordHash = "x",
            DisplayName = "Refresh tester",
            Status = Statuses.User.Active,
        };
        var raw = Guid.NewGuid().ToString("N");
        context.Users.Add(user);
        context.RefreshTokens.Add(new RefreshToken { UserId = user.Id, TokenHash = Hash(raw), ExpiresAt = DateTimeOffset.UtcNow.AddDays(7) });
        await context.SaveChangesAsync();
        return (user.Id, raw);
    }
}
