using DigiTalent.Application.Common;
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
    private readonly TimeProvider _clock;

    public CreatePostAssessmentCampaignUseCase(IApplicationDbContext context, ICurrentUser currentUser, PostAssessmentAccess access,
        PostAssessmentCampaignForm form, PostAssessmentCampaignReader reader, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _currentUser = currentUser;
        _access = access;
        _form = form;
        _reader = reader;
        _audit = audit;
        _clock = clock;
    }

    public async Task<PostAssessmentCampaignDetailDto> ExecuteAsync(CreatePostAssessmentCampaignUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var userId = _currentUser.UserId ?? throw new ForbiddenException("Cần đăng nhập.");
        var (id, name) = await _context.InSerializableTransactionAsync(() => CreateAsync(organizationId, userId, input));

        await _audit.LogAsync(PostAssessments.AuditAction.CampaignCreated, PostAssessments.CampaignEntity, id,
            newValues: new { Name = name }, entityLabel: name);
        return await _reader.DetailAsync(organizationId, id);
    }

    private async Task<(Guid Id, string Name)> CreateAsync(Guid organizationId, Guid userId, CreatePostAssessmentCampaignUseCaseInput input)
    {
        var values = await _form.CheckAsync(organizationId, input);
        PostAssessmentCampaignForm.EnsureStartNotPast(input.StartDate, _clock.GetUtcNow());
        await _form.EnsureNameIsFreeAsync(organizationId, values.Name);

        var campaign = new PostAssessmentCampaign
        {
            OrganizationId = organizationId,
            Status = Statuses.PostAssessmentCampaign.Draft,
            CreatedByUserId = userId,
        };
        _context.PostAssessmentCampaigns.Add(campaign);
        _form.ApplyDraft(campaign, values);
        await _context.SaveChangesAsync();
        return (campaign.Id, campaign.Name);
    }
}
