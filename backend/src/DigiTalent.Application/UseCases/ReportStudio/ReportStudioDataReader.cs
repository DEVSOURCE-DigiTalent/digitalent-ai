using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Organization.Workforce;
using DigiTalent.Application.UseCases.Reports.GetCourseProgress;
using DigiTalent.Application.UseCases.Reports.GetLearningActivity;

namespace DigiTalent.Application.UseCases.ReportStudio;

public sealed record ReportStudioSource<T>(Guid DepartmentId, T Data);

public sealed class ReportStudioDataReader(
    EmployeeScope scope,
    ICurrentUser user,
    GetLearningActivityUseCase learningActivity,
    GetCourseProgressUseCase courseProgress,
    IUseCase<GetWorkforceDevelopmentInput, GetWorkforceDevelopmentOutput> workforce)
{
    public async Task<ReportStudioSource<GetLearningActivityOutput>> ReadLearningAsync(
        Guid departmentId, int weeks, CancellationToken cancellationToken)
    {
        await ReportStudioScope.RequireManagedDepartmentAsync(scope, user, departmentId, cancellationToken);
        var employees = scope.VisibleEmployees().Where(e => e.DepartmentId == departmentId);
        var output = await learningActivity.ReadAsync(employees, weeks, includeRecent: false);
        return new(departmentId, output);
    }

    public async Task<ReportStudioSource<GetCourseProgressOutput>> ReadCoursesAsync(
        Guid departmentId, CancellationToken cancellationToken)
    {
        await ReportStudioScope.RequireManagedDepartmentAsync(scope, user, departmentId, cancellationToken);
        var employees = scope.VisibleEmployees().Where(e => e.DepartmentId == departmentId);
        var output = await courseProgress.ReadAsync(employees);
        return new(departmentId, output with { Learners = [] });
    }

    public async Task<ReportStudioSource<GetWorkforceDevelopmentOutput>> ReadCompetencyAsync(
        Guid departmentId, CancellationToken cancellationToken)
    {
        await ReportStudioScope.RequireManagedDepartmentAsync(scope, user, departmentId, cancellationToken);
        var output = await workforce.ExecuteAsync(new(departmentId, null));
        return new(departmentId, output);
    }
}
