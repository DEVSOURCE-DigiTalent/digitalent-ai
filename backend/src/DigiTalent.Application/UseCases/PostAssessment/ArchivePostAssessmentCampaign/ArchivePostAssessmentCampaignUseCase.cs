using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>"Xóa" = archive (no hard delete): a draft, a closed or a cancelled campaign leaves the list.</summary>
public class ArchivePostAssessmentCampaignUseCase : IUseCase<ArchivePostAssessmentCampaignUseCaseInput, bool>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly IAuditService _audit;

    public ArchivePostAssessmentCampaignUseCase(IApplicationDbContext context, PostAssessmentAccess access, IAuditService audit)
    {
        _context = context;
        _access = access;
        _audit = audit;
    }

    public async Task<bool> ExecuteAsync(ArchivePostAssessmentCampaignUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var (name, oldStatus) = await _context.InSerializableTransactionAsync(() => ArchiveAsync(organizationId, input.CampaignId));

        await _audit.LogAsync(PostAssessments.AuditAction.CampaignArchived, PostAssessments.CampaignEntity, input.CampaignId,
            oldValues: new { status = oldStatus }, newValues: new { Status = Statuses.PostAssessmentCampaign.Archived }, entityLabel: name);
        return true;
    }

    private async Task<(string Name, string OldStatus)> ArchiveAsync(Guid organizationId, Guid campaignId)
    {
        var campaign = await _access.CampaignForUpdateAsync(organizationId, campaignId);
        if (campaign.Status == Statuses.PostAssessmentCampaign.Archived)
        {
            throw new ConflictException("Đợt đã được lưu trữ.", "status", "CAMPAIGN_ARCHIVED");
        }
        if (campaign.Status is not (Statuses.PostAssessmentCampaign.Draft or Statuses.PostAssessmentCampaign.Closed
            or Statuses.PostAssessmentCampaign.Cancelled))
        {
            throw new ConflictException("Đợt đang chạy: hủy đợt trước khi lưu trữ.", "status", "CAMPAIGN_RUNNING");
        }

        var oldStatus = campaign.Status;
        campaign.Status = Statuses.PostAssessmentCampaign.Archived;
        await _context.SaveChangesAsync();
        return (campaign.Name, oldStatus);
    }
}
