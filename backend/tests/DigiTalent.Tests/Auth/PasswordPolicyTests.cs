using System.Text.Json;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.UseCases.Organization.Invitations;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Auth;

public class PasswordPolicyTests
{
    [Fact]
    public void ExactlySeventyTwoBytes_IsValid() =>
        PasswordPolicy.HasValidLength(new string('a', 72)).Should().BeTrue();

    [Fact]
    public void SeventyThreeBytes_IsInvalid() =>
        PasswordPolicy.HasValidLength(new string('a', 73)).Should().BeFalse();

    [Fact]
    public void VietnameseAccents_CountBytes()
    {
        // 'ệ' is 3 bytes in UTF-8: 24 of them are exactly 72 bytes, 25 are 75.
        PasswordPolicy.HasValidLength(new string('ệ', 24)).Should().BeTrue();
        PasswordPolicy.HasValidLength(new string('ệ', 25)).Should().BeFalse();
    }

    [Fact]
    public void ThirtyAccentedCharacters_FailWithTheByteMessage()
    {
        var action = () => PasswordPolicy.EnsureValid(new string('ế', 30), "a@b.vn", "password");

        var error = action.Should().Throw<BadRequestException>().Which;
        error.Message.Should().Be(PasswordPolicy.LengthMessage);
        PasswordPolicy.LengthMessage.Should().Contain("72 byte");
    }

    [Theory]
    [InlineData("")]
    [InlineData("1234567")]
    [InlineData("aaaaaaa")]
    [InlineData("        ")]
    public void ShorterThanEightCharacters_OrBlank_IsInvalid(string password) =>
        PasswordPolicy.HasValidLength(password).Should().BeFalse();

    [Fact]
    public void Null_IsInvalid() => PasswordPolicy.HasValidLength(null).Should().BeFalse();

    [Fact]
    public void EightCharacters_IsValid() => PasswordPolicy.HasValidLength("abcd1234").Should().BeTrue();

    [Theory]
    [InlineData("PASSWORD")]
    [InlineData("  Password1 ")]
    [InlineData("MatKhau12345")]
    public void CommonPasswords_AreMatchedIgnoringCaseAndSpaces(string password) =>
        PasswordPolicy.IsCommon(password).Should().BeTrue();

    [Theory]
    [InlineData("aaaaaaaa")]
    [InlineData("  AaAaAaAa ")]
    [InlineData("11111111")]
    [InlineData("ếếếếếếếế")]
    public void OneCharacterRepeated_CountsAsCommon(string password) =>
        PasswordPolicy.IsCommon(password).Should().BeTrue();

    [Theory]
    [InlineData("aaaaaaab")]
    [InlineData("Kh0a-Hoc#Nang-Luc")]
    public void SeveralDifferentCharacters_AreNotCommonByRepetition(string password) =>
        PasswordPolicy.IsCommon(password).Should().BeFalse();

    [Fact]
    public void CommonList_LoadedFromSharedFile()
    {
        var entries = ReadList(Path.Combine(RepoRoot(), "backend", "src", "DigiTalent.Application", "Common", "common-passwords.json"));

        entries.Should().NotBeEmpty();
        entries.Should().OnlyContain(entry => entry == entry.ToLowerInvariant() && PasswordPolicy.IsCommon(entry));
    }

    [Fact]
    public void FrontendCopyOfTheList_IsTheSameAsTheBackendOne()
    {
        // Two copies exist because the Docker build context of the API only holds backend/src; this test keeps them equal.
        var backend = ReadList(Path.Combine(RepoRoot(), "backend", "src", "DigiTalent.Application", "Common", "common-passwords.json"));
        var frontend = ReadList(Path.Combine(RepoRoot(), "frontend", "src", "lib", "common-passwords.json"));

        frontend.Should().BeEquivalentTo(backend);
    }

    [Theory]
    [InlineData("Owner@Firm.vn")]
    [InlineData("  owner@firm.vn  ")]
    public void PasswordEqualToTheEmail_IsRejected(string password)
    {
        var action = () => PasswordPolicy.EnsureValid(password, "owner@firm.vn", "password");

        action.Should().Throw<BadRequestException>().Which.Message.Should().Be(PasswordPolicy.EmailMessage);
    }

    [Fact]
    public void EnsureValid_AcceptsAGoodPassword() =>
        PasswordPolicy.EnsureValid("Tr0ng-Mat-Khau!", "owner@firm.vn", "password");

    [Theory]
    [InlineData(72, true)]
    [InlineData(73, false)]
    public void InvitationActivation_UsesTheSameByteLimit(int length, bool valid)
    {
        var result = new ActivateInvitationUseCaseValidator().Validate(
            new ActivateInvitationUseCaseInput { Token = "t", Password = new string('x', length - 8) + "Ab1!Cd2@" });

        result.IsValid.Should().Be(valid);
    }

    private static IReadOnlyList<string> ReadList(string path) =>
        JsonSerializer.Deserialize<string[]>(File.ReadAllText(path))!;

    private static string RepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !(Directory.Exists(Path.Combine(dir.FullName, "backend")) && Directory.Exists(Path.Combine(dir.FullName, "frontend"))))
        {
            dir = dir.Parent;
        }

        return dir?.FullName ?? throw new InvalidOperationException("Không tìm thấy thư mục gốc của repository.");
    }
}
