using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Departments;

/// <summary>
/// Lưu trữ (archive) phòng ban — KHÔNG xóa cứng, vì lịch sử đào tạo/đánh giá còn tham chiếu tới.
/// Chỉ archive được khi không còn nhân viên, không còn phòng ban con đang hoạt động và không có nhiệm vụ của
/// một đợt đánh giá sau học đang chạy.
/// </summary>
public class ArchiveDepartmentUseCase : IUseCase<ArchiveDepartmentUseCaseInput, ArchiveDepartmentUseCaseOutput>
{
    public const string InRunningAssessmentMessage =
        "Bộ phận đang tham gia một đợt đánh giá sau học. Bỏ bộ phận khỏi đợt (hoặc hủy đợt) trước khi lưu trữ.";

    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly IAuditService _auditService;

    public ArchiveDepartmentUseCase(IApplicationDbContext context, ICurrentUser currentUser, IAuditService auditService)
    {
        _context = context;
        _currentUser = currentUser;
        _auditService = auditService;
    }

    public async Task<ArchiveDepartmentUseCaseOutput> ExecuteAsync(ArchiveDepartmentUseCaseInput input)
    {
        var organizationId = _currentUser.GetRequiredOrganizationId();
        // Serializable: một đợt đánh giá mở đúng lúc này không để lại nhiệm vụ ở phòng ban vừa lưu trữ
        var archivedName = await _context.InSerializableTransactionAsync(() => ArchiveAsync(organizationId, input.Id));
        if (archivedName != null)
        {
            await _auditService.LogAsync("DEPARTMENT_ARCHIVED", "departments", input.Id, entityLabel: archivedName);
        }
        return new ArchiveDepartmentUseCaseOutput { Id = input.Id };
    }

    /// <returns>Tên phòng ban vừa lưu trữ; null khi phòng ban đã lưu trữ từ trước.</returns>
    private async Task<string?> ArchiveAsync(Guid organizationId, Guid departmentId)
    {
        // 1. Tìm phòng ban trong tổ chức của người gọi
        var department = await _context.Departments
            .FirstOrDefaultAsync(d => d.Id == departmentId && d.OrganizationId == organizationId);
        if (department == null)
        {
            throw new NotFoundException($"Department '{departmentId}' not found.");
        }

        if (department.Status == Statuses.MasterData.Archived)
        {
            return null;
        }

        // 2. Còn nhân viên (chưa archive) → không cho archive
        var hasEmployees = await _context.Employees
            .AnyAsync(e => e.DepartmentId == department.Id && e.Status != Statuses.Employee.Archived);
        if (hasEmployees)
        {
            throw new ConflictException("Department still has employees. Transfer them before archiving.");
        }

        // 3. Còn phòng ban con chưa archive → không cho archive
        var hasActiveChildren = await _context.Departments
            .AnyAsync(d => d.ParentDepartmentId == department.Id && d.Status != Statuses.MasterData.Archived);
        if (hasActiveChildren)
        {
            throw new ConflictException("Department still has sub-departments. Archive or move them first.");
        }

        // 4. Còn nhiệm vụ đánh giá sau học đang chạy → bỏ bộ phận khỏi đợt (hoặc hủy đợt) trước,
        //    nếu không nhiệm vụ treo ở một bộ phận không ai nhận được nữa.
        var inRunningAssessment = await _context.PostAssessmentManagerTasks
            .AnyAsync(t => t.DepartmentId == department.Id
                           && (t.Status == Statuses.PostAssessmentTask.Waiting || t.Status == Statuses.PostAssessmentTask.Open
                               || t.Status == Statuses.PostAssessmentTask.Assigned));
        if (inRunningAssessment)
        {
            throw new ConflictException(InRunningAssessmentMessage, "id", "DEPARTMENT_IN_ASSESSMENT");
        }

        // 5. Đổi trạng thái rồi lưu (vị trí dùng chung mọi phòng ban, không thuộc phòng ban nào)
        department.Status = Statuses.MasterData.Archived;
        await _context.SaveChangesAsync();
        return department.Name;
    }
}
