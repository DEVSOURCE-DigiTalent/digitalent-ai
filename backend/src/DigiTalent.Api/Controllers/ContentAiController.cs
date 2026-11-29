using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Learning.ContentAi;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// AI help in the course builder, shared by the platform admin (catalog draft) and the company R&amp;D (company draft):
/// suggest a module's content and check it against Circular 02/2025. The builder sends the module; nothing is saved.
/// </summary>
[ApiController]
[Route("api/v1/content-ai")]
public class ContentAiController : ControllerBase
{
    // POST api/v1/content-ai/module/suggest — body { courseCode, moduleIndex, competencyCode?, moduleTitle?, lessons[], questions[] }
    [HttpPost("module/suggest")]
    [HasPermission(Permissions.Platform.CatalogManage, Permissions.Research.ManageCourses)]
    public async Task<ActionResult<ApiResponse<ModuleContentSuggestionOutput>>> Suggest(
        [FromBody] SuggestModuleContentUseCaseInput input,
        [FromServices] IUseCase<SuggestModuleContentUseCaseInput, ModuleContentSuggestionOutput> useCase) =>
        Ok(ApiResponse<ModuleContentSuggestionOutput>.Ok(await useCase.ExecuteAsync(input)));

    // POST api/v1/content-ai/module/suggest/stream — same body; answers text/event-stream:
    //   start {competencies} → lesson {index, lesson} / question {index, question} as the AI writes them → note {note, model}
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
        await SendEventAsync("start", new { competencies = stream.Competencies }, cancellationToken);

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
