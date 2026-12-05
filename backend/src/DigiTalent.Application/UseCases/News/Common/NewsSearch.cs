using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.News;

/// <summary>
/// What the reader typed, without accents: an article matches when every word of the search starts a word of its title,
/// summary, source name or document numbers, in any order. "lua dao" finds "Lừa đảo trực tuyến", "nghi quyet 57" finds
/// "Nghị quyết 57-NQ/TW", "ai" finds "AI" but not "hai".
/// </summary>
public sealed class NewsQuery
{
    public const int MaxWords = 8;

    private NewsQuery(string text, string phrase, IReadOnlyList<string> words)
    {
        Text = text;
        Phrase = phrase;
        Words = words;
    }

    /// <summary>The search as typed (trimmed).</summary>
    public string Text { get; }

    /// <summary>The whole search folded without accents, unpadded ("lua dao").</summary>
    public string Phrase { get; }

    /// <summary>Its words (at most <see cref="MaxWords"/>, each once).</summary>
    public IReadOnlyList<string> Words { get; }

    public bool IsEmpty => Words.Count == 0;

    public static NewsQuery Parse(string? text)
    {
        var plain = NewsText.Plain(text);
        var words = NewsText.Words(plain).Distinct(StringComparer.Ordinal).Take(MaxWords).ToList();
        return new NewsQuery(text?.Trim() ?? string.Empty, string.Join(' ', words), words);
    }

    /// <summary>Every word starts a word of <paramref name="plainPadded"/> (a <see cref="NewsText.Plain"/> text).</summary>
    public bool Matches(string plainPadded)
    {
        foreach (var word in Words)
        {
            if (!plainPadded.Contains(" " + word, StringComparison.Ordinal)) return false;
        }
        return true;
    }

    public bool Matches(ClassifiedArticle article) => !IsEmpty && Matches(article.SearchText);

    /// <summary>
    /// How well an article answers the search: words in the title count three times, the whole phrase adds more, a story
    /// several sources tell and a policy a little; newer first (the weight halves after two weeks).
    /// </summary>
    public double Score(ClassifiedArticle article, int storySources, DateTimeOffset now)
    {
        var title = article.SearchTitle;
        var score = 0.0;
        foreach (var word in Words) score += title.Contains(" " + word, StringComparison.Ordinal) ? 3 : 1;
        if (Words.Count > 1)
        {
            var phrase = " " + Phrase + " ";
            if (title.Contains(phrase, StringComparison.Ordinal)) score += 4;
            else if (article.SearchText.Contains(phrase, StringComparison.Ordinal)) score += 2;
        }
        score += Math.Min(Math.Max(storySources - 1, 0), 4) * 0.75;
        if (article.Class.IsPolicy) score += 0.5;
        var ageDays = Math.Max(0, (now - article.PublishedAt).TotalDays);
        return score / (1 + ageDays / 14);
    }
}

/// <summary>
/// The search box of the news page: how much the window says about what was typed (articles, stories, policies, the split
/// Vietnam / world, day by day, the topics and sources that carry it), the best articles, and the topics, domains,
/// sources and documents the words name — each one a filter of the news list. Pure.
/// </summary>
public static class NewsSearch
{
    public const int MaxArticles = 6;
    public const int MaxTopics = 4;
    public const int MaxDomains = 3;
    public const int MaxSources = 4;
    public const int MaxDocuments = 4;

    public static DigitalNewsSearchDto Run(NewsCorpus corpus, string? text, int days, DateTimeOffset now)
    {
        var query = NewsQuery.Parse(text);
        var from = now.AddDays(-days);
        var window = corpus.Articles.Where(a => a.PublishedAt >= from && a.PublishedAt <= now).ToList();
        var result = new DigitalNewsSearchDto { Query = query.Text, Days = days };
        if (query.IsEmpty)
        {
            result.Daily = NewsAnalysis.Daily(new List<ClassifiedArticle>(), now, days);
            return result;
        }

        var matching = window.Where(query.Matches).ToList();
        result.Total = matching.Count;
        result.Domestic = matching.Count(a => a.Domestic);
        result.International = matching.Count - result.Domestic;
        result.Stories = matching.Select(a => a.StoryId).Distinct().Count();
        result.Policies = matching.Count(a => a.Class.IsPolicy);
        result.Daily = NewsAnalysis.Daily(matching, now, days);
        result.TopTopics = matching
            .SelectMany(a => a.Class.Topics)
            .GroupBy(code => code)
            .OrderByDescending(g => g.Count())
            .ThenBy(g => g.Key, StringComparer.Ordinal)
            .Take(MaxTopics)
            .Select(g => TopicDto(g.Key, g.Count()))
            .ToList();
        result.TopSources = matching
            .GroupBy(a => a.Row.SourceId)
            .OrderByDescending(g => g.Count())
            .ThenBy(g => g.First().Source.Name, StringComparer.Ordinal)
            .Take(3)
            .Select(g => SourceDto(g.First().Source, g.Count()))
            .ToList();

        // The best article of each story, the best stories first.
        result.Articles = matching
            .GroupBy(a => a.StoryId)
            .Select(g =>
            {
                var sources = corpus.StorySourceCount(g.Key);
                var best = g.Select(a => (Article: a, Score: query.Score(a, sources, now)))
                    .OrderByDescending(x => x.Score)
                    .ThenBy(x => NewsCorpus.KindRank(x.Article))
                    .First();
                return best;
            })
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.Article.PublishedAt)
            .ThenBy(x => x.Article.Id)
            .Take(MaxArticles)
            .Select(x => corpus.ToDto(x.Article))
            .ToList();

        result.Topics = NamedTopics(query)
            .Select(code => TopicDto(code, window.Count(a => a.Class.Topics.Contains(code))))
            .OrderByDescending(t => t.Count)
            .ThenBy(t => t.Code, StringComparer.Ordinal)
            .Take(MaxTopics)
            .ToList();

        var namedDomains = Enumerable.Range(1, NewsLexicon.DomainNames.Count)
            .Where(n => query.Matches(NewsText.Plain(NewsLexicon.DomainNames[n - 1])))
            .ToList();
        // A topic the words name brings its domain too ("chatgpt" → AI); the domains named by their own name come first.
        var topicDomains = result.Topics.Select(t => t.Domain).Where(n => !namedDomains.Contains(n)).Distinct();
        result.Domains = namedDomains
            .Concat(topicDomains)
            .Take(MaxDomains)
            .Select(n => new NewsSearchDomainDto
            {
                Number = n,
                Name = NewsLexicon.DomainNames[n - 1],
                Count = window.Count(a => a.Class.Domains.Contains(n)),
            })
            .ToList();

        var windowCounts = window.GroupBy(a => a.Row.SourceId).ToDictionary(g => g.Key, g => g.Count());
        result.Sources = corpus.Articles
            .Select(a => a.Source)
            .DistinctBy(s => s.Id)
            .Where(s => query.Matches(NewsText.Plain(s.Name + " " + s.Code)))
            .Select(s => SourceDto(s, windowCounts.GetValueOrDefault(s.Id)))
            .OrderByDescending(s => s.Count)
            .ThenBy(s => s.Name, StringComparer.Ordinal)
            .Take(MaxSources)
            .ToList();

        // A document number of a matching article that one of the words names: "nghị quyết 57" → "57-NQ/TW".
        result.Documents = matching
            .SelectMany(a => a.Class.DocumentRefs.Select(reference => (Reference: reference, Article: a)))
            .Where(x => NamesAny(query, NewsText.Plain(x.Reference)))
            .GroupBy(x => NewsText.Plain(x.Reference))
            .Select(g =>
            {
                var latest = g.OrderByDescending(x => x.Article.PublishedAt).First();
                return new NewsSearchDocumentDto
                {
                    Reference = latest.Reference,
                    Count = g.Select(x => x.Article.Id).Distinct().Count(),
                    ArticleId = latest.Article.Id,
                    Title = latest.Article.Row.Title,
                    Url = latest.Article.Row.Url,
                    PublishedAt = latest.Article.PublishedAt,
                };
            })
            .OrderByDescending(d => d.Count)
            .ThenByDescending(d => d.PublishedAt)
            .Take(MaxDocuments)
            .ToList();

        return result;
    }

    /// <summary>
    /// The topics the words name: by a keyword of the topic ("chatgpt", "lừa đảo", "deepfake") or by its label ("an toàn").
    /// </summary>
    public static IReadOnlyList<string> NamedTopics(NewsQuery query)
    {
        if (query.IsEmpty) return Array.Empty<string>();
        var byKeyword = NewsClassifier.Classify(query.Text, null, DigitalNews.Scope.Focused, DigitalNews.Kind.Press).Topics;
        var byLabel = NewsLexicon.Topics.Where(t => query.Matches(NewsText.Plain(t.Label))).Select(t => t.Code);
        return byKeyword.Concat(byLabel).Distinct(StringComparer.Ordinal).ToList();
    }

    private static bool NamesAny(NewsQuery query, string plainPadded) =>
        query.Words.Any(word => plainPadded.Contains(" " + word, StringComparison.Ordinal));

    private static NewsSearchTopicDto TopicDto(string code, int count)
    {
        var topic = NewsLexicon.Topics.First(t => t.Code == code);
        return new NewsSearchTopicDto { Code = code, Label = topic.Label, Domain = topic.Domain, Count = count };
    }

    private static NewsSearchSourceDto SourceDto(NewsSourceInfo source, int count) => new()
    {
        Id = source.Id,
        Name = source.Name,
        Kind = source.Kind,
        Region = source.Region,
        Count = count,
    };
}
