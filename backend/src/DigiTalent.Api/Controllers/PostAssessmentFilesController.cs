using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.PostAssessment;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// Files of post-learning assessment (the audio / video of a block, what employees hand in). &lt;video&gt;, &lt;audio&gt; and
/// download links send no bearer token, so there is no [HasPermission]: the signed link, with its expiry, is given only to
/// someone allowed to see the file. Range requests let the player seek.
/// </summary>
[ApiController]
[Route("api/v1/post-assessments/files")]
public class PostAssessmentFilesController : ControllerBase
{
    [HttpGet("{fileId:guid}/content")]
    public async Task<IActionResult> GetContent(
        Guid fileId, [FromQuery] long exp, [FromQuery] string? sig,
        [FromServices] IUseCase<GetAssessmentFileContentUseCaseInput, GetAssessmentFileContentUseCaseOutput> useCase)
    {
        var file = await useCase.ExecuteAsync(new GetAssessmentFileContentUseCaseInput { FileId = fileId, ExpiresAt = exp, Signature = sig });
        if (file.RedirectUrl != null)
        {
            Response.Headers.CacheControl = "private, max-age=300";
            return Redirect(file.RedirectUrl);
        }
        Response.Headers.CacheControl = "private, max-age=3600";
        Response.Headers.XContentTypeOptions = "nosniff";
        return file.Inline
            ? File(file.Content, file.ContentType, enableRangeProcessing: true)
            : File(file.Content, file.ContentType, file.FileName, enableRangeProcessing: true);
    }
}
