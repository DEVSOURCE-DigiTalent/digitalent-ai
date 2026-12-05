namespace DigiTalent.Application.Common.Interfaces;

/// <summary>
/// Reads one RSS / Atom feed of a news source (Infrastructure: HTTP + XML). Never throws for a bad feed: the result says
/// why it failed, so one broken source does not stop the others.
/// </summary>
public interface INewsFeedReader
{
    /// <param name="feedUrl">The source's feed link (http / https).</param>
    /// <param name="defaultOffset">Time zone of dates written without one (Vietnamese feeds: +07:00).</param>
    Task<NewsFeedResult> ReadAsync(string feedUrl, TimeSpan defaultOffset, CancellationToken cancellationToken);
}

/// <summary>One item of a feed: plain-text title and summary (HTML removed), absolute links.</summary>
public sealed record NewsFeedItem(string Title, string Url, string? Summary, string? ImageUrl, DateTimeOffset? PublishedAt);

public sealed record NewsFeedResult(bool Succeeded, IReadOnlyList<NewsFeedItem> Items, string? Error)
{
    public static NewsFeedResult Ok(IReadOnlyList<NewsFeedItem> items) => new(true, items, null);
    public static NewsFeedResult Fail(string error) => new(false, Array.Empty<NewsFeedItem>(), error);
}
