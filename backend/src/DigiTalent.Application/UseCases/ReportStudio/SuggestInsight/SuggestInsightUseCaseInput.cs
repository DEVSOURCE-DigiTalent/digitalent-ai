using System.Text.Json.Serialization;

namespace DigiTalent.Application.UseCases.ReportStudio.SuggestInsight;

public sealed record SuggestInsightUseCaseInput(Guid DepartmentId, Dictionary<string, decimal> Facts)
{
    [JsonIgnore]
    public CancellationToken CancellationToken { get; init; }
}
