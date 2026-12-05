namespace DigiTalent.Application.UseCases.News;

/// <summary>An article as the story finder sees it.</summary>
public sealed record StoryCandidate(Guid Id, string Title, Guid SourceId, DateTimeOffset PublishedAt);

/// <summary>How close two titles are (for tuning the thresholds on real news).</summary>
public sealed record StoryPairScore(
    Guid A, Guid B, double Cosine, int RareShared, int RareNames, bool SameSource, bool DifferentPlaces, bool Joins);

/// <summary>
/// Finds the same story told by several sources. Titles are cut into words and word pairs, each weighted by how rare it
/// is in the set (TF-IDF); two articles at most <see cref="Window"/> apart join when the cosine of their weights is high
/// enough and they share rare words. Squared weights let the distinct names lead: "Việt Nam – Nhật Bản hợp tác công
/// nghệ" and "Việt Nam – Đức hợp tác công nghệ" share a template, not a story. Two rare names in common (an acronym
/// or a brand such as "OpenAI", "GPT-6", "5G") join with a lower cosine, which also joins an English launch and its
/// Vietnamese report. Two titles naming different places (Đức / Nga, Hà Tĩnh / Đà Nẵng) never join, and two articles of
/// the same source join only when they are nearly the same title (a series or a product name repeats across posts that
/// are not one story). Pure and deterministic: the same articles always give the same stories.
/// </summary>
public static class NewsStoryClusterer
{
    /// <summary>Two articles further apart than this are not one story.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromHours(72);

    /// <summary>Cosine needed to join, with at least two rare words in common.</summary>
    public const double JoinCosine = 0.40;

    /// <summary>Or: two rare names in common and at least this cosine.</summary>
    public const double JoinNames = 0.18;

    /// <summary>Two articles of the same source: only a near copy (an update of the same piece).</summary>
    public const double JoinSameSource = 0.60;

    private sealed record Prepared(
        StoryCandidate Article, HashSet<string> Tokens, HashSet<string> Names, IReadOnlySet<string> Places, double Norm);

    /// <summary>Returns, for every article, the id of its story's first article (an article alone is its own story).</summary>
    public static IReadOnlyDictionary<Guid, Guid> Cluster(IReadOnlyList<StoryCandidate> articles)
    {
        var result = new Dictionary<Guid, Guid>(articles.Count);
        if (articles.Count == 0) return result;

        var (prepared, idf, rareLimit, documentFrequency) = Prepare(articles);
        var stories = new List<(Guid Root, List<Prepared> Members)>();
        foreach (var article in prepared)
        {
            if (article.Tokens.Count == 0)
            {
                result[article.Article.Id] = article.Article.Id;
                continue;
            }

            (Guid Root, List<Prepared> Members)? best = null;
            var bestScore = 0.0;
            foreach (var story in stories)
            {
                foreach (var member in story.Members)
                {
                    if (article.Article.PublishedAt - member.Article.PublishedAt > Window) continue;
                    var score = Score(article, member, idf, documentFrequency, rareLimit);
                    if (score.Joins && score.Cosine > bestScore)
                    {
                        bestScore = score.Cosine;
                        best = story;
                    }
                }
            }

            if (best is { } chosen)
            {
                chosen.Members.Add(article);
                result[article.Article.Id] = chosen.Root;
            }
            else
            {
                stories.Add((article.Article.Id, new List<Prepared> { article }));
                result[article.Article.Id] = article.Article.Id;
            }

            // Stories that can no longer grow are dropped from the search.
            stories.RemoveAll(s => article.Article.PublishedAt - s.Members[^1].Article.PublishedAt > Window);
        }

        return result;
    }

    /// <summary>Every pair at most <see cref="Window"/> apart with a cosine of at least <paramref name="minimum"/>.</summary>
    public static IReadOnlyList<StoryPairScore> Explain(IReadOnlyList<StoryCandidate> articles, double minimum)
    {
        var (prepared, idf, rareLimit, documentFrequency) = Prepare(articles);
        var pairs = new List<StoryPairScore>();
        for (var i = 0; i < prepared.Count; i++)
        for (var j = i + 1; j < prepared.Count; j++)
        {
            if (prepared[j].Article.PublishedAt - prepared[i].Article.PublishedAt > Window) break;
            var score = Score(prepared[j], prepared[i], idf, documentFrequency, rareLimit);
            if (score.Cosine >= minimum) pairs.Add(score);
        }
        return pairs.OrderByDescending(p => p.Cosine).ToList();
    }

    private static (List<Prepared> Prepared, Func<string, double> Idf, int RareLimit, Dictionary<string, int> DocumentFrequency) Prepare(
        IReadOnlyList<StoryCandidate> articles)
    {
        var ordered = articles.OrderBy(a => a.PublishedAt).ThenBy(a => a.Id).ToList();
        var tokens = ordered.Select(a => Tokens(a.Title)).ToList();

        var documentFrequency = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var set in tokens)
            foreach (var token in set)
                documentFrequency[token] = documentFrequency.GetValueOrDefault(token) + 1;
        var total = Math.Max(1, ordered.Count);
        double Idf(string token) => Math.Log(1.0 + total / (double)documentFrequency.GetValueOrDefault(token, 1));
        // A token counts as rare when it is in at most 3 % of the titles (at least 4, so a story told by four sources
        // still has rare words; at most 15).
        var rareLimit = Math.Max(4, Math.Min(15, (int)Math.Ceiling(total * 0.03)));

        var prepared = ordered
            .Select((a, i) => new Prepared(
                a, tokens[i], Names(a.Title), NewsClassifier.Places(a.Title), Math.Sqrt(tokens[i].Sum(t => Math.Pow(Idf(t), 2)))))
            .ToList();
        return (prepared, Idf, rareLimit, documentFrequency);
    }

    private static StoryPairScore Score(
        Prepared a,
        Prepared b,
        Func<string, double> idf,
        IReadOnlyDictionary<string, int> documentFrequency,
        int rareLimit)
    {
        double shared = 0;
        var rareShared = 0;
        foreach (var token in a.Tokens)
        {
            if (!b.Tokens.Contains(token)) continue;
            shared += Math.Pow(idf(token), 2);
            if (documentFrequency[token] <= rareLimit) rareShared++;
        }
        var cosine = shared <= 0 || a.Norm <= 0 || b.Norm <= 0 ? 0 : shared / (a.Norm * b.Norm);
        var rareNames = a.Names.Count(n => b.Names.Contains(n) && documentFrequency.TryGetValue(n, out var df) && df <= rareLimit);
        var sameSource = a.Article.SourceId == b.Article.SourceId;
        var differentPlaces = a.Places.Count > 0 && b.Places.Count > 0 && !a.Places.Overlaps(b.Places);
        var joins = !differentPlaces && (sameSource
            ? cosine >= JoinSameSource && rareShared >= 2
            : (cosine >= JoinCosine && rareShared >= 2) || (rareNames >= 2 && cosine >= JoinNames));
        return new StoryPairScore(
            a.Article.Id, b.Article.Id, Math.Round(cosine, 4), rareShared, rareNames, sameSource, differentPlaces, joins);
    }

    /// <summary>
    /// The names of a title, folded like <see cref="Tokens"/>: words with two capitals or more ("OpenAI", "GPT", "VinFuture"),
    /// words mixing letters and digits ("5G", "H100"), and the number written right after a name ("GPT-6" → "gpt", "6").
    /// </summary>
    public static HashSet<string> Names(string title)
    {
        var words = NewsText.Words(NewsText.PadKeepCase(title));
        var set = new HashSet<string>(StringComparer.Ordinal);
        for (var i = 0; i < words.Length; i++)
        {
            var word = words[i];
            var capitals = word.Count(char.IsUpper);
            var mixed = word.Any(char.IsDigit) && word.Any(char.IsLetter);
            if (capitals >= 2 || mixed)
            {
                set.Add(word.ToLowerInvariant());
                if (i + 1 < words.Length && words[i + 1].All(char.IsDigit)) set.Add(words[i + 1]);
            }
        }
        return set;
    }

    /// <summary>Words (not stop words, not one letter) and pairs of consecutive words of a title.</summary>
    public static HashSet<string> Tokens(string title)
    {
        var words = NewsText.Words(NewsText.Fold(title))
            .Where(w => (w.Length > 1 || char.IsDigit(w[0])) && !NewsLexicon.StopWords.Contains(w))
            .ToList();
        var set = new HashSet<string>(words, StringComparer.Ordinal);
        for (var i = 0; i + 1 < words.Count; i++) set.Add(words[i] + "_" + words[i + 1]);
        return set;
    }
}
