using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>OW-49: the owner saves a new campaign as a draft (nobody else sees it until it is opened).</summary>
public class CreatePostAssessmentCampaignUseCase : IUseCase<CreatePostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCampaignForm _form;
    private readonly PostAssessmentCampaignReader _reader;
    private readonly IAuditService _audit;

    public CreatePostAssessmentCampaignUseCase(IApplicationDbContext context, ICurrentUser currentUser, PostAssessmentAccess access,
        PostAssessmentCampaignForm form, PostAssessmentCampaignReader reader, IAuditService audit)
    {
        _context = context;
        _currentUser = currentUser;
        _access = access;
        _form = form;
        _reader = reader;
        _audit = audit;
    }

    public async Task<PostAssessmentCampaignDetailDto> ExecuteAsync(CreatePostAssessmentCampaignUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var values = await _form.CheckAsync(organizationId, input);

        var campaign = new PostAssessmentCampaign
        {
            OrganizationId = organizationId,
            Status = Statuses.PostAssessmentCampaign.Draft,
            CreatedByUserId = _currentUser.UserId ?? throw new ForbiddenException("Cần đăng nhập."),
        };
        _context.PostAssessmentCampaigns.Add(campaign);
        _form.ApplyDraft(campaign, values);
        await _context.SaveChangesAsync();

        await _audit.LogAsync(PostAssessments.AuditAction.CampaignCreated, PostAssessments.CampaignEntity, campaign.Id,
            newValues: new { campaign.Name }, entityLabel: campaign.Name);
        return await _reader.DetailAsync(organizationId, campaign.Id);
    }
}
