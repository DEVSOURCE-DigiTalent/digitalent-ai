using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// "Mở đợt" (spec §5 step 2, R1–R2): a complete draft becomes OPEN when its start day has come, else SCHEDULED (the job
/// opens it then). Every participating department gets its task, plus the owner's "Các trưởng phòng" task; the heads are
/// told, a department without a head goes to the owner.
/// </summary>
public class OpenPostAssessmentCampaignUseCase : IUseCase<OpenPostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCampaignForm _form;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentCampaignReader _reader;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public OpenPostAssessmentCampaignUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentCampaignForm form,
        PostAssessmentTasks tasks, PostAssessmentCampaignReader reader, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _form = form;
        _tasks = tasks;
        _reader = reader;
        _audit = audit;
        _clock = clock;
    }

    public async Task<PostAssessmentCampaignDetailDto> ExecuteAsync(OpenPostAssessmentCampaignUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var (name, status, departments) = await _context.InSerializableTransactionAsync(() => OpenAsync(organizationId, input.CampaignId));

        await _audit.LogAsync(PostAssessments.AuditAction.CampaignOpened, PostAssessments.CampaignEntity, input.CampaignId,
            newValues: new { Status = status, departments }, entityLabel: name);
        return await _reader.DetailAsync(organizationId, input.CampaignId);
    }

    private async Task<(string Name, string Status, int Departments)> OpenAsync(Guid organizationId, Guid campaignId)
    {
        var campaign = await _access.CampaignForUpdateAsync(organizationId, campaignId);
        if (campaign.Status != Statuses.PostAssessmentCampaign.Draft)
        {
            throw new ConflictException(campaign.Status is Statuses.PostAssessmentCampaign.Scheduled or Statuses.PostAssessmentCampaign.Open
                ? "Đợt này đã được mở."
                : "Đợt đã đóng, hủy hoặc lưu trữ: không mở được.", "status", "CAMPAIGN_NOT_DRAFT");
        }

        if (!PostAssessmentText.HasWords(campaign.Objective))
        {
            throw new BadRequestException("Nhập mục tiêu của đợt trước khi mở.", "objective", "CAMPAIGN_INCOMPLETE");
        }
        if (campaign.Courses.Count == 0)
        {
            throw new BadRequestException("Chọn ít nhất một khóa học.", "courseCodes", "CAMPAIGN_INCOMPLETE");
        }
        if (campaign.Departments.Count == 0)
        {
            throw new BadRequestException("Chọn ít nhất một bộ phận tham gia.", "departmentIds", "CAMPAIGN_INCOMPLETE");
        }
        if (campaign.Criteria.Count == 0)
        {
            throw new BadRequestException("Thêm ít nhất một tiêu chí.", "criteria", "CAMPAIGN_INCOMPLETE");
        }
        await _form.CheckReferencesAsync(organizationId, campaign);
        await _form.EnsureNameIsFreeAsync(organizationId, campaign.Name, campaign.Id);

        var now = _clock.GetUtcNow();
        if (campaign.AssignDueAt <= now)
        {
            throw new BadRequestException("Hạn giao bài đã qua. Lùi các hạn rồi mở đợt.", "dates", "CAMPAIGN_DATES_INVALID");
        }

        campaign.Status = campaign.StartsAt <= now ? Statuses.PostAssessmentCampaign.Open : Statuses.PostAssessmentCampaign.Scheduled;
        campaign.OpenedAt = now;
        var opened = _tasks.Sync(campaign, now);
        await _tasks.NotifyOpenedAsync(campaign, opened);
        await _context.SaveChangesAsync();
        return (campaign.Name, campaign.Status, campaign.Departments.Count);
    }
}
