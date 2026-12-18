using System.Text.Json;
using DigiTalent.Api.Middlewares;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Account;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Auth;

/// <summary>
/// The change password form (frontend <c>ChangePasswordCard</c>) places each error under its field from the
/// <c>field</c> and the machine code in <c>message</c> of the first entry of <c>errors</c>. These tests run the
/// real use case through the real exception middleware, so a renamed code or a moved field turns them red.
/// </summary>
public sealed class ChangePasswordErrorContractTests
{
    private const string Email = "nv@example.test";
    private const string Current = "BanDau@2026";

    [Theory]
    [InlineData("NotTheStoredOne@1", "AnotherNew@2026", "currentPassword", "WRONG_CURRENT_PASSWORD")]
    [InlineData(Current, Current, "newPassword", "PASSWORD_REUSED")]
    [InlineData(Current, "Ngan@1", "newPassword", "PASSWORD_TOO_SHORT")]
    [InlineData(Current, "12345678", "newPassword", "PASSWORD_TOO_COMMON")]
    [InlineData(Current, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "newPassword", "PASSWORD_TOO_LONG")]
    [InlineData(Current, Email, "newPassword", "PASSWORD_SAME_AS_EMAIL")]
    public async Task A_refused_change_answers_400_with_the_field_and_the_code_the_form_maps(
        string typedCurrent, string newPassword, string field, string code)
    {
        var (status, body) = await RunAsync(typedCurrent, newPassword);

        status.Should().Be(400);
        using var json = JsonDocument.Parse(body);
        json.RootElement.GetProperty("success").GetBoolean().Should().BeFalse();
        var first = json.RootElement.GetProperty("errors")[0];
        first.GetProperty("field").GetString().Should().Be(field);
        first.GetProperty("message").GetString().Should().Be(code);
    }

    [Fact]
    public async Task An_accepted_change_answers_without_an_error()
    {
        var (status, _) = await RunAsync(Current, "Khac@2026-Moi");

        status.Should().Be(200);
    }

    private static async Task<(int Status, string Body)> RunAsync(string currentPassword, string newPassword)
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var user = new User { Email = Email, DisplayName = "NV", PasswordHash = "old-hash", Status = Statuses.User.Active };
        db.Users.Add(user);
        await db.SaveChangesAsync();

        var currentUser = new Mock<ICurrentUser>();
        currentUser.SetupGet(c => c.UserId).Returns(user.Id);
        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Verify(It.IsAny<string>(), "old-hash")).Returns<string, string>((plain, _) => plain == Current);
        hasher.Setup(h => h.Hash(It.IsAny<string>())).Returns("new-hash");
        var jwt = new Mock<IJwtTokenService>();
        var useCase = new ChangePasswordUseCase(db, currentUser.Object, hasher.Object, jwt.Object);

        var middleware = new ExceptionHandlingMiddleware(async _ =>
            await useCase.ExecuteAsync(new() { CurrentPassword = currentPassword, NewPassword = newPassword }),
            NullLogger<ExceptionHandlingMiddleware>.Instance);
        var context = new DefaultHttpContext();
        context.Response.Body = new MemoryStream();

        await middleware.InvokeAsync(context);

        context.Response.Body.Position = 0;
        return (context.Response.StatusCode, await new StreamReader(context.Response.Body).ReadToEndAsync());
    }
}
