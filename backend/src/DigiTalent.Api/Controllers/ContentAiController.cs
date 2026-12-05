using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Learning.ContentAi;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// AI help in the course builder, shared by the platform admin (catalog draft) and the company R&amp;D (company draft):
/// suggest a module's content and check it against a circular (schema v3.14: the one asked for, the company's choice,
/// or the default). The builder sends the module; nothing is saved.
/// </summary>
[ApiController]
[Route("api/v1/content-ai")]
public class ContentAiController : ControllerBase
{
    // GET api/v1/content-ai/circulars — circulars the AI can scan with + the company's choice
    [HttpGet("circulars")]
    [HasPermission(Permissions.Platform.CatalogManage, Permissions.Research.ManageCourses)]
    public async Task<ActionResult<ApiResponse<ContentAiCircularOptionsDto>>> Circulars(
        [FromServices] IUseCase<GetContentAiCircularsUseCaseInput, ContentAiCircularOptionsDto> useCase) =>
        Ok(ApiResponse<ContentAiCircularOptionsDto>.Ok(await useCase.ExecuteAsync(new GetContentAiCircularsUseCaseInput())));

    // GET api/v1/content-ai/circulars/{id} — the whole text of one of those circulars, to read (nothing changes)
    [HttpGet("circulars/{id:guid}")]
    [HasPermission(Permissions.Platform.CatalogManage, Permissions.Research.ManageCourses)]
    public async Task<ActionResult<ApiResponse<ContentAiCircularDocumentDto>>> Circular(
        Guid id,
        [FromServices] IUseCase<GetContentAiCircularUseCaseInput, ContentAiCircularDocumentDto> useCase) =>
        Ok(ApiResponse<ContentAiCircularDocumentDto>.Ok(await useCase.ExecuteAsync(new GetContentAiCircularUseCaseInput { Id = id })));

    // PUT api/v1/content-ai/circular — body { circularId } (null = the default); the whole company scans with it
    [HttpPut("circular")]
    [HasPermission(Permissions.Research.ManageCourses)]
    public async Task<ActionResult<ApiResponse<ContentAiCircularOptionsDto>>> ChooseCircular(
        [FromBody] ChooseContentAiCircularUseCaseInput input,
        [FromServices] IUseCase<ChooseContentAiCircularUseCaseInput, ContentAiCircularOptionsDto> useCase) =>
        Ok(ApiResponse<ContentAiCircularOptionsDto>.Ok(await useCase.ExecuteAsync(input), "Đã đổi thông tư AI quét cho cả công ty."));

    // POST api/v1/content-ai/module/suggest — body { courseCode, moduleIndex, competencyCode?, moduleTitle?, lessons[], questions[] }
    [HttpPost("module/suggest")]
    [HasPermission(Permissions.Platform.CatalogManage, Permissions.Research.ManageCourses)]
    public async Task<ActionResult<ApiResponse<ModuleContentSuggestionOutput>>> Suggest(
        [FromBody] SuggestModuleContentUseCaseInput input,
        [FromServices] IUseCase<SuggestModuleContentUseCaseInput, ModuleContentSuggestionOutput> useCase) =>
        Ok(ApiResponse<ModuleContentSuggestionOutput>.Ok(await useCase.ExecuteAsync(input)));

    // POST api/v1/content-ai/module/suggest/stream — same body; answers text/event-stream:
    //   start {circular, competencies} → lesson {index, lesson} / question {index, question} as the AI writes them → note {note, model}
    //   → done; error {code, message} if the AI stops. Access, key and input are checked first (plain 400/403 JSON).
    [HttpPost("module/suggest/stream")]
    [HasPermission(Permissions.Platform.CatalogManage, Permissions.Research.ManageCourses)]
    public async Task SuggestStream(
        [FromBody] StreamModuleSuggestionUseCaseInput input,
        [FromServices] IUseCase<StreamModuleSuggestionUseCaseInput, ModuleSuggestionStream> useCase,
        [FromServices] ILogger<ContentAiController> logger,
        CancellationToken cancellationToken)
    {
        var stream = await useCase.ExecuteAsync(input);

        Response.ContentType = "text/event-stream; charset=utf-8";
        Response.Headers.CacheControl = "no-cache";
        Response.Headers["X-Accel-Buffering"] = "no"; // nginx: pass each event on at once
        await SendEventAsync("start", new { circular = stream.Circular, competencies = stream.Competencies }, cancellationToken);

        var pieces = 0;
        try
        {
            await foreach (var piece in stream.Pieces.WithCancellation(cancellationToken))
            {
                pieces++;
                await SendEventAsync(piece.Kind, piece, cancellationToken);
            }
            if (pieces == 0)
                await SendEventAsync("error", new { code = "AI_UNAVAILABLE", message = "AI chưa trả lời được, thử lại sau ít phút." }, cancellationToken);
            else
                await SendEventAsync("done", new { }, cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // The author left the page: nothing more to send
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Streaming the AI suggestion stopped after {Pieces} pieces.", pieces);
            await SendEventAsync("error", new { code = "AI_UNAVAILABLE", message = "AI dừng giữa chừng. Những phần đã có vẫn dùng được; bấm gợi ý lại để có thêm." }, CancellationToken.None);
        }
    }

    // POST api/v1/content-ai/circulars/import — multipart file (.docx / .txt); answers text/event-stream:
    //   start {characters} → progress {label, step, steps} → done {info, content, problems, mismatches, mismatchCount,
    //   unreadDomains}; error {code, message} if the AI stops. The file and the AI key are checked first (plain 400 JSON).
    // Under /content-ai/ for nginx: no buffering, 150 s between two events. Nothing is saved.
    [HttpPost("circulars/import")]
    [HasPermission(Permissions.Platform.CatalogManage)]
    [RequestSizeLimit(DigiTalent.Application.UseCases.Platform.Circulars.CircularImport.MaxFileBytes + 1024 * 1024)]
    public async Task ImportCircular(
        IFormFile file,
        [FromServices] IUseCase<DigiTalent.Application.UseCases.Platform.Circulars.ImportCircularFileUseCaseInput,
            DigiTalent.Application.UseCases.Platform.Circulars.CircularImportStream> useCase,
        [FromServices] ILogger<ContentAiController> logger,
        CancellationToken cancellationToken)
    {
        await using var content = file.OpenReadStream();
        var import = await useCase.ExecuteAsync(new DigiTalent.Application.UseCases.Platform.Circulars.ImportCircularFileUseCaseInput
        {
            Content = content, FileName = file.FileName, Length = file.Length,
        });

        Response.ContentType = "text/event-stream; charset=utf-8";
        Response.Headers.CacheControl = "no-cache";
        Response.Headers["X-Accel-Buffering"] = "no";
        await SendEventAsync("start", new { characters = import.Characters }, cancellationToken);
        try
        {
            await foreach (var step in import.Events.WithCancellation(cancellationToken))
            {
                await SendEventAsync(step.Kind, step, cancellationToken);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // The admin stopped the import or left the page
        }
        catch (DigiTalent.Application.Common.Exceptions.BadRequestException ex)
        {
            await SendEventAsync("error", new { code = ex.Errors.FirstOrDefault()?.Code ?? "AI_UNAVAILABLE", message = ex.Message }, CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Reading a circular file with the AI stopped.");
            await SendEventAsync("error", new { code = "AI_UNAVAILABLE", message = "AI dừng giữa chừng, thử lại sau ít phút." }, CancellationToken.None);
        }
    }

    private static readonly System.Text.Json.JsonSerializerOptions EventJson = new(System.Text.Json.JsonSerializerDefaults.Web);

    private async Task SendEventAsync(string name, object data, CancellationToken cancellationToken)
    {
        var json = System.Text.Json.JsonSerializer.Serialize(data, EventJson);
        await Response.WriteAsync($"event: {name}\ndata: {json}\n\n", cancellationToken);
        await Response.Body.FlushAsync(cancellationToken);
    }

    // POST api/v1/content-ai/module/rewrite-page — same body + { pageNumber, notes[] }
    [HttpPost("module/rewrite-page")]
    [HasPermission(Permissions.Platform.CatalogManage, Permissions.Research.ManageCourses)]
    public async Task<ActionResult<ApiResponse<RewrittenPageOutput>>> RewritePage(
        [FromBody] RewriteModulePageUseCaseInput input,
        [FromServices] IUseCase<RewriteModulePageUseCaseInput, RewrittenPageOutput> useCase) =>
        Ok(ApiResponse<RewrittenPageOutput>.Ok(await useCase.ExecuteAsync(input)));

    // POST api/v1/content-ai/module/check — same body
    [HttpPost("module/check")]
    [HasPermission(Permissions.Platform.CatalogManage, Permissions.Research.ManageCourses)]
    public async Task<ActionResult<ApiResponse<ModuleContentCheckOutput>>> Check(
        [FromBody] CheckModuleContentUseCaseInput input,
        [FromServices] IUseCase<CheckModuleContentUseCaseInput, ModuleContentCheckOutput> useCase) =>
        Ok(ApiResponse<ModuleContentCheckOutput>.Ok(await useCase.ExecuteAsync(input)));
}
