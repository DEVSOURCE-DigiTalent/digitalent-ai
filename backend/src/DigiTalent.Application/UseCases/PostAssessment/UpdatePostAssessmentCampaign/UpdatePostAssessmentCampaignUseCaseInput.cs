using System.Text.Json.Serialization;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class UpdatePostAssessmentCampaignUseCaseInput : PostAssessmentCampaignFormInput
{
    /// <summary>From the route.</summary>
    [JsonIgnore]
    public Guid CampaignId { get; set; }
    /// <summary>
    /// <c>updatedAt</c> of the campaign the form was filled from: when it changed since (another tab, another owner, the job
    /// opened it) → 409 CAMPAIGN_CHANGED instead of writing over it. Null = not checked.
    /// </summary>
    public DateTimeOffset? ExpectedUpdatedAt { get; set; }
}
