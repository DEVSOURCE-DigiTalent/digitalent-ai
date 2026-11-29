namespace DigiTalent.Application.Common;

/// <summary>
/// Rules for a password a user picks on an invitation, a reset link or the security page: 8–128 characters and not
/// a well-known password. The enterprise trial sign-up keeps its own 8–72 range (TrialService).
/// </summary>
public static class PasswordPolicy
{
    public const int MinLength = 8;
    public const int MaxLength = 128;

    public const string LengthMessage = "Mật khẩu phải từ 8 đến 128 ký tự.";
    public const string CommonMessage = "Mật khẩu quá phổ biến, vui lòng chọn mật khẩu an toàn hơn.";

    private static readonly HashSet<string> CommonPasswords = new(StringComparer.OrdinalIgnoreCase)
    {
        "12345678", "123456789", "1234567890", "123456789012",
        "password", "password1", "password12", "password1234", "password@123",
        "qwertyui", "qwerty123456", "admin@123456", "11111111", "00000000",
        "matkhau1", "matkhau12345", "123456789abc",
    };

    public static bool HasValidLength(string? password) =>
        password is { Length: >= MinLength and <= MaxLength };

    public static bool IsCommon(string? password) =>
        password != null && CommonPasswords.Contains(password.Trim());
}
