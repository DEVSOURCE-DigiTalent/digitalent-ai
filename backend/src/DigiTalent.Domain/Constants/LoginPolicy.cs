namespace DigiTalent.Domain.Constants;

/// <summary>
/// Chính sách khóa tài khoản (doc 15, MSG02): sai mật khẩu 5 lần liên tiếp → khóa 15 phút.
/// </summary>
public static class LoginPolicy
{
    public const int MaxFailedAttempts = 5;
    public const int LockoutMinutes = 15;

    /// <summary>
    /// Tài khoản còn nhận việc được: đang hoạt động, hoặc chỉ bị khóa tạm vì sai mật khẩu. Tài khoản bị quản trị nền tảng
    /// khóa (LOCKED không có hạn) hay INACTIVE thì không: người đó không đăng nhập được cho tới khi có người mở khóa.
    /// </summary>
    public static bool CanSignIn(string userStatus, DateTimeOffset? lockedUntil) =>
        userStatus == Statuses.User.Active || (userStatus == Statuses.User.Locked && lockedUntil != null);
}
