using System.Threading.RateLimiting;

namespace DigiTalent.Api.Extensions;

/// <summary>
/// Giới hạn tần suất của các lệnh xác thực, tính theo địa chỉ IP của người gọi.
/// Địa chỉ thật được lấy từ X-Forwarded-For do nginx thêm (xem <see cref="ProxyHeaders"/>); không có bước đó
/// thì mọi người dùng đứng sau nginx cùng một địa chỉ và một người bấm nhiều là khóa cả hệ thống.
/// Đăng nhập sai nhiều lần với một tài khoản đã có bộ khóa riêng (LoginPolicy), nên không tính thêm theo email ở đây.
/// </summary>
public static class AuthRateLimitPolicies
{
    /// <summary>Đăng nhập, kiểm tra / đặt lại mật khẩu, xác minh email (người gọi chưa đăng nhập).</summary>
    public const string Login = "auth-login";

    /// <summary>Lệnh gửi email (quên mật khẩu, mã OTP): thưa hơn vì mỗi lần là một email thật.</summary>
    public const string Email = "auth-email";

    /// <summary>
    /// 30 lần một phút cho mỗi IP: đủ chậm để dò mật khẩu hàng loạt, đủ rộng cho một công ty có vài trăm người
    /// cùng đứng sau một địa chỉ mạng và vào làm bài cùng giờ. Từng tài khoản đã bị khóa riêng sau 5 lần sai.
    /// </summary>
    public const int LoginPermitLimit = 30;
    public const int EmailPermitLimit = 12;

    public static RateLimitPartition<string> PartitionFor(HttpContext context, int permitLimit) =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = permitLimit,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
            });
}
