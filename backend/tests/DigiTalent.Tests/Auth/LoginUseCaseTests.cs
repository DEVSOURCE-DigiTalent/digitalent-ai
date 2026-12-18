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

[Collection("PostgresIntegration")]
public class LoginUseCaseTests
{
    private DbContextOptions<DigiTalent.Infrastructure.Persistence.AppDbContext> GetInMemoryOptions(string dbName) =>
        new DbContextOptionsBuilder<DigiTalent.Infrastructure.Persistence.AppDbContext>()
            .UseInMemoryDatabase(dbName)
            .Options;

    [Fact]
    public void LoginRejectsInvalidEmail()
    {
        var validator = new LoginUseCaseValidator();
        var input = new LoginUseCaseInput { Email = "invalid", Password = "123" };
        var result = validator.Validate(input);
        result.IsValid.Should().BeFalse();
    }

    [Fact]
    public async Task LoginRejectsInactiveAccount()
    {
        var dbName = Guid.NewGuid().ToString();
        var options = new DbContextOptionsBuilder<DigiTalent.Infrastructure.Persistence.AppDbContext>()
            .UseInMemoryDatabase(dbName).Options;
            
        using var context = new DigiTalent.Infrastructure.Persistence.AppDbContext(options);
        
        var user = new User
        {
            Id = Guid.NewGuid(),
            Email = "inactive@test.com",
            PasswordHash = "hash",
            Status = Statuses.User.Inactive,
            DisplayName = "Inactive User",
            OrganizationId = Guid.NewGuid()
        };
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Verify("password", "hash")).Returns(true);

        var jwt = new Mock<IJwtTokenService>();

        var useCase = new LoginUseCase(context, hasher.Object, jwt.Object);
        var input = new LoginUseCaseInput { Email = "inactive@test.com", Password = "password" };

        var action = async () => await useCase.ExecuteAsync(input);
        await action.Should().ThrowAsync<ForbiddenException>().WithMessage("Tài khoản đã ngừng hoạt động*");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task LoginRejectsWrongPassword()
    {
        using var context = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(context);

        var org = await context.Organizations.FirstOrDefaultAsync();
        var orgId = org?.Id;

        var email = $"test_wrong_pwd_{Guid.NewGuid():N}@test.com";
        var user = new User
        {
            Id = Guid.NewGuid(),
            Email = email,
            PasswordHash = "correct_hash",
            Status = Statuses.User.Active,
            DisplayName = "Test User",
            OrganizationId = orgId
        };
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Verify("wrong_pwd", "correct_hash")).Returns(false);

        var jwt = new Mock<IJwtTokenService>();
        var useCase = new LoginUseCase(context, hasher.Object, jwt.Object);
        var input = new LoginUseCaseInput { Email = email, Password = "wrong_pwd" };

        var action = async () => await useCase.ExecuteAsync(input);
        await action.Should().ThrowAsync<UnauthorizedException>().WithMessage("Email hoặc mật khẩu không đúng.");

        var updated = await context.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == user.Id);
        updated!.FailedLoginCount.Should().Be(1);
    }

    [Fact]
    public async Task UnknownEmail_StillVerifiesAHash()
    {
        using var context = new DigiTalent.Infrastructure.Persistence.AppDbContext(GetInMemoryOptions(Guid.NewGuid().ToString()));
        var hasher = new Mock<IPasswordHasher>();
        var useCase = new LoginUseCase(context, hasher.Object, new Mock<IJwtTokenService>().Object);

        var action = async () => await useCase.ExecuteAsync(new LoginUseCaseInput { Email = "nobody@test.com", Password = "whatever1" });

        await action.Should().ThrowAsync<UnauthorizedException>();
        hasher.Verify(h => h.Verify("whatever1", LoginUseCase.DummyPasswordHash), Times.Once);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task UnknownEmail_And_WrongPassword_ReturnSameMessage()
    {
        using var context = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(context);
        var known = $"known_{Guid.NewGuid():N}@test.com";
        context.Users.Add(new User
        {
            Id = Guid.NewGuid(), Email = known, PasswordHash = "real_hash",
            Status = Statuses.User.Active, DisplayName = "Known",
        });
        await context.SaveChangesAsync();
        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Verify(It.IsAny<string>(), It.IsAny<string>())).Returns(false);
        var useCase = new LoginUseCase(context, hasher.Object, new Mock<IJwtTokenService>().Object);

        var unknown = await Record.ExceptionAsync(() => useCase.ExecuteAsync(new LoginUseCaseInput { Email = $"nobody_{Guid.NewGuid():N}@test.com", Password = "x" }));
        var wrong = await Record.ExceptionAsync(() => useCase.ExecuteAsync(new LoginUseCaseInput { Email = known, Password = "x" }));

        unknown.Should().BeOfType<UnauthorizedException>();
        wrong.Should().BeOfType<UnauthorizedException>();
        unknown!.Message.Should().Be(wrong!.Message);
    }

    [Fact]
    public void DummyPasswordHash_HasTheCostOfARealHash()
    {
        // Same BCrypt prefix ($2a$ + cost) as what PasswordHasher produces, otherwise the timing would differ.
        var real = new DigiTalent.Infrastructure.Auth.PasswordHasher().Hash("x");

        LoginUseCase.DummyPasswordHash[..7].Should().Be(real[..7]);
        LoginUseCase.DummyPasswordHash.Length.Should().Be(real.Length);
    }

    [Fact]
    public async Task LoginReturnsTokenForValidCredentials()
    {
        var dbName = Guid.NewGuid().ToString();
        var options = new DbContextOptionsBuilder<DigiTalent.Infrastructure.Persistence.AppDbContext>()
            .UseInMemoryDatabase(dbName).Options;
            
        using var context = new DigiTalent.Infrastructure.Persistence.AppDbContext(options);
        
        var user = new User
        {
            Id = Guid.NewGuid(),
            Email = "valid@test.com",
            PasswordHash = "hash",
            Status = Statuses.User.Active,
            DisplayName = "Valid User",
            OrganizationId = Guid.NewGuid()
        };
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Verify("password", "hash")).Returns(true);

        var jwt = new Mock<IJwtTokenService>();
        var expiresAt = DateTimeOffset.UtcNow.AddHours(1);
        jwt.Setup(j => j.CreateToken(It.IsAny<User>(), It.IsAny<IEnumerable<string>>(), It.IsAny<Guid?>(), It.IsAny<Guid?>()))
            .Returns(new DigiTalent.Application.Common.Interfaces.JwtTokenResult
            {
                AccessToken = "token",
                RefreshToken = "refreshtoken",
                ExpiresAt = expiresAt,
                RefreshTokenExpiresAt = expiresAt.AddDays(7),
            });
        jwt.Setup(j => j.HashRefreshToken(It.IsAny<string>())).Returns("hashed_token");

        var useCase = new LoginUseCase(context, hasher.Object, jwt.Object);
        var input = new LoginUseCaseInput { Email = "valid@test.com", Password = "password" };

        var result = await useCase.ExecuteAsync(input);

        result.Should().NotBeNull();
        result.AccessToken.Should().Be("token");
        result.ExpiresAt.Should().Be(expiresAt);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task LoginLocksAccountAfterMaxFailedAttempts()
    {
        using var context = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(context);

        var org = await context.Organizations.FirstOrDefaultAsync();
        var orgId = org?.Id;

        var email = $"test_lock_{Guid.NewGuid():N}@test.com";
        var user = new User
        {
            Id = Guid.NewGuid(),
            Email = email,
            PasswordHash = "correct_hash",
            Status = Statuses.User.Active,
            DisplayName = "Locked Test User",
            FailedLoginCount = 4,
            OrganizationId = orgId
        };
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Verify("wrong_pwd", "correct_hash")).Returns(false);

        var jwt = new Mock<IJwtTokenService>();
        var useCase = new LoginUseCase(context, hasher.Object, jwt.Object);
        var input = new LoginUseCaseInput { Email = email, Password = "wrong_pwd" };

        var action = async () => await useCase.ExecuteAsync(input);
        await action.Should().ThrowAsync<UnauthorizedException>();

        var updated = await context.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == user.Id);
        updated!.LockedUntil.Should().NotBeNull();
        updated.LockedUntil.Should().BeAfter(DateTimeOffset.UtcNow);
    }
}
