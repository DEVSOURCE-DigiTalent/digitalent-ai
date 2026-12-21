using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>Đánh giá sau học — đợt đánh giá (OW-48..OW-51): the owner runs campaigns, a head reads the ones with their task.</summary>
[ApiController]
[Route("api/v1/post-assessments/campaigns")]
public class PostAssessmentCampaignsController : ControllerBase
{
    [HttpGet]
    [HasPermission(Permissions.PostAssessment.CampaignRead)]
    public async Task<ActionResult<ApiResponse<GetPostAssessmentCampaignsUseCaseOutput>>> GetList(
        [FromQuery] GetPostAssessmentCampaignsUseCaseInput input,
        [FromServices] IUseCase<GetPostAssessmentCampaignsUseCaseInput, GetPostAssessmentCampaignsUseCaseOutput> useCase)
    {
        return Ok(ApiResponse<GetPostAssessmentCampaignsUseCaseOutput>.Ok(await useCase.ExecuteAsync(input)));
    }

    [HttpGet("form-options")]
    [HasPermission(Permissions.PostAssessment.CampaignManage)]
    public async Task<ActionResult<ApiResponse<GetPostAssessmentFormOptionsUseCaseOutput>>> GetFormOptions(
        [FromServices] IUseCase<GetPostAssessmentFormOptionsUseCaseInput, GetPostAssessmentFormOptionsUseCaseOutput> useCase)
    {
        return Ok(ApiResponse<GetPostAssessmentFormOptionsUseCaseOutput>.Ok(
            await useCase.ExecuteAsync(new GetPostAssessmentFormOptionsUseCaseInput())));
    }

    [HttpPost("eligibility-preview")]
    [HasPermission(Permissions.PostAssessment.CampaignManage)]
    public async Task<ActionResult<ApiResponse<PreviewPostAssessmentEligibilityUseCaseOutput>>> PreviewEligibility(
        [FromBody] PreviewPostAssessmentEligibilityUseCaseInput input,
        [FromServices] IUseCase<PreviewPostAssessmentEligibilityUseCaseInput, PreviewPostAssessmentEligibilityUseCaseOutput> useCase)
    {
        return Ok(ApiResponse<PreviewPostAssessmentEligibilityUseCaseOutput>.Ok(await useCase.ExecuteAsync(input)));
    }

    [HttpGet("{id:guid}")]
    [HasPermission(Permissions.PostAssessment.CampaignRead)]
    public async Task<ActionResult<ApiResponse<PostAssessmentCampaignDetailDto>>> Get(
        Guid id,
        [FromServices] IUseCase<GetPostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto> useCase)
    {
        var result = await useCase.ExecuteAsync(new GetPostAssessmentCampaignUseCaseInput { CampaignId = id });
        return Ok(ApiResponse<PostAssessmentCampaignDetailDto>.Ok(result));
    }

    [HttpPost]
    [HasPermission(Permissions.PostAssessment.CampaignManage)]
    public async Task<ActionResult<ApiResponse<PostAssessmentCampaignDetailDto>>> Create(
        [FromBody] CreatePostAssessmentCampaignUseCaseInput input,
        [FromServices] IUseCase<CreatePostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto> useCase)
    {
        return Ok(ApiResponse<PostAssessmentCampaignDetailDto>.Ok(await useCase.ExecuteAsync(input), "Đã lưu bản nháp."));
    }

    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.PostAssessment.CampaignManage)]
    public async Task<ActionResult<ApiResponse<PostAssessmentCampaignDetailDto>>> Update(
        Guid id,
        [FromBody] UpdatePostAssessmentCampaignUseCaseInput input,
        [FromServices] IUseCase<UpdatePostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto> useCase)
    {
        input.CampaignId = id;
        return Ok(ApiResponse<PostAssessmentCampaignDetailDto>.Ok(await useCase.ExecuteAsync(input), "Đã lưu đợt đánh giá."));
    }

    [HttpPost("{id:guid}/open")]
    [HasPermission(Permissions.PostAssessment.CampaignManage)]
    public async Task<ActionResult<ApiResponse<PostAssessmentCampaignDetailDto>>> Open(
        Guid id,
        [FromServices] IUseCase<OpenPostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto> useCase)
    {
        var result = await useCase.ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = id });
        return Ok(ApiResponse<PostAssessmentCampaignDetailDto>.Ok(result, "Đã mở đợt đánh giá."));
    }

    [HttpPost("{id:guid}/cancel")]
    [HasPermission(Permissions.PostAssessment.CampaignManage)]
    public async Task<ActionResult<ApiResponse<PostAssessmentCampaignDetailDto>>> Cancel(
        Guid id,
        [FromBody] CancelPostAssessmentCampaignUseCaseInput input,
        [FromServices] IUseCase<CancelPostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto> useCase)
    {
        input.CampaignId = id;
        return Ok(ApiResponse<PostAssessmentCampaignDetailDto>.Ok(await useCase.ExecuteAsync(input), "Đã hủy đợt đánh giá."));
    }

    [HttpPost("{id:guid}/archive")]
    [HasPermission(Permissions.PostAssessment.CampaignManage)]
    public async Task<ActionResult<ApiResponse<bool>>> Archive(
        Guid id,
        [FromServices] IUseCase<ArchivePostAssessmentCampaignUseCaseInput, bool> useCase)
    {
        var result = await useCase.ExecuteAsync(new ArchivePostAssessmentCampaignUseCaseInput { CampaignId = id });
        return Ok(ApiResponse<bool>.Ok(result, "Đã lưu trữ đợt đánh giá."));
    }

    [HttpPut("{id:guid}/tasks/{taskId:guid}/handler")]
    [HasPermission(Permissions.PostAssessment.CampaignManage)]
    public async Task<ActionResult<ApiResponse<PostAssessmentCampaignDetailDto>>> SetHandler(
        Guid id,
        Guid taskId,
        [FromBody] SetPostAssessmentTaskHandlerUseCaseInput input,
        [FromServices] IUseCase<SetPostAssessmentTaskHandlerUseCaseInput, PostAssessmentCampaignDetailDto> useCase)
    {
        input.CampaignId = id;
        input.TaskId = taskId;
        return Ok(ApiResponse<PostAssessmentCampaignDetailDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    // ----- Báo cáo (G6) -----------------------------------------------------------------------

    /// <summary>Progress per department, results and the people who need help (spec §22), in the reader's scope.</summary>
    [HttpGet("{id:guid}/report")]
    [HasPermission(Permissions.PostAssessment.ReportRead)]
    public async Task<ActionResult<ApiResponse<PostAssessmentReportDto>>> Report(
        Guid id, [FromQuery] GetPostAssessmentReportUseCaseInput input,
        [FromServices] IUseCase<GetPostAssessmentReportUseCaseInput, PostAssessmentReportDto> useCase)
    {
        input.CampaignId = id;
        return Ok(ApiResponse<PostAssessmentReportDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    /// <summary>The report as an .xlsx (spec §22), with the same filters.</summary>
    [HttpGet("{id:guid}/report.xlsx")]
    [HasPermission(Permissions.PostAssessment.ReportRead)]
    public async Task<IActionResult> ExportReport(
        Guid id, [FromQuery] ExportPostAssessmentReportUseCaseInput input,
        [FromServices] IUseCase<ExportPostAssessmentReportUseCaseInput, ExportPostAssessmentReportUseCaseOutput> useCase)
    {
        input.CampaignId = id;
        var file = await useCase.ExecuteAsync(input);
        return File(file.Content, ExportPostAssessmentReportUseCase.ContentType, file.FileName);
    }
}
