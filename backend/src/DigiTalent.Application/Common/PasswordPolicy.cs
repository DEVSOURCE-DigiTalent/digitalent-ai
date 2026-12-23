using System.Text;
using System.Text.Json;
using DigiTalent.Application.Common.Exceptions;

namespace DigiTalent.Application.Common;

/// <summary>
/// Luật mật khẩu duy nhất của nền tảng, dùng ở lời mời, đặt lại, đổi mật khẩu, đăng ký doanh nghiệp dùng thử
/// và đăng ký cá nhân: ít nhất 8 ký tự, tối đa 72 BYTE UTF-8, không phải mật khẩu quá phổ biến hay chỉ lặp một ký tự
/// ("aaaaaaaa"), không trùng email.
/// Giới hạn tính theo byte vì BCrypt chỉ đọc 72 byte đầu: chữ có dấu chiếm 2 đến 3 byte, một mật khẩu 30 chữ "ế"
/// dài 90 byte và 18 ký tự cuối sẽ không được kiểm tra khi đăng nhập. Đăng nhập không áp luật này.
/// Danh sách mật khẩu phổ biến nằm ở <c>common-passwords.json</c> (nhúng vào assembly); bản sao của frontend ở
/// <c>frontend/src/lib/common-passwords.json</c> và một test giữ hai bản bằng nhau.
/// </summary>
public static class PasswordPolicy
{
    public const int MinLength = 8;
    public const int MaxBytes = 72;

    public const string LengthMessage = "Mật khẩu phải từ 8 ký tự và không quá 72 byte; chữ có dấu chiếm nhiều byte hơn.";
    public const string CommonMessage = "Mật khẩu quá phổ biến, vui lòng chọn mật khẩu an toàn hơn.";
    public const string EmailMessage = "Mật khẩu không được trùng với email.";

    private static readonly Lazy<HashSet<string>> CommonPasswords = new(LoadCommonPasswords);

    /// <summary>Ít nhất <see cref="MinLength"/> ký tự (không tính khoảng trắng đầu cuối) và nhiều nhất <see cref="MaxBytes"/> byte UTF-8.</summary>
    public static bool HasValidLength(string? password) =>
        password != null
        && password.Trim().Length >= MinLength
        && Encoding.UTF8.GetByteCount(password) <= MaxBytes;

    /// <summary>Có trong danh sách mật khẩu phổ biến, hoặc chỉ là một ký tự lặp lại (không phân biệt hoa thường).</summary>
    public static bool IsCommon(string? password)
    {
        if (password == null) return false;
        var trimmed = password.Trim();
        return CommonPasswords.Value.Contains(trimmed) || IsOneRepeatedCharacter(trimmed);
    }

    private static bool IsOneRepeatedCharacter(string trimmed)
    {
        var lower = trimmed.ToLowerInvariant();
        return lower.Length > 0 && lower.All(c => c == lower[0]);
    }

    public static bool IsSameAsEmail(string? password, string? email) =>
        !string.IsNullOrWhiteSpace(password) && !string.IsNullOrWhiteSpace(email)
        && string.Equals(password.Trim(), email.Trim(), StringComparison.OrdinalIgnoreCase);

    /// <summary>Ném 400 kèm mã lỗi theo trường nếu mật khẩu vi phạm luật. <paramref name="email"/> null thì bỏ qua luật "không trùng email".</summary>
    public static void EnsureValid(string? password, string? email, string field)
    {
        if (!HasValidLength(password))
        {
            var tooLong = password != null && Encoding.UTF8.GetByteCount(password) > MaxBytes;
            throw new BadRequestException(LengthMessage, field, tooLong ? "PASSWORD_TOO_LONG" : "PASSWORD_TOO_SHORT");
        }

        if (IsCommon(password))
        {
            throw new BadRequestException(CommonMessage, field, "PASSWORD_TOO_COMMON");
        }

        if (IsSameAsEmail(password, email))
        {
            throw new BadRequestException(EmailMessage, field, "PASSWORD_SAME_AS_EMAIL");
        }
    }

    private static HashSet<string> LoadCommonPasswords()
    {
        using var stream = typeof(PasswordPolicy).Assembly.GetManifestResourceStream("common-passwords.json")
            ?? throw new InvalidOperationException("Thiếu tài nguyên nhúng common-passwords.json.");
        var entries = JsonSerializer.Deserialize<string[]>(stream) ?? [];
        return new HashSet<string>(entries, StringComparer.OrdinalIgnoreCase);
    }
}
