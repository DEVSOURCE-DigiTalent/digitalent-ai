using DigiTalent.Domain.Common;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Table news_articles (schema v3.15): one article read from a <see cref="NewsSource"/> feed — only the title, a short
/// plain-text summary, the link and the picture link; the full text stays on the publisher's site. Topics, competency
/// domains and stories are worked out when the page is read (so a better word list applies to every article at once).
/// </summary>
public class NewsArticle : BaseEntity
{
    public Guid SourceId { get; set; }

    /// <summary>The publisher's link (http / https only).</summary>
    public string Url { get; set; } = string.Empty;

    /// <summary>SHA-256 (hex) of the normalized link: one row per article, whatever feed it came through again.</summary>
    public string UrlKey { get; set; } = string.Empty;

    public string Title { get; set; } = string.Empty;

    /// <summary>Plain text, HTML removed, at most 1000 characters.</summary>
    public string? Summary { get; set; }
    public string? ImageUrl { get; set; }

    public DateTimeOffset PublishedAt { get; set; }
    public DateTimeOffset FetchedAt { get; set; }

    /// <summary><see cref="Statuses.NewsArticle"/>: HIDDEN articles are kept but never shown.</summary>
    public string Status { get; set; } = Statuses.NewsArticle.Visible;
}
