using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// Đánh giá sau học — bàn chấm (SHR-09, MT-09): the papers waiting for the caller, one paper with its answers, the grade
/// (draft, complete, approve, return) and the AI suggestion for an answer written in words. Who reaches a paper is
/// decided in <see cref="GradingDesk"/> (R19: anyone else → 404).
/// </summary>
[ApiController]
[Route("api/v1/post-assessments/grading")]
public class PostAssessmentGradingController : ControllerBase
{
    // ?bucket=TO_GRADE|TO_APPROVE|WITH_REVIEWER|AWAITING|GRADED|PUBLISHED&taskId=
    [HttpGet("queue")]
    [HasPermission(Permissions.PostAssessment.Grade)]
    public async Task<ActionResult<ApiResponse<GradingQueueDto>>> GetQueue(
        [FromQuery] GetGradingQueueUseCaseInput input, [FromServices] IUseCase<GetGradingQueueUseCaseInput, GradingQueueDto> useCase) =>
        Ok(ApiResponse<GradingQueueDto>.Ok(await useCase.ExecuteAsync(input)));

    [HttpGet("{assignmentId:guid}")]
    [HasPermission(Permissions.PostAssessment.Grade)]
    public async Task<ActionResult<ApiResponse<GradingSheetDto>>> Get(
        Guid assignmentId, [FromServices] IUseCase<GetGradingSheetUseCaseInput, GradingSheetDto> useCase) =>
        Ok(ApiResponse<GradingSheetDto>.Ok(await useCase.ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId })));

    // body { sectionId }
    [HttpPost("{assignmentId:guid}/ai-review")]
    [HasPermission(Permissions.PostAssessment.Grade)]
    public async Task<ActionResult<ApiResponse<GradingAiReviewDto>>> AiReview(
        Guid assignmentId, [FromBody] RequestAiReviewUseCaseInput input,
        [FromServices] IUseCase<RequestAiReviewUseCaseInput, GradingAiReviewDto> useCase)
    {
        input.AssignmentId = assignmentId;
        return Ok(ApiResponse<GradingAiReviewDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    // body { revision, scores[{rubricItemId, points, comment}], criteria[{competencyId, achievedLevel, comment}],
    //        domains[{categoryId, achievedLevel}], verdict, countsAsEvidence, feedback }
    [HttpPut("{assignmentId:guid}/evaluation")]
    [HasPermission(Permissions.PostAssessment.Grade)]
    public async Task<ActionResult<ApiResponse<GradingSheetDto>>> Save(
        Guid assignmentId, [FromBody] SaveEvaluationUseCaseInput input,
        [FromServices] IUseCase<SaveEvaluationUseCaseInput, GradingSheetDto> useCase)
    {
        input.AssignmentId = assignmentId;
        return Ok(ApiResponse<GradingSheetDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    [HttpPost("{assignmentId:guid}/evaluation/complete")]
    [HasPermission(Permissions.PostAssessment.Grade)]
    public async Task<ActionResult<ApiResponse<GradingSheetDto>>> Complete(
        Guid assignmentId, [FromBody] CompleteEvaluationUseCaseInput input,
        [FromServices] IUseCase<CompleteEvaluationUseCaseInput, GradingSheetDto> useCase)
    {
        input.AssignmentId = assignmentId;
        return Ok(ApiResponse<GradingSheetDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    // body { countsAsEvidence, revision }
    [HttpPost("{assignmentId:guid}/evaluation/approve")]
    [HasPermission(Permissions.PostAssessment.Grade)]
    public async Task<ActionResult<ApiResponse<GradingSheetDto>>> Approve(
        Guid assignmentId, [FromBody] ApproveEvaluationUseCaseInput input,
        [FromServices] IUseCase<ApproveEvaluationUseCaseInput, GradingSheetDto> useCase)
    {
        input.AssignmentId = assignmentId;
        return Ok(ApiResponse<GradingSheetDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    // body { note, revision }
    [HttpPost("{assignmentId:guid}/evaluation/return")]
    [HasPermission(Permissions.PostAssessment.Grade)]
    public async Task<ActionResult<ApiResponse<GradingSheetDto>>> Return(
        Guid assignmentId, [FromBody] ReturnEvaluationUseCaseInput input,
        [FromServices] IUseCase<ReturnEvaluationUseCaseInput, GradingSheetDto> useCase)
    {
        input.AssignmentId = assignmentId;
        return Ok(ApiResponse<GradingSheetDto>.Ok(await useCase.ExecuteAsync(input)));
    }
}
