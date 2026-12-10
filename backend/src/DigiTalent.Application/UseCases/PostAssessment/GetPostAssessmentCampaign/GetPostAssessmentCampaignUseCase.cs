using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetPostAssessmentCampaignUseCaseInput
{
    public Guid CampaignId { get; set; }
}

/// <summary>OW-51: a campaign (a head only sees a campaign where they have a task, and only their tasks).</summary>
public class GetPostAssessmentCampaignUseCase : IUseCase<GetPostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto>
{
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCampaignReader _reader;

    public GetPostAssessmentCampaignUseCase(PostAssessmentAccess access, PostAssessmentCampaignReader reader)
    {
        _access = access;
        _reader = reader;
    }

    public async Task<PostAssessmentCampaignDetailDto> ExecuteAsync(GetPostAssessmentCampaignUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        return await _reader.DetailAsync(organizationId, input.CampaignId);
    }
}
