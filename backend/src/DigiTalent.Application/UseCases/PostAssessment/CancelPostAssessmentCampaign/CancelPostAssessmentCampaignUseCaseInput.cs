using System.Text.Json.Serialization;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class CancelPostAssessmentCampaignUseCaseInput
{
    [JsonIgnore]
    public Guid CampaignId { get; set; }
    public string Reason { get; set; } = string.Empty;
}
