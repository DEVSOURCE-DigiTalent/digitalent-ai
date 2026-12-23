using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.IndividualCommerce;
using Xunit;

namespace DigiTalent.Tests.IndividualCommerce;

// The individual sign-up follows the same rules as the other sign-ups: name 1 to 200, e-mail valid and at most 255,
// password by PasswordPolicy (8 characters, 72 bytes, not common, not the e-mail).
public sealed partial class IndividualCommerceServiceTests
{
    private static StartIndividualRegistrationRequest Registration(
        string fullName = "Nguyễn Văn A", string email = "valid.user@example.com", string password = "Mat-Khau-Rieng#2026") =>
        new(fullName, email, password, AcceptTerms: true, Intent: "TRIAL", Source: "pricing",
            PositionCode: null, TryOrientation: null, PlanSelection: null);

    [Theory]
    [MemberData(nameof(InvalidRegistrations))]
    public async Task StartRegistration_RejectsInvalidInput_WithTheFieldAndCode(
        string fullName, string email, string password, string field, string code)
    {
        using var fixture = new TestFixture();

        var error = await Assert.ThrowsAsync<BadRequestException>(() =>
            fixture.Service.StartRegistrationAsync(Registration(fullName, email, password)));

        Assert.Contains(error.Errors, e => e.Field == field && e.Code == code);
        Assert.Empty(fixture.Db.IndividualRegistrations);
        Assert.Empty(fixture.CapturingEmail.SentVerificationEmails);
    }

    public static IEnumerable<object[]> InvalidRegistrations()
    {
        const string name = "Nguyễn Văn A";
        const string mail = "valid.user@example.com";
        const string pass = "Mat-Khau-Rieng#2026";
        yield return [new string('a', 201), mail, pass, "fullName", "TOO_LONG"];
        yield return ["   ", mail, pass, "fullName", "REQUIRED"];
        yield return [name, new string('a', 251) + "@b.vn", pass, "email", "EMAIL_TOO_LONG"];
        yield return [name, "a@b", pass, "email", "INVALID_EMAIL"];
        yield return [name, "a b@c.vn", pass, "email", "INVALID_EMAIL"];
        yield return [name, "<a@c.vn>", pass, "email", "INVALID_EMAIL"];
        yield return [name, mail, "12345678", "password", "PASSWORD_TOO_COMMON"];
        yield return [name, mail, new string('a', 73), "password", "PASSWORD_TOO_LONG"];
        yield return [name, mail, new string('ế', 30), "password", "PASSWORD_TOO_LONG"];
        yield return [name, mail, "short1!", "password", "PASSWORD_TOO_SHORT"];
        yield return [name, mail, "Valid.User@Example.com", "password", "PASSWORD_SAME_AS_EMAIL"];
    }

    [Fact]
    public async Task StartRegistration_AcceptsTheLongestNameAndAnAccentedPasswordWithinTheByteLimit()
    {
        using var fixture = new TestFixture();

        var response = await fixture.Service.StartRegistrationAsync(
            Registration(fullName: new string('a', 200), password: new string('ệ', 23) + "abc"));

        Assert.Equal("verification_pending", response.State);
    }
}
