using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.ReportStudio;

internal static class ReportStudioScope
{
    public static async Task<string> RequireManagedDepartmentAsync(
        EmployeeScope scope, ICurrentUser user, Guid departmentId, CancellationToken cancellationToken = default)
    {
        if (!user.IsDepartmentManager || user.EmployeeId is not Guid managerId)
            throw new ForbiddenException("Chỉ quản lý phòng ban có thể sử dụng chức năng này.");

        return await scope.VisibleDepartments()
            .Where(d => d.Id == departmentId && d.ManagerEmployeeId == managerId && d.Status != Statuses.MasterData.Archived)
            .Select(d => d.Name)
            .SingleOrDefaultAsync(cancellationToken)
            ?? throw new NotFoundException("Không tìm thấy phòng ban trong phạm vi quản lý.");
    }
}
