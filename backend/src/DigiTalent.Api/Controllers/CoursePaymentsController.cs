using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CancelCoursePayment;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CreateCoursePayment;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.GetCoursePayment;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.GetCoursePaymentHistory;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// The organization pays for paid courses through payOS (spec docs/specs/2026-12-07-payos-course-checkout.md):
/// create a payment for the cart (payOS link + VietQR), read it (asks payOS while it waits), cancel it.
/// The courses open only once payOS confirms the money (webhook or this read).
/// </summary>
[ApiController]
[Route("api/v1/course-payments")]
public class CoursePaymentsController : ControllerBase
{
    // POST api/v1/course-payments
    [HttpPost]
    [HasPermission(Permissions.Learning.Create)]
    public async Task<ActionResult<ApiResponse<CoursePaymentDto>>> Create(
        [FromBody] CreateCoursePaymentUseCaseInput input,
        [FromServices] IUseCase<CreateCoursePaymentUseCaseInput, CoursePaymentDto> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<CoursePaymentDto>.Ok(result, result.Status == "PAID"
            ? "Đã mua khóa học cho doanh nghiệp."
            : "Đã tạo mã thanh toán payOS, chờ chuyển khoản."));
    }

    // GET api/v1/course-payments?status=PAID|PENDING|UNPAID&pageIndex=1&pageSize=10
    [HttpGet]
    [HasPermission(Permissions.Learning.Create)]
    public async Task<ActionResult<ApiResponse<CoursePaymentHistoryDto>>> History(
        [FromQuery] GetCoursePaymentHistoryUseCaseInput input,
        [FromServices] IUseCase<GetCoursePaymentHistoryUseCaseInput, CoursePaymentHistoryDto> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<CoursePaymentHistoryDto>.Ok(result));
    }

    // GET api/v1/course-payments/{id}
    [HttpGet("{id:guid}")]
    [HasPermission(Permissions.Learning.Create)]
    public async Task<ActionResult<ApiResponse<CoursePaymentDto>>> Get(
        Guid id,
        [FromServices] IUseCase<GetCoursePaymentUseCaseInput, CoursePaymentDto> useCase)
    {
        var result = await useCase.ExecuteAsync(new GetCoursePaymentUseCaseInput { Id = id });
        return Ok(ApiResponse<CoursePaymentDto>.Ok(result));
    }

    // POST api/v1/course-payments/{id}/cancel
    [HttpPost("{id:guid}/cancel")]
    [HasPermission(Permissions.Learning.Create)]
    public async Task<ActionResult<ApiResponse<CoursePaymentDto>>> Cancel(
        Guid id,
        [FromBody(EmptyBodyBehavior = Microsoft.AspNetCore.Mvc.ModelBinding.EmptyBodyBehavior.Allow)] CancelCoursePaymentUseCaseInput? input,
        [FromServices] IUseCase<CancelCoursePaymentUseCaseInput, CoursePaymentDto> useCase)
    {
        var request = input ?? new CancelCoursePaymentUseCaseInput();
        request.Id = id;
        var result = await useCase.ExecuteAsync(request);
        return Ok(ApiResponse<CoursePaymentDto>.Ok(result));
    }
}
