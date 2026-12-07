namespace DigiTalent.Application.UseCases.ReportStudio.SuggestInsight;

public interface IReportStudioInsightProvider
{
    bool IsConfigured { get; }
    Task<string?> SuggestAsync(string aggregateSummary, CancellationToken cancellationToken = default);
}
