using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// OW-50 (spec §6.1): a draft changes freely; once opened only the name, the objective and the departments change, and the
/// deadlines move later. A department added gets its task (opened at once when the campaign runs) while the assign due date
/// is ahead; a department removed loses it, unless its head already handed out the paper. An opened campaign keeps an
/// objective and at least one department.
/// </summary>
public class UpdatePostAssessmentCampaignUseCase : IUseCase<UpdatePostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto>
{
    public const string NotEditableMessage = "Đợt đã đóng, hủy hoặc lưu trữ: không sửa được.";
    public const string ChangedMessage = "Đợt vừa được sửa ở nơi khác. Tải lại trang để xem bản mới rồi sửa tiếp.";

    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCampaignForm _form;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentCampaignReader _reader;
    private readonly TimeProvider _clock;

    public UpdatePostAssessmentCampaignUseCase(IApplicationDbContext context, PostAssessmentAccess access,
        PostAssessmentCampaignForm form, PostAssessmentTasks tasks, PostAssessmentCampaignReader reader, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _form = form;
        _tasks = tasks;
        _reader = reader;
        _clock = clock;
    }

    public async Task<PostAssessmentCampaignDetailDto> ExecuteAsync(UpdatePostAssessmentCampaignUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        await _context.InSerializableTransactionAsync(() => UpdateAsync(organizationId, input));
        return await _reader.DetailAsync(organizationId, input.CampaignId);
    }

    private async Task<bool> UpdateAsync(Guid organizationId, UpdatePostAssessmentCampaignUseCaseInput input)
    {
        var campaign = await _access.CampaignForUpdateAsync(organizationId, input.CampaignId);
        if (campaign.Status is not (Statuses.PostAssessmentCampaign.Draft or Statuses.PostAssessmentCampaign.Scheduled
            or Statuses.PostAssessmentCampaign.Open))
        {
            throw new ConflictException(NotEditableMessage, "status", "CAMPAIGN_NOT_EDITABLE");
        }
        if (input.ExpectedUpdatedAt is { } expected && expected != campaign.UpdatedAt)
        {
            throw new ConflictException(ChangedMessage, "updatedAt", "CAMPAIGN_CHANGED");
        }

        var values = await _form.CheckAsync(organizationId, input, campaign.Departments.Select(d => d.DepartmentId).ToList());
        if (!PostAssessmentCampaignForm.SameName(campaign.Name, values.Name))
        {
            await _form.EnsureNameIsFreeAsync(organizationId, values.Name, campaign.Id);
        }
        var now = _clock.GetUtcNow();
        if (campaign.Status == Statuses.PostAssessmentCampaign.Draft)
        {
            // a start day kept as saved may have gone by (opening asks for a new one); a new one is today or later
            if (values.StartsAt != campaign.StartsAt)
            {
                PostAssessmentCampaignForm.EnsureStartNotPast(input.StartDate, now);
            }
            _form.ApplyDraft(campaign, values);
        }
        else
        {
            _form.ApplyOpened(campaign, values, now);
            var withdrawn = campaign.Tasks
                .Where(t => t.DepartmentId is { } id && !values.DepartmentIds.Contains(id) && !t.HandledByOwner
                            && t.Status == Statuses.PostAssessmentTask.Open)
                .ToList();
            var opened = _tasks.Sync(campaign, now);
            await _tasks.NotifyOpenedAsync(campaign, opened);
            await _tasks.NotifyWithdrawnAsync(campaign, withdrawn, takenOver: false, _access.CallerUserId);
        }
        // Courses and departments are rows of their own: the campaign itself is marked changed too (ExpectedUpdatedAt).
        campaign.UpdatedAt = now;
        await _context.SaveChangesAsync();
        return true;
    }
}
