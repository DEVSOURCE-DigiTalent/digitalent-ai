using DigiTalent.Application;
using DigiTalent.Application.UseCases.Auth;
using FluentAssertions;
using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace DigiTalent.Tests.Auth;

/// <summary>Bounds on what an anonymous caller may send to the auth endpoints (spec D.11).</summary>
public class AuthValidatorsTests
{
    private static string Email(int length) => new string('a', length - "@b.vn".Length) + "@b.vn";

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void ForgotPassword_EmptyEmail_Fails(string email) =>
        new ForgotPasswordUseCaseValidator().Validate(new ForgotPasswordInput { Email = email }).IsValid.Should().BeFalse();

    [Theory]
    [InlineData("not-an-email")]
    [InlineData("a@")]
    public void ForgotPassword_BadEmail_Fails(string email) =>
        new ForgotPasswordUseCaseValidator().Validate(new ForgotPasswordInput { Email = email }).IsValid.Should().BeFalse();

    [Fact]
    public void ForgotPassword_Over255_Fails() =>
        new ForgotPasswordUseCaseValidator().Validate(new ForgotPasswordInput { Email = Email(256) }).IsValid.Should().BeFalse();

    [Fact]
    public void ForgotPassword_255_And_NormalEmail_Pass()
    {
        var validator = new ForgotPasswordUseCaseValidator();

        validator.Validate(new ForgotPasswordInput { Email = Email(255) }).IsValid.Should().BeTrue();
        validator.Validate(new ForgotPasswordInput { Email = "nguoi.dung@congty.vn" }).IsValid.Should().BeTrue();
    }

    [Fact]
    public void Login_PasswordOver256_Fails() =>
        new LoginUseCaseValidator().Validate(new LoginUseCaseInput { Email = "a@b.vn", Password = new string('x', 257) })
            .IsValid.Should().BeFalse();

    [Fact]
    public void Login_Password256_And_Email255_Pass() =>
        new LoginUseCaseValidator().Validate(new LoginUseCaseInput { Email = Email(255), Password = new string('x', 256) })
            .IsValid.Should().BeTrue();

    [Fact]
    public void Login_EmailOver255_Fails() =>
        new LoginUseCaseValidator().Validate(new LoginUseCaseInput { Email = Email(256), Password = "x" })
            .IsValid.Should().BeFalse();

    [Fact]
    public void Refresh_TokenOver512_Fails()
    {
        var validator = new RefreshTokenUseCaseValidator();

        validator.Validate(new RefreshTokenUseCaseInput { RefreshToken = new string('t', 513) }).IsValid.Should().BeFalse();
        validator.Validate(new RefreshTokenUseCaseInput { RefreshToken = new string('t', 512) }).IsValid.Should().BeTrue();
    }

    [Fact]
    public void Logout_TokenOver512_Fails()
    {
        var validator = new LogoutUseCaseValidator();

        validator.Validate(new LogoutUseCaseInput { RefreshToken = new string('t', 513) }).IsValid.Should().BeFalse();
        validator.Validate(new LogoutUseCaseInput { RefreshToken = new string('t', 512) }).IsValid.Should().BeTrue();
    }

    [Fact]
    public void ForgotPassword_ValidatorIsRegisteredForTheUseCasePipeline()
    {
        // Validators come from an assembly scan; the decorator runs whatever IValidator<TInput> the container returns.
        using var provider = new ServiceCollection().AddApplication().BuildServiceProvider();

        var validator = provider.GetRequiredService<IValidator<ForgotPasswordInput>>();

        validator.Should().BeOfType<ForgotPasswordUseCaseValidator>();
        validator.Validate(new ForgotPasswordInput { Email = "" }).IsValid.Should().BeFalse();
    }
}
