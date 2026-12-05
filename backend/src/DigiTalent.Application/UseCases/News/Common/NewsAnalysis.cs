using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;

namespace DigiTalent.Application.UseCases.News;

/// <summary>
/// The analysis of the news page over a window (7 or 30 days) compared with the window before it: daily rhythm,
/// the six competency domains, topics that rise or fade, what the world talks about that Vietnamese sources do not yet
/// (and the reverse), stories told by several sources, and the latest laws and policies. Pure.
/// </summary>
public static class NewsAnalysis
{
    /// <summary>Vietnam has one time zone without daylight saving.</summary>
    public static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    public const int MaxStories = 6;
    public const int MaxPolicies = 8;

    /// <summary>Fewer articles than this on one side and a topic gets no domestic / international signal.</summary>
    public const int SignalMinimum = 3;

    public static DigitalNewsOverviewDto Overview(
        NewsCorpus corpus,
        IReadOnlyList<NewsSource> sources,
        DateTimeOffset now,
        int days,
        int refreshMinutes,
        DateTimeOffset? collectingSince)
    {
        var windowStart = now.AddDays(-days);
        var previousStart = now.AddDays(-2 * days);
        var comparable = ComparisonReady(collectingSince, now, days);
        var current = corpus.Articles.Where(a => a.PublishedAt >= windowStart && a.PublishedAt <= now).ToList();
        var previous = corpus.Articles.Where(a => a.PublishedAt >= previousStart && a.PublishedAt < windowStart).ToList();

        var referenced = new HashSet<Guid>();
        var stories = Stories(corpus, current, referenced);
        var policies = Policies(corpus, now, days, referenced);
        var domains = Domains(current, previous, corpus, stories, referenced);
        var activeSources = sources.Where(s => s.Status == Statuses.NewsSource.Active).ToList();

        return new DigitalNewsOverviewDto
        {
            GeneratedAt = now,
            LastRefreshAt = sources.Max(s => s.LastCheckedAt),
            RefreshMinutes = refreshMinutes,
            Days = days,
            CollectingSince = collectingSince,
            ComparisonReady = comparable,
            Totals = new NewsTotalsDto
            {
                Articles = current.Count,
                PreviousArticles = previous.Count,
                Domestic = current.Count(a => a.Domestic),
                International = current.Count(a => !a.Domestic),
                Policies = current.Count(a => a.Class.IsPolicy),
                SharedStories = current.Select(a => a.StoryId).Distinct().Count(id => corpus.StorySourceCount(id) >= 2),
                ActiveSources = activeSources.Count,
                DomesticSources = activeSources.Count(s => s.Region == DigitalNews.Region.Vietnam),
                InternationalSources = activeSources.Count(s => s.Region == DigitalNews.Region.International),
            },
            Daily = Daily(current, now, days),
            Domains = domains,
            Topics = Topics(current, previous, comparable),
            Stories = stories,
            PolicyArticleIds = policies,
            Sources = Sources(sources, current, corpus),
            Articles = referenced.Select(id => corpus.ToDto(corpus.ById[id])).OrderByDescending(a => a.PublishedAt).ToList(),
        };
    }

    /// <summary>
    /// The window before can be compared with only when the sources were already read during it: a feed keeps a few
    /// days, so a page started this week has no "7 days before" to compare with (a day of slack for the first read,
    /// which brings the last days of every feed).
    /// </summary>
    public static bool ComparisonReady(DateTimeOffset? collectingSince, DateTimeOffset now, int days) =>
        collectingSince is { } since && since <= now.AddDays(-2 * days).AddDays(1);

    public static string VietnamDate(DateTimeOffset moment) => moment.ToOffset(VietnamOffset).ToString("yyyy-MM-dd");

    /// <summary>Articles per day of the window (Vietnam time), oldest day first, days without news included.</summary>
    public static List<NewsDayDto> Daily(IReadOnlyList<ClassifiedArticle> current, DateTimeOffset now, int days)
    {
        var today = DateOnly.FromDateTime(now.ToOffset(VietnamOffset).DateTime);
        var byDay = current
            .GroupBy(a => VietnamDate(a.PublishedAt))
            .ToDictionary(g => g.Key, g => (Domestic: g.Count(a => a.Domestic), International: g.Count(a => !a.Domestic)));
        var list = new List<NewsDayDto>(days);
        for (var i = days - 1; i >= 0; i--)
        {
            var date = today.AddDays(-i).ToString("yyyy-MM-dd");
            var counts = byDay.GetValueOrDefault(date);
            list.Add(new NewsDayDto { Date = date, Domestic = counts.Domestic, International = counts.International });
        }
        return list;
    }

    /// <summary>
    /// The six domains. Each domain's lead is a story the page does not show elsewhere when the domain has one: not a
    /// story of the front stories, not another domain's lead (an article about AI and data would otherwise lead both).
    /// Domains with the fewest articles choose first; then an article whose title names the domain (not one that
    /// touches it in its summary), the story most sources tell, a source no other domain leads with (six leads from
    /// one ministry read as one voice), the article about fewer domains, the most official source, the newest.
    /// </summary>
    private static List<NewsDomainDto> Domains(
        IReadOnlyList<ClassifiedArticle> current,
        IReadOnlyList<ClassifiedArticle> previous,
        NewsCorpus corpus,
        IReadOnlyList<NewsStoryDto> stories,
        HashSet<Guid> referenced)
    {
        var count = NewsLexicon.DomainNames.Count;
        var byDomain = Enumerable.Range(1, count)
            .ToDictionary(n => n, n => current.Where(a => a.Class.Domains.Contains(n)).ToList());
        var shown = stories.Select(s => s.Id).ToHashSet();
        var leads = new Dictionary<int, ClassifiedArticle>();
        var voices = new HashSet<Guid>();
        foreach (var number in byDomain.Keys.OrderBy(n => byDomain[n].Count).ThenBy(n => n))
        {
            var lead = byDomain[number]
                .OrderBy(a => shown.Contains(a.StoryId) ? 1 : 0)
                .ThenBy(a => a.TitleDomains.Contains(number) ? 0 : 1)
                .ThenByDescending(a => corpus.StorySourceCount(a.StoryId))
                .ThenBy(a => voices.Contains(a.Row.SourceId) ? 1 : 0)
                .ThenBy(a => a.Class.Domains.Count)
                .ThenBy(NewsCorpus.KindRank)
                .ThenByDescending(a => a.PublishedAt)
                .ThenBy(a => a.Id)
                .FirstOrDefault();
            if (lead is null) continue;
            leads[number] = lead;
            shown.Add(lead.StoryId);
            voices.Add(lead.Row.SourceId);
            referenced.Add(lead.Id);
        }

        var list = new List<NewsDomainDto>();
        for (var number = 1; number <= count; number++)
        {
            var mine = byDomain[number];
            var lead = leads.GetValueOrDefault(number);
            var domain = number;
            list.Add(new NewsDomainDto
            {
                Number = number,
                Name = NewsLexicon.DomainNames[number - 1],
                Count = mine.Count,
                Previous = previous.Count(a => a.Class.Domains.Contains(domain)),
                Domestic = mine.Count(a => a.Domestic),
                International = mine.Count(a => !a.Domestic),
                TopTopics = mine
                    .SelectMany(a => a.Class.Topics)
                    .Where(code => NewsLexicon.Topics.First(t => t.Code == code).Domain == domain)
                    .GroupBy(code => code)
                    .OrderByDescending(g => g.Count())
                    .ThenBy(g => g.Key, StringComparer.Ordinal)
                    .Take(3)
                    .Select(g => g.Key)
                    .ToList(),
                LeadArticleId = lead?.Id,
            });
        }
        return list;
    }

    /// <param name="comparable">False while the window before was not observed: every topic is then STEADY.</param>
    public static List<NewsTopicDto> Topics(
        IReadOnlyList<ClassifiedArticle> current,
        IReadOnlyList<ClassifiedArticle> previous,
        bool comparable = true)
    {
        var domesticTotal = current.Count(a => a.Domestic && a.Class.Topics.Count > 0);
        var internationalTotal = current.Count(a => !a.Domestic && a.Class.Topics.Count > 0);
        var list = new List<NewsTopicDto>();
        foreach (var topic in NewsLexicon.Topics)
        {
            var mine = current.Where(a => a.Class.Topics.Contains(topic.Code)).ToList();
            var before = previous.Count(a => a.Class.Topics.Contains(topic.Code));
            var domestic = mine.Count(a => a.Domestic);
            var international = mine.Count - domestic;
            var domesticShare = domesticTotal == 0 ? 0 : domestic / (double)domesticTotal;
            var internationalShare = internationalTotal == 0 ? 0 : international / (double)internationalTotal;
            list.Add(new NewsTopicDto
            {
                Code = topic.Code,
                Label = topic.Label,
                Domain = topic.Domain,
                Count = mine.Count,
                Previous = before,
                Domestic = domestic,
                International = international,
                DomesticShare = Math.Round(domesticShare, 4),
                InternationalShare = Math.Round(internationalShare, 4),
                Signal = Signal(domestic, international, domesticShare, internationalShare),
                Trend = comparable ? Trend(mine.Count, before) : "STEADY",
            });
        }
        return list.OrderByDescending(t => t.Count).ThenBy(t => t.Code, StringComparer.Ordinal).ToList();
    }

    /// <summary>
    /// EARLY_SIGNAL: international sources give the topic at least twice the share Vietnamese sources give it (and 4
    /// points more) — what the world discusses now and Vietnam will meet next. LOCAL_FOCUS: the reverse.
    /// </summary>
    public static string? Signal(int domestic, int international, double domesticShare, double internationalShare)
    {
        if (international >= SignalMinimum && internationalShare >= 2 * domesticShare && internationalShare - domesticShare >= 0.04)
            return "EARLY_SIGNAL";
        if (domestic >= SignalMinimum && domesticShare >= 2 * internationalShare && domesticShare - internationalShare >= 0.04)
            return "LOCAL_FOCUS";
        if (domestic > 0 && international > 0) return "SHARED";
        return null;
    }

    /// <summary>NEW = nothing before, at least 3 now; RISING = at least 3 and half again as many; FADING = 40 % fewer.</summary>
    public static string Trend(int count, int previous)
    {
        if (previous == 0 && count >= 3) return "NEW";
        if (count >= 3 && count >= previous * 1.5) return "RISING";
        if (previous >= 3 && count <= previous * 0.6) return "FADING";
        return "STEADY";
    }

    private static List<NewsStoryDto> Stories(NewsCorpus corpus, IReadOnlyList<ClassifiedArticle> current, HashSet<Guid> referenced)
    {
        var inWindow = current.Select(a => a.Id).ToHashSet();
        var list = new List<(NewsStoryDto Story, int Score)>();
        foreach (var storyId in current.Select(a => a.StoryId).Distinct())
        {
            var members = corpus.Stories[storyId].Where(m => inWindow.Contains(m.Id)).ToList();
            var bySource = members.GroupBy(m => m.Row.SourceId).Select(g => g.First()).ToList();
            if (bySource.Count < 2) continue;

            var lead = members[0];
            var domestic = bySource.Count(m => m.Domestic);
            var story = new NewsStoryDto
            {
                Id = storyId,
                Title = lead.Row.Title,
                LeadArticleId = lead.Id,
                ArticleIds = members.Select(m => m.Id).ToList(),
                SourceCount = bySource.Count,
                DomesticSources = domestic,
                InternationalSources = bySource.Count - domestic,
                Kinds = bySource.GroupBy(m => m.Source.Kind).ToDictionary(g => g.Key, g => g.Count()),
                Domains = members.SelectMany(m => m.Class.Domains).Distinct().Order().ToList(),
                Topics = members.SelectMany(m => m.Class.Topics).GroupBy(t => t)
                    .OrderByDescending(g => g.Count()).ThenBy(g => g.Key, StringComparer.Ordinal).Take(3).Select(g => g.Key).ToList(),
                FirstSeen = members.Min(m => m.PublishedAt),
                LastSeen = members.Max(m => m.PublishedAt),
            };
            // More sources first; a story told both in Vietnam and abroad, or by an official body, ranks a little higher.
            var score = bySource.Count * 10
                + (domestic > 0 && domestic < bySource.Count ? 5 : 0)
                + (bySource.Any(m => m.Source.Kind is DigitalNews.Kind.Government or DigitalNews.Kind.Organization) ? 3 : 0);
            list.Add((story, score));
        }

        var top = list
            .OrderByDescending(s => s.Score)
            .ThenByDescending(s => s.Story.LastSeen)
            .Take(MaxStories)
            .Select(s => s.Story)
            .ToList();
        foreach (var story in top)
            foreach (var id in story.ArticleIds)
                referenced.Add(id);
        return top;
    }

    /// <summary>Policy items of the window (at least the last 30 days: laws are rare), one per story, newest first.</summary>
    private static List<Guid> Policies(NewsCorpus corpus, DateTimeOffset now, int days, HashSet<Guid> referenced)
    {
        var from = now.AddDays(-Math.Max(days, 30));
        var list = corpus.Articles
            .Where(a => a.Class.IsPolicy && a.PublishedAt >= from && a.PublishedAt <= now)
            .GroupBy(a => a.StoryId)
            .Select(g => g.OrderBy(NewsCorpus.KindRank).ThenBy(a => a.PublishedAt).First())
            .OrderByDescending(a => a.PublishedAt)
            .Take(MaxPolicies)
            .Select(a => a.Id)
            .ToList();
        foreach (var id in list) referenced.Add(id);
        return list;
    }

    private static List<NewsSourceDto> Sources(
        IReadOnlyList<NewsSource> sources,
        IReadOnlyList<ClassifiedArticle> current,
        NewsCorpus corpus)
    {
        var counts = current.GroupBy(a => a.Row.SourceId).ToDictionary(g => g.Key, g => g.Count());
        var latest = corpus.Articles.GroupBy(a => a.Row.SourceId).ToDictionary(g => g.Key, g => g.Max(a => a.PublishedAt));
        return sources
            .Where(s => s.Status == Statuses.NewsSource.Active)
            .Select(s => new NewsSourceDto
            {
                Id = s.Id,
                Code = s.Code,
                Name = s.Name,
                Publisher = s.Publisher,
                Kind = s.Kind,
                Region = s.Region,
                Language = s.Language,
                HomeUrl = s.HomeUrl,
                Health = s.LastCheckedAt is null ? "WAITING" : s.ConsecutiveFailures > 0 ? "FAILING" : "OK",
                LastSuccessAt = s.LastSuccessAt,
                LatestArticleAt = latest.TryGetValue(s.Id, out var at) ? at : null,
                Articles = counts.GetValueOrDefault(s.Id),
            })
            .OrderBy(s => s.Region == DigitalNews.Region.Vietnam ? 0 : 1)
            .ThenBy(s => NewsCorpus.KindPriority.ToList().IndexOf(s.Kind))
            .ThenBy(s => s.Name, StringComparer.Ordinal)
            .ToList();
    }
}
