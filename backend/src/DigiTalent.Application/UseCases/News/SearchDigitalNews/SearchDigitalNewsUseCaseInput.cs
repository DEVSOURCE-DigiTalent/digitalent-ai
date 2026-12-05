namespace DigiTalent.Application.UseCases.News.SearchDigitalNews;

public class SearchDigitalNewsUseCaseInput
{
    /// <summary>The words typed (2–120 characters; accents optional).</summary>
    public string Q { get; set; } = string.Empty;

    /// <summary>7, 30 or 90 days back.</summary>
    public int Days { get; set; } = 7;
}
