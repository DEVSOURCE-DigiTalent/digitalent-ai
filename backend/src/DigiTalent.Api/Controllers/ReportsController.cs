using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Reports;
using DigiTalent.Application.UseCases.Reports.GetCourseProgress;
using DigiTalent.Application.UseCases.Reports.GetLearningActivity;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

[ApiController]
[Route("api/v1/intelligence")]
public class ReportsController : ControllerBase
{
    [HttpGet("dashboard")]
    [HasPermission(Permissions.Dashboard.HrCompanyRead, Permissions.Dashboard.DepartmentRead)]
    public async Task<ActionResult<ApiResponse<DashboardDto>>> GetDashboard(
        [FromServices] IUseCase<GetDashboardInput, DashboardDto> useCase)
    {
        var result = await useCase.ExecuteAsync(new GetDashboardInput());
        return Ok(ApiResponse<DashboardDto>.Ok(result));
    }

    [HttpGet("reports/overview")]
    [HasPermission(Permissions.Dashboard.HrCompanyRead, Permissions.Dashboard.ReportExport)]
    public async Task<ActionResult<ApiResponse<ReportsOverviewDto>>> GetReportsOverview(
        [FromQuery] GetReportsOverviewInput input,
        [FromServices] IUseCase<GetReportsOverviewInput, ReportsOverviewDto> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<ReportsOverviewDto>.Ok(result));
    }

    // GET api/v1/intelligence/reports/learning-activity[?weeks] — who learns now, courses finished, week by week (OW-01).
    [HttpGet("reports/learning-activity")]
    [HasPermission(Permissions.Dashboard.HrCompanyRead, Permissions.Dashboard.DepartmentRead)]
    public async Task<ActionResult<ApiResponse<GetLearningActivityOutput>>> GetLearningActivity(
        [FromQuery] GetLearningActivityInput input,
        [FromServices] IUseCase<GetLearningActivityInput, GetLearningActivityOutput> useCase)
    {
        return Ok(ApiResponse<GetLearningActivityOutput>.Ok(await useCase.ExecuteAsync(input)));
    }

    // GET api/v1/intelligence/reports/course-progress — how far people are in the courses the company has (OW-01, OW-21).
    [HttpGet("reports/course-progress")]
    [HasPermission(Permissions.Dashboard.HrCompanyRead, Permissions.Dashboard.DepartmentRead, Permissions.Intelligence.SkillGapRead)]
    public async Task<ActionResult<ApiResponse<GetCourseProgressOutput>>> GetCourseProgress(
        [FromServices] IUseCase<GetCourseProgressInput, GetCourseProgressOutput> useCase)
    {
        return Ok(ApiResponse<GetCourseProgressOutput>.Ok(await useCase.ExecuteAsync(new GetCourseProgressInput())));
    }
}
