using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// Đánh giá sau học — yêu cầu hỗ trợ (G5): người phụ trách nhiệm vụ nhờ R&amp;D / mentor soạn hoặc chấm bài (R22); R&amp;D (RD-02)
/// và mentor (MT-08..MT-10) nhận, làm xong, trả lại hoặc từ chối.
/// </summary>
[ApiController]
[Route("api/v1/post-assessments/support-requests")]
public class PostAssessmentSupportController : ControllerBase
{
    [HttpGet]
    [HasPermission(Permissions.PostAssessment.SupportRequest, Permissions.PostAssessment.SupportHandle)]
    public async Task<ActionResult<ApiResponse<List<SupportRequestDto>>>> List(
        [FromQuery] Guid? taskId, [FromServices] IUseCase<GetSupportRequestsUseCaseInput, List<SupportRequestDto>> useCase) =>
        Ok(ApiResponse<List<SupportRequestDto>>.Ok(await useCase.ExecuteAsync(new GetSupportRequestsUseCaseInput { TaskId = taskId })));

    // body { taskId, target: RND | MENTOR, wantsCompose, wantsGrading, message }
    [HttpPost]
    [HasPermission(Permissions.PostAssessment.SupportRequest)]
    public async Task<ActionResult<ApiResponse<SupportRequestDto>>> Create(
        [FromBody] CreateSupportRequestUseCaseInput input, [FromServices] IUseCase<CreateSupportRequestUseCaseInput, SupportRequestDto> useCase) =>
        Ok(ApiResponse<SupportRequestDto>.Ok(await useCase.ExecuteAsync(input), "Đã gửi yêu cầu hỗ trợ."));

    // body { note }
    [HttpPost("{requestId:guid}/cancel")]
    [HasPermission(Permissions.PostAssessment.SupportRequest)]
    public Task<ActionResult<ApiResponse<SupportRequestDto>>> Cancel(Guid requestId, [FromBody] CancelSupportRequestUseCaseInput? input,
        [FromServices] IUseCase<CancelSupportRequestUseCaseInput, SupportRequestDto> useCase) => Run(requestId, input, useCase, "Đã hủy yêu cầu.");

    [HttpPost("{requestId:guid}/accept")]
    [HasPermission(Permissions.PostAssessment.SupportHandle)]
    public Task<ActionResult<ApiResponse<SupportRequestDto>>> Accept(Guid requestId,
        [FromServices] IUseCase<AcceptSupportRequestUseCaseInput, SupportRequestDto> useCase) => Run<AcceptSupportRequestUseCaseInput>(requestId, null, useCase, "Đã nhận yêu cầu.");

    [HttpPost("{requestId:guid}/complete")]
    [HasPermission(Permissions.PostAssessment.SupportHandle)]
    public Task<ActionResult<ApiResponse<SupportRequestDto>>> Complete(Guid requestId, [FromBody] CompleteSupportRequestUseCaseInput? input,
        [FromServices] IUseCase<CompleteSupportRequestUseCaseInput, SupportRequestDto> useCase) => Run(requestId, input, useCase, "Đã báo xong.");

    [HttpPost("{requestId:guid}/return")]
    [HasPermission(Permissions.PostAssessment.SupportHandle)]
    public Task<ActionResult<ApiResponse<SupportRequestDto>>> Return(Guid requestId, [FromBody] ReturnSupportRequestUseCaseInput? input,
        [FromServices] IUseCase<ReturnSupportRequestUseCaseInput, SupportRequestDto> useCase) => Run(requestId, input, useCase, "Đã trả lại yêu cầu.");

    [HttpPost("{requestId:guid}/decline")]
    [HasPermission(Permissions.PostAssessment.SupportHandle)]
    public Task<ActionResult<ApiResponse<SupportRequestDto>>> Decline(Guid requestId, [FromBody] DeclineSupportRequestUseCaseInput? input,
        [FromServices] IUseCase<DeclineSupportRequestUseCaseInput, SupportRequestDto> useCase) => Run(requestId, input, useCase, "Đã từ chối yêu cầu.");

    private static async Task<ActionResult<ApiResponse<SupportRequestDto>>> Run<TInput>(Guid requestId, TInput? input,
        IUseCase<TInput, SupportRequestDto> useCase, string message)
        where TInput : ChangeSupportRequestUseCaseInput, new()
    {
        input ??= new TInput();
        input.RequestId = requestId;
        return new OkObjectResult(ApiResponse<SupportRequestDto>.Ok(await useCase.ExecuteAsync(input), message));
    }
}
