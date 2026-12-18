namespace DigiTalent.Api.Extensions;

/// <summary>
/// Header bảo mật mà chính API gửi, để không phụ thuộc nginx: ZAP báo thiếu <c>X-Content-Type-Options</c> khi gọi thẳng API.
/// Đăng ký bằng OnStarting nên có mặt cả trên trả lời lỗi do middleware phía trên ghi (401, 403, 500).
/// Các header cần biết miền (HSTS, CSP, Permissions-Policy) vẫn do nginx đặt: API không biết nó đứng sau HTTPS nào.
/// </summary>
public static class SecurityHeaders
{
    public static IApplicationBuilder UseApiSecurityHeaders(this IApplicationBuilder app) =>
        app.Use(async (context, next) =>
        {
            context.Response.OnStarting(() =>
            {
                context.Response.Headers["X-Content-Type-Options"] = "nosniff";
                return Task.CompletedTask;
            });
            await next(context);
        });
}
