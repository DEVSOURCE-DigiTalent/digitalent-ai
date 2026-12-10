using System.Text.Json.Serialization;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class UpdatePostAssessmentCampaignUseCaseInput : PostAssessmentCampaignFormInput
{
    /// <summary>From the route.</summary>
    [JsonIgnore]
    public Guid CampaignId { get; set; }
}
