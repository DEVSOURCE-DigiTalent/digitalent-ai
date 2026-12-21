using System.Security.Cryptography;
using System.Text;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Infrastructure.Auth;

namespace DigiTalent.Infrastructure.Content;

/// <summary>
/// HMAC-SHA256 links with a key derived from the JWT key under its own purpose (never interchangeable with a token, a
/// recording link or a course asset link). 6 hours, rounded to the hour so the browser can reuse what it downloaded.
/// </summary>
public sealed class AssessmentFileUrlSigner : IAssessmentFileUrlSigner
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromHours(6);

    private readonly byte[] _key;
    private readonly TimeProvider _clock;

    public AssessmentFileUrlSigner(JwtSettings jwt, TimeProvider clock)
    {
        _key = SHA256.HashData(Encoding.UTF8.GetBytes("post-assessment-files:" + jwt.SigningKey));
        _clock = clock;
    }

    public string ContentPath(Guid fileId)
    {
        var now = _clock.GetUtcNow();
        var expires = new DateTimeOffset(now.Year, now.Month, now.Day, now.Hour, 0, 0, TimeSpan.Zero).Add(Lifetime).ToUnixTimeSeconds();
        return $"post-assessments/files/{fileId}/content?exp={expires}&sig={Sign(fileId, expires)}";
    }

    public bool IsValid(Guid fileId, long expiresAtUnixSeconds, string? signature)
    {
        if (string.IsNullOrEmpty(signature) || expiresAtUnixSeconds < _clock.GetUtcNow().ToUnixTimeSeconds())
        {
            return false;
        }
        var expected = Encoding.ASCII.GetBytes(Sign(fileId, expiresAtUnixSeconds));
        return CryptographicOperations.FixedTimeEquals(expected, Encoding.ASCII.GetBytes(signature));
    }

    private string Sign(Guid fileId, long expires)
    {
        var mac = HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes($"{fileId:N}.{expires}"));
        return Convert.ToHexString(mac).ToLowerInvariant();
    }
}
