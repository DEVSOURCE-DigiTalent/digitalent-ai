namespace DigiTalent.Application.UseCases.News.GetNewsAiInsight;

public class GetNewsAiInsightUseCaseInput
{
    /// <summary>7 or 30 days back.</summary>
    public int Days { get; set; } = 7;

    /// <summary>Only the articles about these words ("Hỏi AI về …"); empty = the whole bulletin.</summary>
    public string? Q { get; set; }
}
