using System.Text;

namespace DigiTalent.Application.Common;

/// <summary>
/// One rule for every password a user picks — trial sign-up, invitation, reset link, security page, mentor account:
/// at least 8 characters, at most 72 bytes in UTF-8, and not a well-known password. 72 bytes is all BCrypt reads: a
/// longer password would be cut without a word, so it is refused instead. A letter with a Vietnamese mark takes 2–3
/// bytes, so the limit is on bytes, not characters.
/// </summary>
public static class PasswordPolicy
{
    public const int MinLength = 8;
    public const int MaxBytes = 72;

    public const string LengthMessage = "Mật khẩu cần từ 8 ký tự và tối đa 72 byte (chữ có dấu chiếm 2–3 byte).";
    public const string CommonMessage = "Mật khẩu quá phổ biến, vui lòng chọn mật khẩu an toàn hơn.";

    private static readonly HashSet<string> CommonPasswords = new(StringComparer.OrdinalIgnoreCase)
    {
        "12345678", "123456789", "1234567890", "123456789012",
        "password", "password1", "password12", "password1234", "password@123",
        "qwertyui", "qwerty123456", "admin@123456", "11111111", "00000000",
        "matkhau1", "matkhau12345", "123456789abc",
    };

    public static bool HasValidLength(string? password) =>
        password is { Length: >= MinLength } && !IsTooLong(password);

    /// <summary>More than <see cref="MaxBytes"/> bytes in UTF-8.</summary>
    public static bool IsTooLong(string? password) =>
        password != null && Encoding.UTF8.GetByteCount(password) > MaxBytes;

    public static bool IsCommon(string? password) =>
        password != null && CommonPasswords.Contains(password.Trim());
}
