namespace DigiTalent.Application.UseCases.News.RefreshDigitalNews;

public class RefreshDigitalNewsUseCaseOutput
{
    /// <summary>True when the sources were read now.</summary>
    public bool Refreshed { get; set; }

    /// <summary>Why not: COOLDOWN (read a few minutes ago) or RUNNING (a read is under way).</summary>
    public string? Reason { get; set; }

    /// <summary>With COOLDOWN: from when a new read may be asked.</summary>
    public DateTimeOffset? NextAllowedAt { get; set; }

    public DateTimeOffset? LastRefreshAt { get; set; }
    public int Sources { get; set; }
    public int Succeeded { get; set; }
    public int Failed { get; set; }
    public int NewArticles { get; set; }
}
