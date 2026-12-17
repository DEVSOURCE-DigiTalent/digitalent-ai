using System.Text.Json.Serialization;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class SetPostAssessmentTaskHandlerUseCaseInput
{
    [JsonIgnore]
    public Guid CampaignId { get; set; }
    [JsonIgnore]
    public Guid TaskId { get; set; }
    /// <summary>true = the owner does the department's work; false = back to the department's head. Required.</summary>
    public bool? ByOwner { get; set; }
}
