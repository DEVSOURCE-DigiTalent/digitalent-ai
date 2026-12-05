namespace DigiTalent.Application.UseCases.News;

/// <summary>Settings section "DigitalNews" (bound by Infrastructure; these defaults apply without it).</summary>
public sealed class DigitalNewsOptions
{
    public const string SectionName = "DigitalNews";

    /// <summary>False = the sources are never read in the background (tests, offline installs).</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>The background reads the sources every this many minutes.</summary>
    public int RefreshMinutes { get; set; } = 120;

    /// <summary>"Cập nhật ngay" waits at least this long after the last read (the publishers' servers are not ours).</summary>
    public int ManualCooldownMinutes { get; set; } = 10;

    /// <summary>One feed may take this long before it counts as failed.</summary>
    public int FeedTimeoutSeconds { get; set; } = 20;

    /// <summary>
    /// An AI trend analysis is served this long even when news came in after it (one analysis for every organization):
    /// the AI is asked again at most this often per window and question.
    /// </summary>
    public int AiInsightMinutes { get; set; } = 120;

    /// <summary>The AI may take this long to answer before the page says it is unavailable.</summary>
    public int AiTimeoutSeconds { get; set; } = 90;

    /// <summary>Questions about a search ("Hỏi AI về …") one person may send per hour that are not answered from the cache.</summary>
    public int AiQuestionsPerHour { get; set; } = 12;
}
