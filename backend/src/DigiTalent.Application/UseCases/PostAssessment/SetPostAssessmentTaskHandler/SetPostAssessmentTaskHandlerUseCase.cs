using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// "Tôi làm thay" / "Trả lại cho trưởng phòng" on a department task. Handing it back needs a head who can sign in
/// (409 NO_DEPARTMENT_MANAGER); whoever takes an open task is told, and so is the head who loses it.
/// </summary>
public class SetPostAssessmentTaskHandlerUseCase : IUseCase<SetPostAssessmentTaskHandlerUseCaseInput, PostAssessmentCampaignDetailDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentCampaignReader _reader;
    private readonly IAuditService _audit;

    public SetPostAssessmentTaskHandlerUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentTasks tasks,
        PostAssessmentCampaignReader reader, IAuditService audit)
    {
        _context = context;
        _access = access;
        _tasks = tasks;
        _reader = reader;
        _audit = audit;
    }

    public async Task<PostAssessmentCampaignDetailDto> ExecuteAsync(SetPostAssessmentTaskHandlerUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var byOwner = input.ByOwner == true;
        var campaignName = await _context.InSerializableTransactionAsync(() => ChangeAsync(organizationId, input, byOwner));
        if (campaignName != null)
        {
            await _audit.LogAsync(PostAssessments.AuditAction.HandlerChanged, PostAssessments.TaskEntity, input.TaskId,
                oldValues: new { handledByOwner = !byOwner }, newValues: new { handledByOwner = byOwner }, entityLabel: campaignName);
        }
        return await _reader.DetailAsync(organizationId, input.CampaignId);
    }

    /// <returns>The campaign's name; null when the task is already with that person (nothing changes).</returns>
    private async Task<string?> ChangeAsync(Guid organizationId, SetPostAssessmentTaskHandlerUseCaseInput input, bool byOwner)
    {
        var campaign = await _access.CampaignForUpdateAsync(organizationId, input.CampaignId);
        var task = campaign.Tasks.FirstOrDefault(t => t.Id == input.TaskId)
                   ?? throw new NotFoundException(PostAssessmentAccess.TaskNotFoundMessage);
        if (campaign.Status is not (Statuses.PostAssessmentCampaign.Scheduled or Statuses.PostAssessmentCampaign.Open))
        {
            throw new ConflictException("Đợt không còn chạy.", "status", "CAMPAIGN_NOT_OPEN");
        }
        if (task.Kind != PostAssessments.TaskKind.Department
            || task.Status is not (Statuses.PostAssessmentTask.Waiting or Statuses.PostAssessmentTask.Open
                or Statuses.PostAssessmentTask.Assigned))
        {
            throw new ConflictException("Nhiệm vụ này không đổi người phụ trách được.", "taskId", "TASK_NOT_ACTIVE");
        }
        if (task.HandledByOwner == byOwner)
        {
            return null;
        }

        if (!byOwner)
        {
            var head = (await _tasks.HeadUsersAsync(organizationId, new[] { task.DepartmentId!.Value }))
                .GetValueOrDefault(task.DepartmentId!.Value);
            if (head?.UserId == null)
            {
                throw new ConflictException(head?.Name is { } blocked
                        ? $"Tài khoản của {blocked} đang bị khóa, chưa nhận lại nhiệm vụ được."
                        : "Bộ phận chưa có trưởng phòng đang hoạt động. Chọn trưởng phòng trước.",
                    "departmentId", "NO_DEPARTMENT_MANAGER");
            }
        }

        task.HandledByOwner = byOwner;
        if (task.Status == Statuses.PostAssessmentTask.Open)
        {
            await _tasks.NotifyOpenedAsync(campaign, new[] { task }, takenOverBy: _access.CallerUserId);
            if (byOwner)
            {
                await _tasks.NotifyWithdrawnAsync(campaign, new[] { task }, takenOver: true, _access.CallerUserId);
            }
        }
        await _context.SaveChangesAsync();
        return campaign.Name;
    }
}
