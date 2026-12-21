using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>Đánh giá sau học — bài được giao cho chính người gọi (EM-17, EM-18).</summary>
[ApiController]
[Route("api/v1/me/post-assessments")]
public class MyPostAssessmentsController : ControllerBase
{
    private const long MaxUploadBytes = 520L * 1024 * 1024;

    [HttpGet]
    [HasPermission(Permissions.Task.Read)]
    public async Task<ActionResult<ApiResponse<List<MyPaperDto>>>> GetList(
        [FromServices] IUseCase<GetMyPapersUseCaseInput, List<MyPaperDto>> useCase) =>
        Ok(ApiResponse<List<MyPaperDto>>.Ok(await useCase.ExecuteAsync(new GetMyPapersUseCaseInput())));

    [HttpGet("{assignmentId:guid}")]
    [HasPermission(Permissions.Task.Read)]
    public async Task<ActionResult<ApiResponse<MyPaperDetailDto>>> Get(
        Guid assignmentId, [FromServices] IUseCase<GetMyPaperUseCaseInput, MyPaperDetailDto> useCase) =>
        Ok(ApiResponse<MyPaperDetailDto>.Ok(await useCase.ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId })));

    [HttpPost("{assignmentId:guid}/start")]
    [HasPermission(Permissions.Task.Submit)]
    public async Task<ActionResult<ApiResponse<MyPaperDetailDto>>> Start(
        Guid assignmentId, [FromServices] IUseCase<StartMyPaperUseCaseInput, MyPaperDetailDto> useCase) =>
        Ok(ApiResponse<MyPaperDetailDto>.Ok(await useCase.ExecuteAsync(new StartMyPaperUseCaseInput { AssignmentId = assignmentId })));

    // multipart/form-data, field "file": a document, or a recording made elsewhere when the block allows it
    [HttpPost("{assignmentId:guid}/sections/{sectionId:guid}/files")]
    [HasPermission(Permissions.Task.Submit)]
    [RequestSizeLimit(MaxUploadBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxUploadBytes)]
    public async Task<ActionResult<ApiResponse<List<AnswerFileDto>>>> UploadFile(
        Guid assignmentId, Guid sectionId, IFormFile file, [FromServices] IUseCase<UploadAnswerFileUseCaseInput, List<AnswerFileDto>> useCase)
    {
        await using var content = file.OpenReadStream();
        return Ok(ApiResponse<List<AnswerFileDto>>.Ok(await useCase.ExecuteAsync(new UploadAnswerFileUseCaseInput
        {
            AssignmentId = assignmentId, SectionId = sectionId, Content = content, FileName = file.FileName, Length = file.Length,
        })));
    }

    [HttpPost("{assignmentId:guid}/files/{fileId:guid}/remove")]
    [HasPermission(Permissions.Task.Submit)]
    public async Task<ActionResult<ApiResponse<List<AnswerFileDto>>>> RemoveFile(
        Guid assignmentId, Guid fileId, [FromServices] IUseCase<RemoveAnswerFileUseCaseInput, List<AnswerFileDto>> useCase) =>
        Ok(ApiResponse<List<AnswerFileDto>>.Ok(await useCase.ExecuteAsync(
            new RemoveAnswerFileUseCaseInput { AssignmentId = assignmentId, FileId = fileId })));

    // body { tracks: [{ kind, contentType }] } — a new recording; the one before stays until this one is whole
    [HttpPost("{assignmentId:guid}/sections/{sectionId:guid}/recordings")]
    [HasPermission(Permissions.Task.Submit)]
    public async Task<ActionResult<ApiResponse<List<AnswerRecordingDto>>>> StartRecording(
        Guid assignmentId, Guid sectionId, [FromBody] StartAnswerRecordingUseCaseInput input,
        [FromServices] IUseCase<StartAnswerRecordingUseCaseInput, List<AnswerRecordingDto>> useCase)
    {
        input.AssignmentId = assignmentId;
        input.SectionId = sectionId;
        return Ok(ApiResponse<List<AnswerRecordingDto>>.Ok(await useCase.ExecuteAsync(input)));
    }

    // One piece of a recording (binary body), in order from 0
    [HttpPut("{assignmentId:guid}/files/{fileId:guid}/chunks/{seq:int}")]
    [HasPermission(Permissions.Task.Submit)]
    [RequestSizeLimit(PostAssessments.MaxRecordingChunkBytes + 64 * 1024)]
    public async Task<ActionResult<ApiResponse<AppendAnswerRecordingUseCaseOutput>>> AppendChunk(
        Guid assignmentId, Guid fileId, int seq,
        [FromServices] IUseCase<AppendAnswerRecordingUseCaseInput, AppendAnswerRecordingUseCaseOutput> useCase) =>
        Ok(ApiResponse<AppendAnswerRecordingUseCaseOutput>.Ok(await useCase.ExecuteAsync(new AppendAnswerRecordingUseCaseInput
        {
            AssignmentId = assignmentId, FileId = fileId, Seq = seq, Content = Request.Body,
        })));

    // body { chunkCount, durationMs }
    [HttpPost("{assignmentId:guid}/files/{fileId:guid}/end")]
    [HasPermission(Permissions.Task.Submit)]
    public async Task<ActionResult<ApiResponse<List<AnswerFileDto>>>> EndRecording(
        Guid assignmentId, Guid fileId, [FromBody] EndAnswerRecordingUseCaseInput input,
        [FromServices] IUseCase<EndAnswerRecordingUseCaseInput, List<AnswerFileDto>> useCase)
    {
        input.AssignmentId = assignmentId;
        input.FileId = fileId;
        return Ok(ApiResponse<List<AnswerFileDto>>.Ok(await useCase.ExecuteAsync(input)));
    }

    // body { answers: [{ sectionId, text, choices: { questionId: optionId } }] }
    [HttpPost("{assignmentId:guid}/submit")]
    [HasPermission(Permissions.Task.Submit)]
    public async Task<ActionResult<ApiResponse<MyPaperDetailDto>>> Submit(
        Guid assignmentId, [FromBody] SubmitMyPaperUseCaseInput input, [FromServices] IUseCase<SubmitMyPaperUseCaseInput, MyPaperDetailDto> useCase)
    {
        input.AssignmentId = assignmentId;
        return Ok(ApiResponse<MyPaperDetailDto>.Ok(await useCase.ExecuteAsync(input), "Đã nộp bài."));
    }
}
