using System.Globalization;
using System.Net;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using DigiTalent.Application.Common.Interfaces;

namespace DigiTalent.Infrastructure.NewsFeeds;

/// <summary>
/// Turns an RSS 2.0 / RSS 1.0 (RDF) / Atom document into plain items: HTML removed from titles and summaries, links made
/// absolute, the picture taken from the enclosure / media tags / first image of the description, dates read in the
/// forms the sources really use ("Sat, 05 Dec 2026 10:00:00 +0700", "2026-12-04T09:13:00+01:00", and the Vietnamese
/// portals' "12/5/2026 9:17:00 AM" in the source's time zone). DTDs are ignored and no external entity is resolved.
/// </summary>
public static partial class NewsFeedParser
{
    public const int MaxSummaryLength = 600;

    private static readonly XNamespace Atom = "http://www.w3.org/2005/Atom";
    private static readonly XNamespace Media = "http://search.yahoo.com/mrss/";
    private static readonly XNamespace Content = "http://purl.org/rss/1.0/modules/content/";
    private static readonly XNamespace Dc = "http://purl.org/dc/elements/1.1/";
    private static readonly XNamespace Rss1 = "http://purl.org/rss/1.0/";

    private static readonly string[] RfcFormats =
    {
        "ddd, d MMM yyyy HH:mm:ss zzz", "ddd, dd MMM yyyy HH:mm:ss zzz", "d MMM yyyy HH:mm:ss zzz",
        "dd MMM yyyy HH:mm:ss zzz", "ddd, d MMM yyyy HH:mm zzz", "ddd, dd MMM yyyy HH:mm zzz",
        "ddd, d MMM yyyy H:mm:ss zzz",
    };

    private static readonly string[] LocalFormats =
    {
        "M/d/yyyy h:mm:ss tt", "M/d/yyyy h:mm tt", "M/d/yyyy H:mm:ss", "M/d/yyyy H:mm", "yyyy-MM-dd HH:mm:ss",
        "yyyy-MM-dd HH:mm", "dd/MM/yyyy HH:mm:ss", "dd/MM/yyyy HH:mm",
    };

    public static XmlReaderSettings SafeSettings() => new()
    {
        DtdProcessing = DtdProcessing.Ignore,
        XmlResolver = null,
        CheckCharacters = false,
        IgnoreComments = true,
        IgnoreProcessingInstructions = true,
        MaxCharactersFromEntities = 1024,
        MaxCharactersInDocument = 20_000_000,
    };

    public static IReadOnlyList<NewsFeedItem> Parse(Stream xml, Uri feedUri, TimeSpan defaultOffset, int maxItems)
    {
        using var reader = XmlReader.Create(xml, SafeSettings());
        var document = XDocument.Load(reader);
        return Parse(document, feedUri, defaultOffset, maxItems);
    }

    public static IReadOnlyList<NewsFeedItem> Parse(string xml, Uri feedUri, TimeSpan defaultOffset, int maxItems)
    {
        using var reader = XmlReader.Create(new StringReader(xml), SafeSettings());
        var document = XDocument.Load(reader);
        return Parse(document, feedUri, defaultOffset, maxItems);
    }

    private static IReadOnlyList<NewsFeedItem> Parse(XDocument document, Uri feedUri, TimeSpan defaultOffset, int maxItems)
    {
        var root = document.Root ?? throw new FormatException("Tài liệu rỗng.");
        IEnumerable<XElement> entries = root.Name == Atom + "feed"
            ? root.Elements(Atom + "entry")
            : root.Descendants().Where(e => e.Name.LocalName == "item" && (e.Name.Namespace == XNamespace.None || e.Name.Namespace == Rss1));
        if (root.Name != Atom + "feed" && root.Name.LocalName is not ("rss" or "RDF"))
            throw new FormatException("Không phải RSS hoặc Atom.");

        var items = new List<NewsFeedItem>();
        foreach (var entry in entries)
        {
            var item = root.Name == Atom + "feed"
                ? AtomItem(entry, feedUri, defaultOffset)
                : RssItem(entry, feedUri, defaultOffset);
            if (item is not null) items.Add(item);
            if (items.Count >= maxItems) break;
        }
        return items;
    }

    private static NewsFeedItem? RssItem(XElement item, Uri feedUri, TimeSpan defaultOffset)
    {
        var ns = item.Name.Namespace;
        var title = PlainText(Child(item, ns + "title"));
        var link = Child(item, ns + "link")?.Trim();
        if (string.IsNullOrWhiteSpace(link))
        {
            var guid = item.Element("guid");
            if (guid is not null && !string.Equals((string?)guid.Attribute("isPermaLink"), "false", StringComparison.OrdinalIgnoreCase))
                link = guid.Value.Trim();
        }
        var url = Absolute(link, feedUri);
        if (string.IsNullOrWhiteSpace(title) || url is null) return null;

        var descriptionHtml = Child(item, ns + "description") ?? Child(item, Content + "encoded");
        var image = Absolute(
            (string?)item.Elements("enclosure").FirstOrDefault(e => IsImage((string?)e.Attribute("type"), (string?)e.Attribute("url")))?.Attribute("url")
            ?? (string?)item.Descendants(Media + "content").FirstOrDefault(e => IsImage((string?)e.Attribute("type") ?? (string?)e.Attribute("medium"), (string?)e.Attribute("url")))?.Attribute("url")
            ?? (string?)item.Descendants(Media + "thumbnail").FirstOrDefault()?.Attribute("url")
            ?? FirstImage(descriptionHtml)
            ?? FirstImage(Child(item, Content + "encoded")),
            feedUri);

        var date = Child(item, "pubDate") ?? Child(item, Dc + "date") ?? Child(item, Atom + "updated");
        return new NewsFeedItem(title, url, Summary(descriptionHtml, title), image, ParseDate(date, defaultOffset));
    }

    private static NewsFeedItem? AtomItem(XElement entry, Uri feedUri, TimeSpan defaultOffset)
    {
        var title = PlainText(Child(entry, Atom + "title"));
        var link = entry.Elements(Atom + "link")
            .OrderBy(l => (string?)l.Attribute("rel") is null or "alternate" ? 0 : 1)
            .Select(l => (string?)l.Attribute("href"))
            .FirstOrDefault(h => !string.IsNullOrWhiteSpace(h));
        var url = Absolute(link, feedUri);
        if (string.IsNullOrWhiteSpace(title) || url is null) return null;

        var summaryHtml = Child(entry, Atom + "summary") ?? Child(entry, Atom + "content");
        var image = Absolute(
            (string?)entry.Elements(Atom + "link").FirstOrDefault(l => (string?)l.Attribute("rel") == "enclosure" && IsImage((string?)l.Attribute("type"), (string?)l.Attribute("href")))?.Attribute("href")
            ?? (string?)entry.Descendants(Media + "thumbnail").FirstOrDefault()?.Attribute("url")
            ?? FirstImage(summaryHtml),
            feedUri);
        var date = Child(entry, Atom + "published") ?? Child(entry, Atom + "updated");
        return new NewsFeedItem(title, url, Summary(summaryHtml, title), image, ParseDate(date, defaultOffset));
    }

    private static string? Child(XElement parent, XName name)
    {
        var element = parent.Element(name);
        return element is null ? null : element.Value;
    }

    private static bool IsImage(string? type, string? url) =>
        (type is not null && (type.StartsWith("image", StringComparison.OrdinalIgnoreCase)))
        || (url is not null && ImageExtension().IsMatch(url));

    private static string? FirstImage(string? html)
    {
        if (string.IsNullOrEmpty(html)) return null;
        var match = ImageTag().Match(html);
        return match.Success ? WebUtility.HtmlDecode(match.Groups[1].Value) : null;
    }

    private static string? Absolute(string? link, Uri feedUri)
    {
        if (string.IsNullOrWhiteSpace(link)) return null;
        if (!Uri.TryCreate(feedUri, link.Trim(), out var uri)) return null;
        return uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps ? uri.AbsoluteUri : null;
    }

    /// <summary>HTML (and HTML written as text) to one line of plain text.</summary>
    public static string PlainText(string? html)
    {
        if (string.IsNullOrWhiteSpace(html)) return string.Empty;
        // Feeds may escape their HTML twice ("&lt;p&gt;"): decode, strip, decode again.
        var text = WebUtility.HtmlDecode(html);
        text = DropBlocks().Replace(text, " ");
        text = Tags().Replace(text, " ");
        text = WebUtility.HtmlDecode(text);
        text = Spaces().Replace(text, " ").Trim();
        return text;
    }

    private static string? Summary(string? html, string title)
    {
        var text = PlainText(html);
        // Some feeds start the description with the title (and a byline): keep what comes after it.
        if (text.StartsWith(title, StringComparison.OrdinalIgnoreCase)) text = text[title.Length..].TrimStart(' ', '-', '–', ':', '.', '|');
        text = Boilerplate().Replace(text, " ");
        text = Spaces().Replace(text, " ").Trim();
        if (text.Length == 0) return null;
        if (text.Length <= MaxSummaryLength) return text;
        var cut = text[..MaxSummaryLength];
        var space = cut.LastIndexOf(' ');
        return (space > MaxSummaryLength / 2 ? cut[..space] : cut).TrimEnd(',', ';', ' ') + "…";
    }

    public static DateTimeOffset? ParseDate(string? raw, TimeSpan defaultOffset)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var text = Spaces().Replace(raw.Trim(), " ");
        // "2026-12-04 T12:25:00 Z" → ISO.
        text = IsoSpaces().Replace(text, "$1T");
        text = text.Replace(" Z", "Z", StringComparison.Ordinal);

        var rfc = RfcZone().Replace(text, m => m.Groups[1].Value + ":" + m.Groups[2].Value);
        rfc = NamedZone().Replace(rfc, " +00:00");
        if (DateTimeOffset.TryParseExact(rfc, RfcFormats, CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var parsed))
            return parsed.ToUniversalTime();

        if (IsoDate().IsMatch(text) &&
            DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out parsed))
        {
            // An ISO date without a zone is the source's local time.
            return HasZone().IsMatch(text) ? parsed.ToUniversalTime() : new DateTimeOffset(parsed.DateTime, defaultOffset).ToUniversalTime();
        }

        if (DateTime.TryParseExact(text, LocalFormats, CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var local))
            return new DateTimeOffset(DateTime.SpecifyKind(local, DateTimeKind.Unspecified), defaultOffset).ToUniversalTime();

        return DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out parsed)
            ? parsed.ToUniversalTime()
            : null;
    }

    [GeneratedRegex(@"\.(?:jpe?g|png|webp|gif|avif)(?:[?#].*)?$", RegexOptions.IgnoreCase)]
    private static partial Regex ImageExtension();

    [GeneratedRegex(@"<img[^>]+src\s*=\s*[""']([^""']+)[""']", RegexOptions.IgnoreCase)]
    private static partial Regex ImageTag();

    // Lists are dropped too: Vietnamese portals append "related articles" as a <ul> to every description.
    [GeneratedRegex(@"<(script|style|time|figcaption|ul|ol|table)[^>]*>.*?</\1>", RegexOptions.IgnoreCase | RegexOptions.Singleline)]
    private static partial Regex DropBlocks();

    [GeneratedRegex(@"<[^>]+>")]
    private static partial Regex Tags();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    [GeneratedRegex(@"Anonymous \(not verified\)|The post .+ appeared first on .+$|Continue reading\.*|Read more\.*|\[…\]|\[\.\.\.\]", RegexOptions.IgnoreCase)]
    private static partial Regex Boilerplate();

    [GeneratedRegex(@"(\d{4}-\d{2}-\d{2})\s*T\s*")]
    private static partial Regex IsoSpaces();

    [GeneratedRegex(@"([+-]\d{2})(\d{2})$")]
    private static partial Regex RfcZone();

    [GeneratedRegex(@"\s(?:GMT|UTC|UT|Z)$")]
    private static partial Regex NamedZone();

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}")]
    private static partial Regex IsoDate();

    [GeneratedRegex(@"(?:Z|[+-]\d{2}:?\d{2})$")]
    private static partial Regex HasZone();
}
