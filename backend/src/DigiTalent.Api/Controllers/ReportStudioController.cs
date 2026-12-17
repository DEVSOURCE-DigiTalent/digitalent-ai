using System.ComponentModel.DataAnnotations;
using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Organization.Workforce;
using DigiTalent.Application.UseCases.Reports.GetCourseProgress;
using DigiTalent.Application.UseCases.Reports.GetLearningActivity;
using DigiTalent.Application.UseCases.ReportStudio;
using DigiTalent.Application.UseCases.ReportStudio.ExportReport;
using DigiTalent.Application.UseCases.ReportStudio.SuggestInsight;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

[ApiController]
[Route("api/v1/report-studio")]
[HasPermission(Permissions.Dashboard.DepartmentRead)]
public sealed class ReportStudioController : ControllerBase
{
    [HttpGet("departments/{departmentId:guid}/learning-activity")]
    public async Task<ActionResult<ApiResponse<ReportStudioSource<GetLearningActivityOutput>>>> ReadLearning(
        Guid departmentId, [FromServices] ReportStudioDataReader reader, CancellationToken cancellationToken,
        [FromQuery, Range(1, 26)] int weeks = 8) =>
        Ok(ApiResponse<ReportStudioSource<GetLearningActivityOutput>>.Ok(
            await reader.ReadLearningAsync(departmentId, weeks, cancellationToken)));

    [HttpGet("departments/{departmentId:guid}/course-progress")]
    public async Task<ActionResult<ApiResponse<ReportStudioSource<GetCourseProgressOutput>>>> ReadCourses(
        Guid departmentId, [FromServices] ReportStudioDataReader reader, CancellationToken cancellationToken) =>
        Ok(ApiResponse<ReportStudioSource<GetCourseProgressOutput>>.Ok(
            await reader.ReadCoursesAsync(departmentId, cancellationToken)));

    [HttpGet("departments/{departmentId:guid}/competency")]
    [HasPermission(Permissions.Employee.Read)]
    public async Task<ActionResult<ApiResponse<ReportStudioSource<GetWorkforceDevelopmentOutput>>>> ReadCompetency(
        Guid departmentId, [FromServices] ReportStudioDataReader reader, CancellationToken cancellationToken) =>
        Ok(ApiResponse<ReportStudioSource<GetWorkforceDevelopmentOutput>>.Ok(
            await reader.ReadCompetencyAsync(departmentId, cancellationToken)));

    [HttpPost("insights")]
    [HasPermission(Permissions.Assistant.Chat)]
    [RequestSizeLimit(4096)]
    public async Task<ActionResult<ApiResponse<string>>> SuggestInsight(
        [FromBody] SuggestInsightUseCaseInput input,
        [FromServices] IUseCase<SuggestInsightUseCaseInput, string> useCase,
        CancellationToken cancellationToken)
    {
        var result = await useCase.ExecuteAsync(input with { CancellationToken = cancellationToken });
        return Ok(ApiResponse<string>.Ok(result));
    }

    [HttpPost("exports")]
    [HasPermission(Permissions.Dashboard.ReportExport)]
    [RequestSizeLimit(128 * 1024)]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Export(
        [FromBody] ExportReportUseCaseInput input,
        [FromServices] IUseCase<ExportReportUseCaseInput, ExportReportUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return result.Workbook is null
            ? NoContent()
            : File(result.Workbook, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "digitalent-report.xlsx");
    }
}
