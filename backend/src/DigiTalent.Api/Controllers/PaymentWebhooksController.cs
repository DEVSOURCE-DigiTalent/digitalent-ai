using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.HandlePayOSWebhook;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

[ApiController]
[Route("api/v1/payment-webhooks")]
public class PaymentWebhooksController : ControllerBase
{
    /// <summary>
    /// Webhook của cổng payOS (công khai, không đăng nhập: chữ ký HMAC-SHA256 trên object "data" là bằng chứng).
    /// Giao dịch mua khóa học của doanh nghiệp → mở khóa; đơn gói cá nhân → kích hoạt gói; mã lạ → 200 (payOS gọi thử
    /// khi xác nhận URL webhook). Chữ ký sai / body hỏng → 400, không đổi gì.
    /// </summary>
    [HttpPost("payos")]
    public async Task<IActionResult> HandlePayosWebhook(
        [FromServices] IUseCase<HandlePayOSWebhookUseCaseInput, HandlePayOSWebhookUseCaseOutput> useCase,
        CancellationToken cancellationToken)
    {
        string rawBody;
        using (var reader = new StreamReader(Request.Body))
        {
            rawBody = await reader.ReadToEndAsync(cancellationToken);
        }

        if (string.IsNullOrWhiteSpace(rawBody))
        {
            return BadRequest(ApiResponse<object?>.Fail("Empty payload."));
        }

        var result = await useCase.ExecuteAsync(new HandlePayOSWebhookUseCaseInput { RawBody = rawBody });
        return result.Accepted
            ? Ok(ApiResponse<object?>.Ok(null, result.Message))
            : BadRequest(ApiResponse<object?>.Fail(result.Message));
    }
}
