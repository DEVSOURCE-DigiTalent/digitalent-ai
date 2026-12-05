using DigiTalent.Infrastructure.Auth;
using DigiTalent.Infrastructure.Content;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Pulse;

/// <summary>
/// IT-15: the link that plays an exam recording is signed for one recording and expires. The happy path (chunks →
/// storage → signed link → content) is in <see cref="PulseEmployeeFlowTests"/>; these cover what it does not.
/// </summary>
[Trait("Category", "Unit")]
[Trait("Case", "IT-15")]
public class ProctoringRecordingUrlSignerTests
{
    private const string SigningKey = "it15-signing-key-0123456789abcdef0123";
    private static readonly DateTimeOffset Now = new(2026, 12, 6, 9, 41, 0, TimeSpan.Zero);

    [Fact]
    public void ContentPath_AnyMinuteOfTheHour_ExpiresSixHoursAfterTheStartOfThatHour()
    {
        // Arrange
        var signer = Signer(Now);

        // Act
        var (_, expires, _) = Parse(signer.ContentPath(Guid.NewGuid()));

        // Assert
        expires.Should().Be(new DateTimeOffset(2026, 12, 6, 15, 0, 0, TimeSpan.Zero).ToUnixTimeSeconds());
    }

    [Fact]
    public void IsValid_LinkJustIssued_IsAccepted()
    {
        // Arrange
        var signer = Signer(Now);
        var (id, expires, signature) = Parse(signer.ContentPath(Guid.NewGuid()));

        // Act
        var valid = signer.IsValid(id, expires, signature);

        // Assert
        valid.Should().BeTrue();
    }

    [Fact]
    public void IsValid_AfterTheLinkExpired_IsRefused()
    {
        // Arrange
        var (id, expires, signature) = Parse(Signer(Now).ContentPath(Guid.NewGuid()));
        var later = Signer(Now.AddHours(6));

        // Act
        var valid = later.IsValid(id, expires, signature);

        // Assert
        valid.Should().BeFalse();
    }

    [Fact]
    public void IsValid_ExpiryPushedLaterByHand_IsRefused()
    {
        // Arrange
        var signer = Signer(Now);
        var (id, expires, signature) = Parse(signer.ContentPath(Guid.NewGuid()));

        // Act
        var valid = signer.IsValid(id, expires + 86_400, signature);

        // Assert
        valid.Should().BeFalse();
    }

    [Fact]
    public void IsValid_SignatureOfAnotherRecording_IsRefused()
    {
        // Arrange
        var signer = Signer(Now);
        var (_, expires, signature) = Parse(signer.ContentPath(Guid.NewGuid()));

        // Act
        var valid = signer.IsValid(Guid.NewGuid(), expires, signature);

        // Assert
        valid.Should().BeFalse();
    }

    [Fact]
    public void IsValid_LinkSignedWithAnotherKey_IsRefused()
    {
        // Arrange
        var other = new ProctoringRecordingUrlSigner(new JwtSettings { SigningKey = "another-deployment-key-0123456789ab" }, new FixedClock(Now));
        var (id, expires, signature) = Parse(other.ContentPath(Guid.NewGuid()));

        // Act
        var valid = Signer(Now).IsValid(id, expires, signature);

        // Assert
        valid.Should().BeFalse();
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public void IsValid_MissingSignature_IsRefused(string? signature)
    {
        // Arrange
        var signer = Signer(Now);
        var (id, expires, _) = Parse(signer.ContentPath(Guid.NewGuid()));

        // Act
        var valid = signer.IsValid(id, expires, signature);

        // Assert
        valid.Should().BeFalse();
    }

    private static ProctoringRecordingUrlSigner Signer(DateTimeOffset now) =>
        new(new JwtSettings { SigningKey = SigningKey }, new FixedClock(now));

    /// <summary>"pulse/recordings/{id}/content?exp=…&amp;sig=…" → its three parts.</summary>
    private static (Guid Id, long Expires, string Signature) Parse(string path)
    {
        var parts = path.Split('?');
        var query = parts[1].Split('&').Select(p => p.Split('=')).ToDictionary(p => p[0], p => p[1]);
        return (Guid.Parse(parts[0].Split('/')[2]), long.Parse(query["exp"]), query["sig"]);
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
