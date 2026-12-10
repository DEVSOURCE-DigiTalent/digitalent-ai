using DigiTalent.Application.Common;
using DigiTalent.Application.UseCases.Organization.Invitations;
using DigiTalent.Application.UseCases.TrialProgram;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Auth;

/// <summary>
/// One password rule for every form (Report 3 BR-06): 8 characters to 72 bytes in UTF-8, not a common password.
/// 72 bytes is all BCrypt reads, so a longer password is refused instead of being cut without a word.
/// </summary>
public class PasswordPolicyTests
{
    [Theory]
    [InlineData(7, false)]
    [InlineData(8, true)]
    [InlineData(72, true)]
    [InlineData(73, false)]
    [InlineData(128, false)]
    public void Ascii_passwords_are_measured_in_bytes(int length, bool valid) =>
        PasswordPolicy.HasValidLength(new string('a', length)).Should().Be(valid);

    [Fact]
    public void A_vietnamese_password_counts_the_bytes_of_its_marked_letters()
    {
        var marked = string.Concat(Enumerable.Repeat("ộ", 25)); // 25 characters, 3 bytes each = 75 bytes
        marked.Length.Should().Be(25);
        PasswordPolicy.IsTooLong(marked).Should().BeTrue();
        PasswordPolicy.HasValidLength(marked).Should().BeFalse();
        PasswordPolicy.HasValidLength(string.Concat(Enumerable.Repeat("ộ", 24))).Should().BeTrue(); // 72 bytes
    }

    [Fact]
    public void Invitation_and_mentor_forms_use_the_same_limit()
    {
        var tooLong = new string('a', 73);
        new ActivateInvitationUseCaseValidator().Validate(new ActivateInvitationUseCaseInput { Token = "t", Password = tooLong })
            .Errors.Should().Contain(e => e.ErrorMessage == PasswordPolicy.LengthMessage);
        new CreateMentorUseCaseValidator().Validate(new CreateMentorUseCaseInput { FullName = "Mentor", Email = "m@example.test", Password = tooLong })
            .Errors.Should().Contain(e => e.ErrorMessage == PasswordPolicy.LengthMessage);
        new CreateMentorUseCaseValidator().Validate(new CreateMentorUseCaseInput { FullName = "Mentor", Email = "m@example.test", Password = new string('a', 72) })
            .IsValid.Should().BeTrue();
    }
}
