using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>Đánh giá sau học — nhiệm vụ của trưởng phòng (MG-15, MG-17) và của chủ doanh nghiệp (OW-52).</summary>
[ApiController]
[Route("api/v1/post-assessments/tasks")]
public class PostAssessmentTasksController : ControllerBase
{
    [HttpGet("mine")]
    [HasPermission(Permissions.PostAssessment.TaskManage)]
    public async Task<ActionResult<ApiResponse<List<PostAssessmentMyTaskDto>>>> GetMine(
        [FromServices] IUseCase<GetMyPostAssessmentTasksUseCaseInput, List<PostAssessmentMyTaskDto>> useCase)
    {
        return Ok(ApiResponse<List<PostAssessmentMyTaskDto>>.Ok(await useCase.ExecuteAsync(new GetMyPostAssessmentTasksUseCaseInput())));
    }

    [HttpGet("{taskId:guid}")]
    [HasPermission(Permissions.PostAssessment.TaskManage)]
    public async Task<ActionResult<ApiResponse<GetPostAssessmentTaskUseCaseOutput>>> Get(
        Guid taskId,
        [FromServices] IUseCase<GetPostAssessmentTaskUseCaseInput, GetPostAssessmentTaskUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = taskId });
        return Ok(ApiResponse<GetPostAssessmentTaskUseCaseOutput>.Ok(result));
    }
}
