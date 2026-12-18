using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>PA-20 "Hỗ trợ đánh giá": Platform Admin phân công mentor cho yêu cầu của doanh nghiệp (R23) hoặc từ chối.</summary>
[ApiController]
[Route("api/v1/platform/assessment-support")]
[HasPermission(Permissions.Platform.AssessmentSupportManage)]
public class PlatformAssessmentSupportController : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ApiResponse<GetPlatformSupportRequestsUseCaseOutput>>> List(
        [FromQuery] string? status,
        [FromServices] IUseCase<GetPlatformSupportRequestsUseCaseInput, GetPlatformSupportRequestsUseCaseOutput> useCase) =>
        Ok(ApiResponse<GetPlatformSupportRequestsUseCaseOutput>.Ok(await useCase.ExecuteAsync(
            new GetPlatformSupportRequestsUseCaseInput { Status = status })));

    // body { mentorUserId }
    [HttpPut("{requestId:guid}/mentor")]
    public async Task<ActionResult<ApiResponse<SupportRequestDto>>> AssignMentor(
        Guid requestId, [FromBody] AssignSupportMentorUseCaseInput input,
        [FromServices] IUseCase<AssignSupportMentorUseCaseInput, SupportRequestDto> useCase)
    {
        input.RequestId = requestId;
        return Ok(ApiResponse<SupportRequestDto>.Ok(await useCase.ExecuteAsync(input), "Đã phân công mentor."));
    }

    // body { note }
    [HttpPost("{requestId:guid}/decline")]
    public async Task<ActionResult<ApiResponse<SupportRequestDto>>> Decline(
        Guid requestId, [FromBody] DeclinePlatformSupportRequestUseCaseInput? input,
        [FromServices] IUseCase<DeclinePlatformSupportRequestUseCaseInput, SupportRequestDto> useCase)
    {
        input ??= new DeclinePlatformSupportRequestUseCaseInput();
        input.RequestId = requestId;
        return Ok(ApiResponse<SupportRequestDto>.Ok(await useCase.ExecuteAsync(input), "Đã từ chối yêu cầu."));
    }
}
