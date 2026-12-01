using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Platform.Circulars;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// Platform Admin — circulars of the course builder's AI (PA-19 "Thông tư cho AI", schema v3.14,
/// docs/specs/2026-12-01-ai-circular-versions.md): add a circular (empty, copied from the one it amends, or from a JSON
/// file read in the browser), edit it — a published one too —, publish it, pick the default, archive ("delete").
/// </summary>
[ApiController]
[Route("api/v1/platform/circulars")]
public class PlatformCircularsController : ControllerBase
{
    // GET api/v1/platform/circulars
    [HttpGet]
    [HasPermission(Permissions.Platform.CatalogRead)]
    public async Task<ActionResult<ApiResponse<List<CircularSummaryDto>>>> List(
        [FromServices] IUseCase<GetPlatformCircularsUseCaseInput, List<CircularSummaryDto>> useCase) =>
        Ok(ApiResponse<List<CircularSummaryDto>>.Ok(await useCase.ExecuteAsync(new GetPlatformCircularsUseCaseInput())));

    // GET api/v1/platform/circulars/{id}
    [HttpGet("{id:guid}")]
    [HasPermission(Permissions.Platform.CatalogRead)]
    public async Task<ActionResult<ApiResponse<CircularDetailDto>>> Get(
        Guid id,
        [FromServices] IUseCase<GetPlatformCircularUseCaseInput, CircularDetailDto> useCase) =>
        Ok(ApiResponse<CircularDetailDto>.Ok(await useCase.ExecuteAsync(new GetPlatformCircularUseCaseInput { Id = id })));

    // GET api/v1/platform/circulars/{id}/word — the saved circular as a .docx
    [HttpGet("{id:guid}/word")]
    [HasPermission(Permissions.Platform.CatalogRead)]
    public async Task<IActionResult> Word(
        Guid id,
        [FromServices] IUseCase<ExportPlatformCircularWordUseCaseInput, CircularFileDto> useCase)
    {
        var file = await useCase.ExecuteAsync(new ExportPlatformCircularWordUseCaseInput { Id = id });
        return File(file.Content, file.ContentType, file.FileName);
    }

    // POST api/v1/platform/circulars — body { documentNumber, title, issuer?, issuedOn?, effectiveOn?, changeNote?, basedOnId?, content? }
    [HttpPost]
    [HasPermission(Permissions.Platform.CatalogManage)]
    public async Task<ActionResult<ApiResponse<CircularDetailDto>>> Create(
        [FromBody] CreatePlatformCircularUseCaseInput input,
        [FromServices] IUseCase<CreatePlatformCircularUseCaseInput, CircularDetailDto> useCase) =>
        Ok(ApiResponse<CircularDetailDto>.Ok(await useCase.ExecuteAsync(input), "Đã tạo thông tư (bản đang soạn)."));

    // PUT api/v1/platform/circulars/{id} — body { revision, documentNumber, title, …, content }
    [HttpPut("{id:guid}")]
    [HasPermission(Permissions.Platform.CatalogManage)]
    public async Task<ActionResult<ApiResponse<CircularDetailDto>>> Update(
        Guid id,
        [FromBody] UpdatePlatformCircularUseCaseInput input,
        [FromServices] IUseCase<UpdatePlatformCircularUseCaseInput, CircularDetailDto> useCase)
    {
        input.Id = id;
        return Ok(ApiResponse<CircularDetailDto>.Ok(await useCase.ExecuteAsync(input), "Đã lưu thông tư."));
    }

    // POST api/v1/platform/circulars/{id}/publish
    [HttpPost("{id:guid}/publish")]
    [HasPermission(Permissions.Platform.CatalogManage)]
    public async Task<ActionResult<ApiResponse<CircularDetailDto>>> Publish(
        Guid id,
        [FromServices] IUseCase<PublishPlatformCircularUseCaseInput, CircularDetailDto> useCase) =>
        Ok(ApiResponse<CircularDetailDto>.Ok(await useCase.ExecuteAsync(new PublishPlatformCircularUseCaseInput { Id = id }),
            "Đã xuất bản: các công ty chọn được thông tư này cho AI."));

    // POST api/v1/platform/circulars/{id}/default
    [HttpPost("{id:guid}/default")]
    [HasPermission(Permissions.Platform.CatalogManage)]
    public async Task<ActionResult<ApiResponse<CircularDetailDto>>> SetDefault(
        Guid id,
        [FromServices] IUseCase<SetDefaultPlatformCircularUseCaseInput, CircularDetailDto> useCase) =>
        Ok(ApiResponse<CircularDetailDto>.Ok(await useCase.ExecuteAsync(new SetDefaultPlatformCircularUseCaseInput { Id = id }),
            "Đã đặt làm thông tư mặc định."));

    // POST api/v1/platform/circulars/{id}/archive — "delete" archives
    [HttpPost("{id:guid}/archive")]
    [HasPermission(Permissions.Platform.CatalogManage)]
    public async Task<ActionResult<ApiResponse<CircularDetailDto>>> Archive(
        Guid id,
        [FromServices] IUseCase<ArchivePlatformCircularUseCaseInput, CircularDetailDto> useCase) =>
        Ok(ApiResponse<CircularDetailDto>.Ok(await useCase.ExecuteAsync(new ArchivePlatformCircularUseCaseInput { Id = id }),
            "Đã ngừng dùng thông tư."));

    // POST api/v1/platform/circulars/{id}/restore
    [HttpPost("{id:guid}/restore")]
    [HasPermission(Permissions.Platform.CatalogManage)]
    public async Task<ActionResult<ApiResponse<CircularDetailDto>>> Restore(
        Guid id,
        [FromServices] IUseCase<RestorePlatformCircularUseCaseInput, CircularDetailDto> useCase) =>
        Ok(ApiResponse<CircularDetailDto>.Ok(await useCase.ExecuteAsync(new RestorePlatformCircularUseCaseInput { Id = id }),
            "Đã dùng lại thông tư."));
}
