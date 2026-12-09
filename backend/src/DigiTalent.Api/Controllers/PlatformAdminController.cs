using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Platform.Courses;
using DigiTalent.Application.UseCases.Platform.Organizations;
using DigiTalent.Application.UseCases.Platform.Overview;
using DigiTalent.Application.UseCases.Platform.Users;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// Platform Admin console (Pulse redesign, docs/ui-redesign/16 §12.4 and §12.6): overview, the six-domain Digital AI
/// standard, the 18 standard courses, organizations, users, course orders and the audit log, across every organization.
/// </summary>
[ApiController]
[Route("api/v1/platform")]
public class PlatformAdminController : ControllerBase
{
    // GET api/v1/platform/overview
    [HttpGet("overview")]
    [HasPermission(Permissions.Platform.OrganizationRead)]
    public async Task<ActionResult<ApiResponse<GetPlatformOverviewUseCaseOutput>>> GetOverview(
        [FromServices] IUseCase<GetPlatformOverviewUseCaseInput, GetPlatformOverviewUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(new GetPlatformOverviewUseCaseInput());
        return Ok(ApiResponse<GetPlatformOverviewUseCaseOutput>.Ok(result));
    }

    // ----- Courses -----------------------------------------------------------------------------

    // GET api/v1/platform/courses — published courses with prices and purchase counts (frameworks and versions: PlatformCatalogController)
    [HttpGet("courses")]
    [HasPermission(Permissions.Platform.CatalogRead)]
    public async Task<ActionResult<ApiResponse<GetPlatformCoursesUseCaseOutput>>> GetCourses(
        [FromServices] IUseCase<GetPlatformCoursesUseCaseInput, GetPlatformCoursesUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(new GetPlatformCoursesUseCaseInput());
        return Ok(ApiResponse<GetPlatformCoursesUseCaseOutput>.Ok(result));
    }

    // ----- Organizations -----------------------------------------------------------------------

    // GET api/v1/platform/organizations?search=&status=&stage=&pageIndex=&pageSize=
    [HttpGet("organizations")]
    [HasPermission(Permissions.Platform.OrganizationRead)]
    public async Task<ActionResult<ApiResponse<GetPlatformOrganizationsUseCaseOutput>>> GetOrganizations(
        [FromQuery] GetPlatformOrganizationsUseCaseInput input,
        [FromServices] IUseCase<GetPlatformOrganizationsUseCaseInput, GetPlatformOrganizationsUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<GetPlatformOrganizationsUseCaseOutput>.Ok(result));
    }

    // GET api/v1/platform/organizations/{id}
    [HttpGet("organizations/{id:guid}")]
    [HasPermission(Permissions.Platform.OrganizationRead)]
    public async Task<ActionResult<ApiResponse<PlatformOrganizationDetailOutput>>> GetOrganization(
        Guid id,
        [FromServices] IUseCase<GetPlatformOrganizationDetailUseCaseInput, PlatformOrganizationDetailOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(new GetPlatformOrganizationDetailUseCaseInput { Id = id });
        return Ok(ApiResponse<PlatformOrganizationDetailOutput>.Ok(result));
    }


    // POST api/v1/platform/organizations/{id}/suspend — body { reason }
    [HttpPost("organizations/{id:guid}/suspend")]
    [HasPermission(Permissions.Platform.OrganizationManage)]
    public Task<ActionResult<ApiResponse<PlatformOrganizationDetailOutput>>> SuspendOrganization(
        Guid id,
        [FromBody] ChangePlatformOrganizationStatusUseCaseInput input,
        [FromServices] IUseCase<ChangePlatformOrganizationStatusUseCaseInput, PlatformOrganizationDetailOutput> useCase) =>
        ChangeOrganizationStatus(id, true, input, useCase, "Organization suspended.");

    // POST api/v1/platform/organizations/{id}/restore — body { reason }
    [HttpPost("organizations/{id:guid}/restore")]
    [HasPermission(Permissions.Platform.OrganizationManage)]
    public Task<ActionResult<ApiResponse<PlatformOrganizationDetailOutput>>> RestoreOrganization(
        Guid id,
        [FromBody] ChangePlatformOrganizationStatusUseCaseInput input,
        [FromServices] IUseCase<ChangePlatformOrganizationStatusUseCaseInput, PlatformOrganizationDetailOutput> useCase) =>
        ChangeOrganizationStatus(id, false, input, useCase, "Organization restored.");

    private async Task<ActionResult<ApiResponse<PlatformOrganizationDetailOutput>>> ChangeOrganizationStatus(
        Guid id,
        bool suspend,
        ChangePlatformOrganizationStatusUseCaseInput input,
        IUseCase<ChangePlatformOrganizationStatusUseCaseInput, PlatformOrganizationDetailOutput> useCase,
        string message)
    {
        input.OrganizationId = id;
        input.Suspend = suspend;
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<PlatformOrganizationDetailOutput>.Ok(result, message));
    }

    // ----- Users -------------------------------------------------------------------------------

    // GET api/v1/platform/users?search=&role=&status=&trial=&organizationId=&pageIndex=&pageSize=
    [HttpGet("users")]
    [HasPermission(Permissions.Platform.UserRead)]
    public async Task<ActionResult<ApiResponse<GetPlatformUsersUseCaseOutput>>> GetUsers(
        [FromQuery] GetPlatformUsersUseCaseInput input,
        [FromServices] IUseCase<GetPlatformUsersUseCaseInput, GetPlatformUsersUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<GetPlatformUsersUseCaseOutput>.Ok(result));
    }

    // GET api/v1/platform/users/{id}
    [HttpGet("users/{id:guid}")]
    [HasPermission(Permissions.Platform.UserRead)]
    public async Task<ActionResult<ApiResponse<PlatformUserDetailOutput>>> GetUser(
        Guid id,
        [FromServices] IUseCase<GetPlatformUserDetailUseCaseInput, PlatformUserDetailOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(new GetPlatformUserDetailUseCaseInput { Id = id });
        return Ok(ApiResponse<PlatformUserDetailOutput>.Ok(result));
    }

    // POST api/v1/platform/users/{id}/lock — body { reason }
    [HttpPost("users/{id:guid}/lock")]
    [HasPermission(Permissions.Platform.UserManage)]
    public Task<ActionResult<ApiResponse<PlatformUserDetailOutput>>> LockUser(
        Guid id,
        [FromBody] ChangePlatformUserLockUseCaseInput input,
        [FromServices] IUseCase<ChangePlatformUserLockUseCaseInput, PlatformUserDetailOutput> useCase) =>
        ChangeUserLock(id, true, input, useCase, "User locked.");

    // POST api/v1/platform/users/{id}/unlock — body { reason }
    [HttpPost("users/{id:guid}/unlock")]
    [HasPermission(Permissions.Platform.UserManage)]
    public Task<ActionResult<ApiResponse<PlatformUserDetailOutput>>> UnlockUser(
        Guid id,
        [FromBody] ChangePlatformUserLockUseCaseInput input,
        [FromServices] IUseCase<ChangePlatformUserLockUseCaseInput, PlatformUserDetailOutput> useCase) =>
        ChangeUserLock(id, false, input, useCase, "User unlocked.");

    // POST api/v1/platform/users/{id}/password-reset — e-mails the account a reset link (PA-08)
    [HttpPost("users/{id:guid}/password-reset")]
    [HasPermission(Permissions.Platform.UserManage)]
    public async Task<ActionResult<ApiResponse<SendPlatformUserPasswordResetUseCaseOutput>>> SendUserPasswordReset(
        Guid id,
        [FromServices] IUseCase<SendPlatformUserPasswordResetUseCaseInput, SendPlatformUserPasswordResetUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(new SendPlatformUserPasswordResetUseCaseInput { UserId = id });
        return Ok(ApiResponse<SendPlatformUserPasswordResetUseCaseOutput>.Ok(result, "Password reset link sent."));
    }

    private async Task<ActionResult<ApiResponse<PlatformUserDetailOutput>>> ChangeUserLock(
        Guid id,
        bool lockUser,
        ChangePlatformUserLockUseCaseInput input,
        IUseCase<ChangePlatformUserLockUseCaseInput, PlatformUserDetailOutput> useCase,
        string message)
    {
        input.UserId = id;
        input.Lock = lockUser;
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<PlatformUserDetailOutput>.Ok(result, message));
    }

    // ----- Commerce and audit ------------------------------------------------------------------

    // GET api/v1/platform/commerce?kind=&search=&pageIndex=&pageSize=
    [HttpGet("commerce")]
    [HasPermission(Permissions.Platform.CommerceRead)]
    public async Task<ActionResult<ApiResponse<GetPlatformCommerceUseCaseOutput>>> GetCommerce(
        [FromQuery] GetPlatformCommerceUseCaseInput input,
        [FromServices] IUseCase<GetPlatformCommerceUseCaseInput, GetPlatformCommerceUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<GetPlatformCommerceUseCaseOutput>.Ok(result));
    }

    // GET api/v1/platform/audit-logs?scope=platform|all&action=&search=&pageIndex=&pageSize=
    [HttpGet("audit-logs")]
    [HasPermission(Permissions.System.AuditLogReadSystem)]
    public async Task<ActionResult<ApiResponse<GetPlatformAuditLogsUseCaseOutput>>> GetAuditLogs(
        [FromQuery] GetPlatformAuditLogsUseCaseInput input,
        [FromServices] IUseCase<GetPlatformAuditLogsUseCaseInput, GetPlatformAuditLogsUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<GetPlatformAuditLogsUseCaseOutput>.Ok(result));
    }
}
