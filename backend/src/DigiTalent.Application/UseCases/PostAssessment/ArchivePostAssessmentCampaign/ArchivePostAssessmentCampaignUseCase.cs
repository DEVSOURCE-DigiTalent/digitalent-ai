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
        var campaign = await _access.CampaignForUpdateAsync(organizationId, input.CampaignId);
        if (campaign.Status is not (Statuses.PostAssessmentCampaign.Draft or Statuses.PostAssessmentCampaign.Closed
            or Statuses.PostAssessmentCampaign.Cancelled))
        {
            throw new ConflictException("Đợt đang chạy: hủy đợt trước khi lưu trữ.", "status", "CAMPAIGN_RUNNING");
        }

        var oldStatus = campaign.Status;
        campaign.Status = Statuses.PostAssessmentCampaign.Archived;
        await _context.SaveChangesAsync();

        await _audit.LogAsync(PostAssessments.AuditAction.CampaignArchived, PostAssessments.CampaignEntity, campaign.Id,
            oldValues: new { status = oldStatus }, newValues: new { campaign.Status }, entityLabel: campaign.Name);
        return true;
    }
}
