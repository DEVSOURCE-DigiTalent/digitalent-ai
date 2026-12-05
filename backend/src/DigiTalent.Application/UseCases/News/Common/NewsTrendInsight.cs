using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace DigiTalent.Application.UseCases.News;

/// <summary>
/// What the AI reads for a window (and, when the reader asked, only the articles about their words): the rules' figures
/// and one article per story, numbered so the AI can cite them. Every domain gets a say before the biggest stories fill
/// the list, so a quiet domain is not drowned by AI news. Pure.
/// </summary>
public sealed class NewsTrendDigest
{
    /// <summary>At most this many articles are sent (one per story).</summary>
    public const int MaxArticles = 120;

    /// <summary>The best stories of each domain taken first.</summary>
    public const int PerDomain = 8;

    /// <summary>Fewer articles than this and the AI is not asked: there is no trend to find.</summary>
    public const int MinArticles = 5;

    public const int SummaryChars = 240;

    public required NewsTrendAiInput Input { get; init; }

    /// <summary>The number the AI cites → the article.</summary>
    public required IReadOnlyDictionary<int, ClassifiedArticle> ByNumber { get; init; }

    /// <summary>Same fingerprint = same articles and figures: the cached answer still holds.</summary>
    public required string Fingerprint { get; init; }

    public static NewsTrendDigest Build(NewsCorpus corpus, DateTimeOffset now, int days, string? focus, bool comparable)
    {
        var windowStart = now.AddDays(-days);
        var previousStart = now.AddDays(-2 * days);
        var query = string.IsNullOrWhiteSpace(focus) ? null : NewsQuery.Parse(focus);
        if (query is { IsEmpty: true }) query = null; // only punctuation: the whole bulletin
        bool Keep(ClassifiedArticle article) => query is null || query.Matches(article);
        var current = corpus.Articles.Where(a => a.PublishedAt >= windowStart && a.PublishedAt <= now && Keep(a)).ToList();
        var previous = corpus.Articles.Where(a => a.PublishedAt >= previousStart && a.PublishedAt < windowStart && Keep(a)).ToList();

        // One article per story (its most official source); stories several sources tell, policies and recent ones first.
        var leads = current
            .GroupBy(a => a.StoryId)
            .Select(g =>
            {
                var lead = g.OrderBy(NewsCorpus.KindRank).ThenBy(a => a.PublishedAt).ThenBy(a => a.Id).First();
                var sources = g.Select(a => a.Row.SourceId).Distinct().Count();
                var age = Math.Max(0, (now - g.Max(a => a.PublishedAt)).TotalDays);
                var score = sources * 3.0 + (lead.Class.IsPolicy ? 2 : 0) + 2 * Math.Max(0, 1 - age / days);
                return (Lead: lead, Sources: sources, Score: score);
            })
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.Lead.PublishedAt)
            .ThenBy(x => x.Lead.Id)
            .ToList();

        var picked = new List<(ClassifiedArticle Lead, int Sources, double Score)>();
        var taken = new HashSet<Guid>();
        for (var domain = 1; domain <= NewsLexicon.DomainNames.Count; domain++)
        {
            foreach (var item in leads.Where(x => x.Lead.Class.Domains.Contains(domain) && !taken.Contains(x.Lead.Id)).Take(PerDomain))
            {
                picked.Add(item);
                taken.Add(item.Lead.Id);
            }
        }
        foreach (var item in leads)
        {
            if (picked.Count >= MaxArticles) break;
            if (taken.Add(item.Lead.Id)) picked.Add(item);
        }

        var byNumber = new Dictionary<int, ClassifiedArticle>();
        var items = new List<NewsTrendAiArticle>();
        foreach (var (item, index) in picked
                     .OrderByDescending(x => x.Lead.PublishedAt)
                     .ThenBy(x => x.Lead.Id)
                     .Select((item, index) => (item, index)))
        {
            var number = index + 1;
            var article = item.Lead;
            byNumber[number] = article;
            items.Add(new NewsTrendAiArticle(
                number,
                NewsAnalysis.VietnamDate(article.PublishedAt),
                article.Source.Region,
                article.Source.Name,
                article.Source.Kind,
                Clip(article.Row.Title, 300),
                string.IsNullOrWhiteSpace(article.Row.Summary) ? null : Clip(article.Row.Summary, SummaryChars),
                article.Class.Domains,
                article.Class.Topics,
                item.Sources,
                article.Class.IsPolicy));
        }

        var topics = NewsAnalysis.Topics(current, previous, comparable)
            .Where(t => t.Count > 0 || (comparable && t.Previous > 0))
            .Select(t => new NewsTrendAiTopic(t.Code, t.Label, t.Domain, t.Count, t.Previous, t.Domestic, t.International, t.Trend, t.Signal))
            .ToList();
        var domains = Enumerable.Range(1, NewsLexicon.DomainNames.Count)
            .Select(n => new NewsTrendAiDomain(
                n,
                NewsLexicon.DomainNames[n - 1],
                current.Count(a => a.Class.Domains.Contains(n)),
                previous.Count(a => a.Class.Domains.Contains(n))))
            .ToList();
        var daily = NewsAnalysis.Daily(current, now, days)
            .Select(d => new NewsTrendAiDay(d.Date, d.Domestic, d.International))
            .ToList();
        var domestic = current.Count(a => a.Domestic);

        var input = new NewsTrendAiInput(
            days,
            query is null ? null : Clip(query.Text, 120),
            comparable,
            current.Count,
            domestic,
            current.Count - domestic,
            previous.Count,
            domains,
            topics,
            daily,
            items);

        return new NewsTrendDigest { Input = input, ByNumber = byNumber, Fingerprint = FingerprintOf(input, byNumber) };
    }

    private static string FingerprintOf(NewsTrendAiInput input, IReadOnlyDictionary<int, ClassifiedArticle> byNumber)
    {
        var text = new StringBuilder()
            .Append(input.Days).Append('|').Append(input.Focus is null ? "" : NewsQuery.Parse(input.Focus).Phrase)
            .Append('|').Append(input.Comparable).Append('|').Append(input.Articles).Append('|').Append(input.PreviousArticles);
        foreach (var (number, article) in byNumber.OrderBy(x => x.Key)) text.Append('|').Append(number).Append(':').Append(article.Id);
        foreach (var topic in input.Topics) text.Append('|').Append(topic.Code).Append(':').Append(topic.Count).Append('/').Append(topic.Previous);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text.ToString())))[..24];
    }

    /// <summary>At most <paramref name="max"/> characters, cut at a word with "…"; one line.</summary>
    public static string Clip(string? text, int max)
    {
        if (string.IsNullOrWhiteSpace(text)) return string.Empty;
        var line = string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (line.Length <= max) return line;
        var cut = line.LastIndexOf(' ', max - 1);
        return (cut > max / 2 ? line[..cut] : line[..(max - 1)]).TrimEnd(',', ';', ':', '.', ' ') + "…";
    }
}

/// <summary>
/// Turns the AI's answer into what the page shows, keeping only what is grounded: a trend or a signal stays only when it
/// cites articles that were really sent (the numbers are mapped back to them), an action only when it follows from a kept
/// trend; domains and topics are checked against the framework; impact, horizon and action lane are checked against their
/// scales and, when the AI left one out, taken from the evidence (<see cref="ImpactOf"/>, <see cref="HorizonOf"/>,
/// <see cref="WhenOf"/>) so the trend map always has a place for each mark; texts are cut to size, without the article
/// numbers the AI may have written into its sentences (they number the list it read, not anything the reader sees). Pure.
/// </summary>
public static class NewsTrendInsight
{
    public const string Ready = "READY";
    public const string NotEnoughNews = "NOT_ENOUGH_NEWS";

    public const string Rising = "RISING";
    public const string New = "NEW";
    public const string Ongoing = "ONGOING";
    public const string Fading = "FADING";

    /// <summary>The rings of the trend map: act now, prepare within 3–6 months, keep an eye on it.</summary>
    public const string HorizonNow = "NOW";
    public const string HorizonNext = "NEXT";
    public const string HorizonWatch = "WATCH";

    /// <summary>The lanes of the action plan: within 30 days, within 3 months, within the year.</summary>
    public const string WhenNow = "NOW";
    public const string WhenQuarter = "QUARTER";
    public const string WhenYear = "YEAR";

    public const int MaxTrends = 5;
    public const int MaxSignals = 3;
    public const int MaxActions = 4;
    public const int MaxEvidence = 8;

    private static readonly HashSet<string> Directions = new(StringComparer.Ordinal) { Rising, New, Ongoing, Fading };
    private static readonly HashSet<string> Horizons = new(StringComparer.Ordinal) { HorizonNow, HorizonNext, HorizonWatch };
    private static readonly HashSet<string> Whens = new(StringComparer.Ordinal) { WhenNow, WhenQuarter, WhenYear };

    /// <summary>"[3]", "[1][4]", "[1, 4]", "[#2]", "(tin 3)", "(tin số 3, 5)": a citation of the list, not prose.</summary>
    private static readonly Regex Citation = new(
        @"\s*(?:\[\s*#?\d{1,3}(?:\s*[,;–-]\s*#?\d{1,3})*\s*\]|\((?:tin|bài)\s+(?:số\s+)?#?\d{1,3}(?:\s*[,;–-]\s*#?\d{1,3})*\))",
        RegexOptions.CultureInvariant | RegexOptions.IgnoreCase, TimeSpan.FromMilliseconds(200));

    private static readonly Regex SpaceBeforeMark = new(@"\s+([.,;:!?…])", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(200));

    /// <summary>The AI's text without citation numbers, cut to <paramref name="max"/> characters.</summary>
    public static string Prose(string? text, int max)
    {
        if (string.IsNullOrWhiteSpace(text)) return string.Empty;
        try
        {
            text = SpaceBeforeMark.Replace(Citation.Replace(text, string.Empty), "$1");
        }
        catch (RegexMatchTimeoutException)
        {
            // An odd answer keeps its numbers rather than failing.
        }
        return NewsTrendDigest.Clip(text, max);
    }

    /// <returns>Null when nothing grounded is left (no headline and summary, or no trend citing a real article).</returns>
    public static NewsAiInsightDto? Ground(NewsTrendAiResult answer, NewsTrendDigest digest, DateTimeOffset now)
    {
        var headline = Prose(answer.Headline, 240);
        var summary = Prose(answer.Summary, 900);
        if (headline.Length == 0 && summary.Length == 0) return null;

        var kept = new Dictionary<int, int>(); // the AI's trend number → its number on the page
        var trends = new List<NewsAiTrendDto>();
        for (var i = 0; i < answer.Trends.Count && trends.Count < MaxTrends; i++)
        {
            var trend = answer.Trends[i];
            var title = Prose(trend.Title, 140);
            var evidence = Evidence(trend.Evidence, digest);
            if (title.Length == 0 || evidence.Count == 0) continue;

            var direction = trend.Direction?.Trim().ToUpperInvariant() ?? Ongoing;
            var domains = trend.Domains.Where(d => d >= 1 && d <= NewsLexicon.DomainNames.Count).Distinct().Order().ToList();
            if (domains.Count == 0) domains = MostCommon(evidence.SelectMany(a => a.Class.Domains), 2).Order().ToList();
            var topics = trend.Topics
                .Select(code => code?.Trim().ToUpperInvariant() ?? string.Empty)
                .Where(code => NewsLexicon.Topics.Any(t => t.Code == code))
                .Distinct(StringComparer.Ordinal)
                .Take(3)
                .ToList();
            if (topics.Count == 0) topics = MostCommon(evidence.SelectMany(a => a.Class.Topics), 1).ToList();

            var sources = evidence.Select(a => a.Row.SourceId).Distinct().Count();
            var shownDirection = Directions.Contains(direction) ? direction : Ongoing;
            var impact = trend.Impact is >= 1 and <= 3 ? trend.Impact.Value : ImpactOf(sources, evidence.Any(a => a.Class.IsPolicy));
            var horizon = trend.Horizon?.Trim().ToUpperInvariant() ?? string.Empty;
            trends.Add(new NewsAiTrendDto
            {
                Title = title,
                Direction = shownDirection,
                Explanation = Prose(trend.Explanation, 700),
                Implication = Prose(trend.Implication, 450),
                Domains = domains,
                Topics = topics,
                Evidence = evidence.Select(ToEvidence).ToList(),
                Sources = sources,
                Domestic = evidence.Count(a => a.Domestic),
                International = evidence.Count(a => !a.Domestic),
                Impact = impact,
                Horizon = Horizons.Contains(horizon) ? horizon : HorizonOf(shownDirection, impact),
            });
            kept[i + 1] = trends.Count;
        }
        if (trends.Count == 0) return null;

        var signals = answer.Signals
            .Select(signal => (Signal: signal, Title: Prose(signal.Title, 140), Evidence: Evidence(signal.Evidence, digest)))
            .Where(x => x.Title.Length > 0 && x.Evidence.Count > 0)
            .Take(MaxSignals)
            .Select(x =>
            {
                var domains = (x.Signal.Domains ?? Array.Empty<int>())
                    .Where(d => d >= 1 && d <= NewsLexicon.DomainNames.Count).Distinct().Order().ToList();
                if (domains.Count == 0) domains = MostCommon(x.Evidence.SelectMany(a => a.Class.Domains), 1).ToList();
                return new NewsAiSignalDto
                {
                    Title = x.Title,
                    Explanation = Prose(x.Signal.Explanation, 500),
                    Domains = domains,
                    Evidence = x.Evidence.Select(ToEvidence).ToList(),
                };
            })
            .ToList();

        var actions = new List<NewsAiActionDto>();
        foreach (var action in answer.Actions)
        {
            if (actions.Count >= MaxActions) break;
            var title = Prose(action.Title, 140);
            var from = action.Trends.Where(kept.ContainsKey).Select(n => kept[n]).Distinct().Order().ToList();
            if (title.Length == 0 || from.Count == 0) continue;
            int? domain = action.Domain is >= 1 and <= 6 ? action.Domain : null;
            if (domain is null && trends[from[0] - 1].Domains.Count > 0) domain = trends[from[0] - 1].Domains[0];
            var when = action.When?.Trim().ToUpperInvariant() ?? string.Empty;
            actions.Add(new NewsAiActionDto
            {
                Title = title,
                Detail = Prose(action.Detail, 450),
                Domain = domain,
                Trends = from,
                When = Whens.Contains(when) ? when : WhenOf(from.Select(n => trends[n - 1].Horizon)),
            });
        }

        return new NewsAiInsightDto
        {
            Status = Ready,
            Days = digest.Input.Days,
            Focus = digest.Input.Focus,
            GeneratedAt = now,
            Model = answer.Model,
            Articles = digest.Input.Articles,
            ArticlesRead = digest.Input.Items.Count,
            Comparable = digest.Input.Comparable,
            Headline = headline,
            Summary = summary,
            Trends = trends,
            Signals = signals,
            Actions = actions,
        };
    }

    /// <summary>Too few articles to look for a trend: said as it is, the AI is not asked.</summary>
    public static NewsAiInsightDto NotEnough(NewsTrendDigest digest, DateTimeOffset now) => new()
    {
        Status = NotEnoughNews,
        Days = digest.Input.Days,
        Focus = digest.Input.Focus,
        GeneratedAt = now,
        Articles = digest.Input.Articles,
        ArticlesRead = 0,
        Comparable = digest.Input.Comparable,
    };

    /// <summary>The impact when the AI did not say it: a policy or a story many sources tell weighs more.</summary>
    public static int ImpactOf(int sources, bool policy) => policy || sources >= 4 ? 3 : sources >= 2 ? 2 : 1;

    /// <summary>The ring when the AI did not say it: a high-impact trend on the rise is for now, a fading or minor one is watched.</summary>
    public static string HorizonOf(string direction, int impact) => direction switch
    {
        Fading => HorizonWatch,
        _ when impact >= 3 && direction is Rising or New => HorizonNow,
        _ when impact <= 1 => HorizonWatch,
        _ => HorizonNext,
    };

    /// <summary>The lane when the AI did not say it: as soon as the most pressing trend it follows from.</summary>
    public static string WhenOf(IEnumerable<string> horizons)
    {
        var list = horizons.ToList();
        if (list.Contains(HorizonNow)) return WhenNow;
        if (list.Contains(HorizonNext)) return WhenQuarter;
        return list.Count > 0 ? WhenYear : WhenQuarter;
    }

    /// <summary>The cited numbers that were really sent, each once, in the AI's order.</summary>
    private static List<ClassifiedArticle> Evidence(IEnumerable<int> numbers, NewsTrendDigest digest) => numbers
        .Distinct()
        .Where(digest.ByNumber.ContainsKey)
        .Take(MaxEvidence)
        .Select(n => digest.ByNumber[n])
        .ToList();

    private static IEnumerable<T> MostCommon<T>(IEnumerable<T> values, int take) where T : notnull => values
        .GroupBy(v => v)
        .OrderByDescending(g => g.Count())
        .ThenBy(g => g.Key.ToString(), StringComparer.Ordinal)
        .Take(take)
        .Select(g => g.Key);

    private static NewsAiEvidenceDto ToEvidence(ClassifiedArticle article) => new()
    {
        ArticleId = article.Id,
        Title = article.Row.Title,
        Url = article.Row.Url,
        SourceName = article.Source.Name,
        Kind = article.Source.Kind,
        Region = article.Source.Region,
        PublishedAt = article.PublishedAt,
    };
}
