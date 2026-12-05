using DigiTalent.Domain.Common;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Table news_sources (schema v3.15): one official source the digital-competency news page reads — a government body,
/// an international organization, a licensed newspaper, a research publisher or a technology company's own newsroom —
/// through its RSS / Atom feed. Seeded by <c>NewsSourceSeeder</c> (missing codes only, edits are kept).
/// </summary>
public class NewsSource : BaseEntity
{
    /// <summary>Stable code, e.g. "BAOCHINHPHU", "NIST"; unique.</summary>
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;

    /// <summary>Who stands behind it ("Văn phòng Chính phủ", "U.S. Department of Commerce").</summary>
    public string Publisher { get; set; } = string.Empty;

    /// <summary><see cref="DigitalNews.Kind"/>.</summary>
    public string Kind { get; set; } = DigitalNews.Kind.Press;

    /// <summary><see cref="DigitalNews.Region"/>: VN or INTL.</summary>
    public string Region { get; set; } = DigitalNews.Region.Vietnam;

    /// <summary>vi or en.</summary>
    public string Language { get; set; } = DigitalNews.Language.Vietnamese;

    public string HomeUrl { get; set; } = string.Empty;
    public string FeedUrl { get; set; } = string.Empty;

    /// <summary><see cref="DigitalNews.Scope"/>: FOCUSED keeps every article, MIXED only those about digital / AI topics.</summary>
    public string Scope { get; set; } = DigitalNews.Scope.Mixed;

    /// <summary><see cref="Statuses.NewsSource"/>.</summary>
    public string Status { get; set; } = Statuses.NewsSource.Active;

    public DateTimeOffset? LastCheckedAt { get; set; }
    public DateTimeOffset? LastSuccessAt { get; set; }

    /// <summary>Why the last read failed (short, no stack trace); null after a good read.</summary>
    public string? LastError { get; set; }
    public int ConsecutiveFailures { get; set; }
}
