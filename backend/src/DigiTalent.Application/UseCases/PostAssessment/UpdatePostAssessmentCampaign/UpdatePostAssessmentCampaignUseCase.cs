using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// OW-50 (spec §6.1): a draft changes freely; once opened only the name, the objective and the departments change, and the
/// deadlines move later. A department added gets its task (opened at once when the campaign runs); a department removed
/// loses it, unless its head already handed out the paper.
/// </summary>
public class UpdatePostAssessmentCampaignUseCase : IUseCase<UpdatePostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto>
{
    public const string NotEditableMessage = "Đợt đã đóng, hủy hoặc lưu trữ: không sửa được.";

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
        var campaign = await _access.CampaignForUpdateAsync(organizationId, input.CampaignId);
        if (campaign.Status is not (Statuses.PostAssessmentCampaign.Draft or Statuses.PostAssessmentCampaign.Scheduled
            or Statuses.PostAssessmentCampaign.Open))
        {
            throw new ConflictException(NotEditableMessage, "status", "CAMPAIGN_NOT_EDITABLE");
        }

        var values = await _form.CheckAsync(organizationId, input, campaign.Departments.Select(d => d.DepartmentId).ToList());
        if (campaign.Status == Statuses.PostAssessmentCampaign.Draft)
        {
            _form.ApplyDraft(campaign, values);
        }
        else
        {
            _form.ApplyOpened(campaign, values);
            var opened = _tasks.Sync(campaign, _clock.GetUtcNow());
            await _tasks.NotifyOpenedAsync(campaign, opened);
        }
        await _context.SaveChangesAsync();
        return await _reader.DetailAsync(organizationId, campaign.Id);
    }
}
