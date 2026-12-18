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

    // ----- The paper: one per task, made of blocks ---------------------------------------------

    /// <summary>Largest upload accepted (a 500 MB video plus multipart overhead).</summary>
    private const long MaxUploadBytes = 520L * 1024 * 1024;

    [HttpGet("{taskId:guid}/paper")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<GetPaperUseCaseOutput>>> GetPaper(
        Guid taskId, [FromServices] IUseCase<GetPaperUseCaseInput, GetPaperUseCaseOutput> useCase) =>
        Ok(ApiResponse<GetPaperUseCaseOutput>.Ok(await useCase.ExecuteAsync(new GetPaperUseCaseInput { TaskId = taskId })));

    [HttpGet("{taskId:guid}/paper/sources")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<GetPaperSourcesUseCaseOutput>>> GetPaperSources(
        Guid taskId, [FromServices] IUseCase<GetPaperSourcesUseCaseInput, GetPaperSourcesUseCaseOutput> useCase) =>
        Ok(ApiResponse<GetPaperSourcesUseCaseOutput>.Ok(await useCase.ExecuteAsync(new GetPaperSourcesUseCaseInput { TaskId = taskId })));

    [HttpGet("{taskId:guid}/paper/course-questions")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<List<PaperCourseQuestionsDto>>>> GetCourseQuestions(
        Guid taskId, [FromServices] IUseCase<GetPaperCourseQuestionsUseCaseInput, List<PaperCourseQuestionsDto>> useCase) =>
        Ok(ApiResponse<List<PaperCourseQuestionsDto>>.Ok(await useCase.ExecuteAsync(new GetPaperCourseQuestionsUseCaseInput { TaskId = taskId })));

    // body { source: BLANK | PRESET | COPY, presetCode, copyFromId, replace }
    [HttpPost("{taskId:guid}/paper")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<PaperDto>>> CreatePaper(
        Guid taskId, [FromBody] CreatePaperUseCaseInput input, [FromServices] IUseCase<CreatePaperUseCaseInput, PaperDto> useCase)
    {
        input.TaskId = taskId;
        return Ok(ApiResponse<PaperDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    [HttpPut("{taskId:guid}/paper")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<PaperDto>>> UpdatePaper(
        Guid taskId, [FromBody] UpdatePaperUseCaseInput input, [FromServices] IUseCase<UpdatePaperUseCaseInput, PaperDto> useCase)
    {
        input.TaskId = taskId;
        return Ok(ApiResponse<PaperDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    [HttpPost("{taskId:guid}/paper/sections")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<PaperDto>>> AddSection(
        Guid taskId, [FromBody] AddPaperSectionUseCaseInput input, [FromServices] IUseCase<AddPaperSectionUseCaseInput, PaperDto> useCase)
    {
        input.TaskId = taskId;
        return Ok(ApiResponse<PaperDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    [HttpPut("{taskId:guid}/paper/sections/{sectionId:guid}")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<PaperDto>>> UpdateSection(
        Guid taskId, Guid sectionId, [FromBody] UpdatePaperSectionUseCaseInput input,
        [FromServices] IUseCase<UpdatePaperSectionUseCaseInput, PaperDto> useCase)
    {
        input.TaskId = taskId;
        input.SectionId = sectionId;
        return Ok(ApiResponse<PaperDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    // body { toIndex }
    [HttpPut("{taskId:guid}/paper/sections/{sectionId:guid}/position")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<PaperDto>>> MoveSection(
        Guid taskId, Guid sectionId, [FromBody] MovePaperSectionUseCaseInput input,
        [FromServices] IUseCase<MovePaperSectionUseCaseInput, PaperDto> useCase)
    {
        input.TaskId = taskId;
        input.SectionId = sectionId;
        return Ok(ApiResponse<PaperDto>.Ok(await useCase.ExecuteAsync(input)));
    }

    [HttpPost("{taskId:guid}/paper/sections/{sectionId:guid}/remove")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<PaperDto>>> RemoveSection(
        Guid taskId, Guid sectionId, [FromServices] IUseCase<RemovePaperSectionUseCaseInput, PaperDto> useCase) =>
        Ok(ApiResponse<PaperDto>.Ok(await useCase.ExecuteAsync(new RemovePaperSectionUseCaseInput { TaskId = taskId, SectionId = sectionId })));

    [HttpPost("{taskId:guid}/paper/sections/{sectionId:guid}/restore")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<PaperDto>>> RestoreSection(
        Guid taskId, Guid sectionId, [FromServices] IUseCase<RemovePaperSectionUseCaseInput, PaperDto> useCase) =>
        Ok(ApiResponse<PaperDto>.Ok(await useCase.ExecuteAsync(
            new RemovePaperSectionUseCaseInput { TaskId = taskId, SectionId = sectionId, Restore = true })));

    // multipart/form-data, field "file": audio / video of a scenario, or a document to work from
    [HttpPost("{taskId:guid}/paper/sections/{sectionId:guid}/material")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    [RequestSizeLimit(MaxUploadBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxUploadBytes)]
    public async Task<ActionResult<ApiResponse<PaperDto>>> UploadMaterial(
        Guid taskId, Guid sectionId, IFormFile file, [FromServices] IUseCase<UploadPaperMaterialUseCaseInput, PaperDto> useCase)
    {
        await using var content = file.OpenReadStream();
        return Ok(ApiResponse<PaperDto>.Ok(await useCase.ExecuteAsync(new UploadPaperMaterialUseCaseInput
        {
            TaskId = taskId, SectionId = sectionId, Content = content, FileName = file.FileName, Length = file.Length,
        })));
    }

    [HttpPost("{taskId:guid}/paper/sections/{sectionId:guid}/material/remove")]
    [HasPermission(Permissions.PostAssessment.TaskManage, Permissions.PostAssessment.PaperManage)]
    public async Task<ActionResult<ApiResponse<PaperDto>>> RemoveMaterial(
        Guid taskId, Guid sectionId, [FromServices] IUseCase<RemovePaperMaterialUseCaseInput, PaperDto> useCase) =>
        Ok(ApiResponse<PaperDto>.Ok(await useCase.ExecuteAsync(new RemovePaperMaterialUseCaseInput { TaskId = taskId, SectionId = sectionId })));

    // ----- Who does it -------------------------------------------------------------------------

    // body { employeeIds, dueDate }
    [HttpPost("{taskId:guid}/assignments")]
    [HasPermission(Permissions.PostAssessment.TaskManage)]
    public async Task<ActionResult<ApiResponse<AssignPaperUseCaseOutput>>> Assign(
        Guid taskId, [FromBody] AssignPaperUseCaseInput input, [FromServices] IUseCase<AssignPaperUseCaseInput, AssignPaperUseCaseOutput> useCase)
    {
        input.TaskId = taskId;
        return Ok(ApiResponse<AssignPaperUseCaseOutput>.Ok(await useCase.ExecuteAsync(input)));
    }

    // body { until, reason }
    [HttpPost("{taskId:guid}/assignments/{assignmentId:guid}/reopen")]
    [HasPermission(Permissions.PostAssessment.TaskManage)]
    public async Task<ActionResult<ApiResponse<List<AssignmentDto>>>> Reopen(
        Guid taskId, Guid assignmentId, [FromBody] ReopenAssignmentUseCaseInput input,
        [FromServices] IUseCase<ReopenAssignmentUseCaseInput, List<AssignmentDto>> useCase)
    {
        input.TaskId = taskId;
        input.AssignmentId = assignmentId;
        return Ok(ApiResponse<List<AssignmentDto>>.Ok(await useCase.ExecuteAsync(input)));
    }

    // body { reason }
    [HttpPost("{taskId:guid}/assignments/{assignmentId:guid}/cancel")]
    [HasPermission(Permissions.PostAssessment.TaskManage)]
    public async Task<ActionResult<ApiResponse<List<AssignmentDto>>>> Cancel(
        Guid taskId, Guid assignmentId, [FromBody] CancelAssignmentUseCaseInput input,
        [FromServices] IUseCase<CancelAssignmentUseCaseInput, List<AssignmentDto>> useCase)
    {
        input.TaskId = taskId;
        input.AssignmentId = assignmentId;
        return Ok(ApiResponse<List<AssignmentDto>>.Ok(await useCase.ExecuteAsync(input)));
    }

    [HttpGet("{taskId:guid}/assignments/{assignmentId:guid}/submission")]
    [HasPermission(Permissions.PostAssessment.TaskManage)]
    public async Task<ActionResult<ApiResponse<GetSubmissionUseCaseOutput>>> GetSubmission(
        Guid taskId, Guid assignmentId, [FromServices] IUseCase<GetSubmissionUseCaseInput, GetSubmissionUseCaseOutput> useCase) =>
        Ok(ApiResponse<GetSubmissionUseCaseOutput>.Ok(await useCase.ExecuteAsync(
            new GetSubmissionUseCaseInput { TaskId = taskId, AssignmentId = assignmentId })));

    // ----- Results (G4) --------------------------------------------------------------------------

    /// <summary>"Công bố kết quả" (R20): once, for the whole task.</summary>
    [HttpPost("{taskId:guid}/publish")]
    [HasPermission(Permissions.PostAssessment.TaskManage)]
    public async Task<ActionResult<ApiResponse<PublishPostAssessmentTaskUseCaseOutput>>> Publish(
        Guid taskId, [FromServices] IUseCase<PublishPostAssessmentTaskUseCaseInput, PublishPostAssessmentTaskUseCaseOutput> useCase) =>
        Ok(ApiResponse<PublishPostAssessmentTaskUseCaseOutput>.Ok(await useCase.ExecuteAsync(
            new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId })));

    // body { reason }
    [HttpPost("{taskId:guid}/skip")]
    [HasPermission(Permissions.PostAssessment.TaskManage)]
    public async Task<ActionResult<ApiResponse<GetPostAssessmentTaskUseCaseOutput>>> Skip(
        Guid taskId, [FromBody] SkipPostAssessmentTaskUseCaseInput input,
        [FromServices] IUseCase<SkipPostAssessmentTaskUseCaseInput, GetPostAssessmentTaskUseCaseOutput> useCase)
    {
        input.TaskId = taskId;
        return Ok(ApiResponse<GetPostAssessmentTaskUseCaseOutput>.Ok(await useCase.ExecuteAsync(input)));
    }

    /// <summary>
    /// Who grades the papers (R11): body { reviewerUserId, assignmentIds } — the R&amp;D account or mentor working on a grading
    /// request of the task, or null to take the papers back; no ids = every paper still to grade.
    /// </summary>
    [HttpPut("{taskId:guid}/reviewer")]
    [HasPermission(Permissions.PostAssessment.TaskManage)]
    public async Task<ActionResult<ApiResponse<List<AssignmentDto>>>> SetReviewer(
        Guid taskId, [FromBody] SetAssignmentReviewerUseCaseInput input,
        [FromServices] IUseCase<SetAssignmentReviewerUseCaseInput, List<AssignmentDto>> useCase)
    {
        input.TaskId = taskId;
        return Ok(ApiResponse<List<AssignmentDto>>.Ok(await useCase.ExecuteAsync(input)));
    }
}
