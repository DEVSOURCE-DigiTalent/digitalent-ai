using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Api.Extensions;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Auth;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace DigiTalent.Api.Controllers;

[ApiController]
[Route("api/v1/auth")]
public class AuthController : ControllerBase
{
    // POST api/v1/auth/login — không gắn [HasPermission] vì chưa đăng nhập thì mới cần login
    [HttpPost("login")]
    [EnableRateLimiting(AuthRateLimitPolicies.Login)]
    public async Task<ActionResult<ApiResponse<LoginUseCaseOutput>>> Login(
        [FromBody] LoginUseCaseInput input,
        [FromServices] IUseCase<LoginUseCaseInput, LoginUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<LoginUseCaseOutput>.Ok(result, "Login successful."));
    }

    // POST api/v1/auth/refresh — cấp lại AccessToken bằng RefreshToken khi token cũ hết hạn
    [HttpPost("refresh")]
    public async Task<ActionResult<ApiResponse<RefreshTokenUseCaseOutput>>> Refresh(
        [FromBody] RefreshTokenUseCaseInput input,
        [FromServices] IUseCase<RefreshTokenUseCaseInput, RefreshTokenUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<RefreshTokenUseCaseOutput>.Ok(result, "Token refreshed successfully."));
    }

    // GET api/v1/auth/me — thông tin user đang đăng nhập + roles + permissions
    [HttpGet("me")]
    [HasPermission(Permissions.Account.ViewOwn)]
    public async Task<ActionResult<ApiResponse<GetCurrentUserUseCaseOutput>>> GetCurrentUser(
        [FromServices] IUseCase<GetCurrentUserUseCaseInput, GetCurrentUserUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(new GetCurrentUserUseCaseInput());
        return Ok(ApiResponse<GetCurrentUserUseCaseOutput>.Ok(result));
    }

    // POST api/v1/auth/logout
    [HttpPost("logout")]
    public async Task<ActionResult<ApiResponse<object?>>> Logout(
        [FromBody] LogoutUseCaseInput input,
        [FromServices] IUseCase<LogoutUseCaseInput, bool> useCase)
    {
        await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<object?>.Ok(null, "Logged out."));
    }

    // POST api/v1/auth/forgot-password
    [HttpPost("forgot-password")]
    [EnableRateLimiting(AuthRateLimitPolicies.Email)]
    public async Task<ActionResult<ApiResponse<ForgotPasswordOutput>>> ForgotPassword(
        [FromBody] ForgotPasswordInput input,
        [FromServices] IUseCase<ForgotPasswordInput, ForgotPasswordOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<ForgotPasswordOutput>.Ok(result, "Nếu email này có tài khoản trên hệ thống, chúng tôi đã gửi liên kết đặt lại mật khẩu."));
    }

    // GET api/v1/auth/reset-password/validate?token=...
    [HttpGet("reset-password/validate")]
    [EnableRateLimiting(AuthRateLimitPolicies.Login)]
    public async Task<ActionResult<ApiResponse<bool>>> ValidateResetToken(
        [FromQuery] string token,
        [FromServices] IUseCase<ValidateResetTokenInput, bool> useCase)
    {
        var result = await useCase.ExecuteAsync(new ValidateResetTokenInput { Token = token });
        return Ok(ApiResponse<bool>.Ok(result, "Token hợp lệ."));
    }

    // POST api/v1/auth/reset-password
    [HttpPost("reset-password")]
    [EnableRateLimiting(AuthRateLimitPolicies.Login)]
    public async Task<ActionResult<ApiResponse<bool>>> ResetPassword(
        [FromBody] ResetPasswordInput input,
        [FromServices] IUseCase<ResetPasswordInput, bool> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<bool>.Ok(result, "Đã đặt lại mật khẩu thành công."));
    }

    // POST api/v1/auth/verify-email
    [HttpPost("verify-email")]
    [EnableRateLimiting(AuthRateLimitPolicies.Login)]
    public async Task<ActionResult<ApiResponse<bool>>> VerifyEmail(
        [FromBody] VerifyEmailInput input,
        [FromServices] IUseCase<VerifyEmailInput, bool> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<bool>.Ok(result, "Đã xác minh email thành công."));
    }

    // POST api/v1/auth/send-email-verification — Gửi OTP 6 số cho Business Owner mới đăng ký
    [HttpPost("send-email-verification")]
    [EnableRateLimiting(AuthRateLimitPolicies.Email)]
    public async Task<ActionResult<ApiResponse<SendEmailVerificationOutput>>> SendEmailVerification(
        [FromBody] SendEmailVerificationInput input,
        [FromServices] IUseCase<SendEmailVerificationInput, SendEmailVerificationOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<SendEmailVerificationOutput>.Ok(result, "Mã OTP đã được gửi. Kiểm tra hộp thư của bạn."));
    }

    // POST api/v1/auth/verify-business-email — Xác minh OTP để kích hoạt tài khoản Business Owner
    [HttpPost("verify-business-email")]
    [EnableRateLimiting(AuthRateLimitPolicies.Email)]
    public async Task<ActionResult<ApiResponse<VerifyBusinessEmailOutput>>> VerifyBusinessEmail(
        [FromBody] VerifyBusinessEmailInput input,
        [FromServices] IUseCase<VerifyBusinessEmailInput, VerifyBusinessEmailOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<VerifyBusinessEmailOutput>.Ok(result, "Tài khoản đã được xác minh thành công."));
    }
}
