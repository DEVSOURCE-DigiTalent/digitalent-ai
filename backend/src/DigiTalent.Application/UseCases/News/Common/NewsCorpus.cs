using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.News;

/// <summary>A source as the analysis needs it.</summary>
public sealed record NewsSourceInfo(Guid Id, string Code, string Name, string Kind, string Region, string Language, string Scope);

/// <summary>A stored article as read from the database, before any analysis.</summary>
public sealed record NewsArticleRow(
    Guid Id, Guid SourceId, string Title, string? Summary, string Url, string? ImageUrl, DateTimeOffset PublishedAt);

/// <summary>An article with its classification, source and story.</summary>
public sealed class ClassifiedArticle
{
    public required NewsArticleRow Row { get; init; }
    public required NewsSourceInfo Source { get; init; }
    public required NewsClassification Class { get; init; }
    public Guid StoryId { get; set; }

    public Guid Id => Row.Id;
    public DateTimeOffset PublishedAt => Row.PublishedAt;
    public bool Domestic => Source.Region == DigitalNews.Region.Vietnam;

    private IReadOnlyList<int>? _titleDomains;

    /// <summary>
    /// The domains the title alone names with a strong word (the summary may add others in passing). Computed once,
    /// on first use; a race between two readers computes the same list twice.
    /// </summary>
    public IReadOnlyList<int> TitleDomains => _titleDomains ??= NewsClassifier.StrongDomains(Row.Title);

    private string? _searchText;
    private string? _searchTitle;

    /// <summary>
    /// Title, summary, source name and document numbers, folded and without accents (<see cref="NewsText.Plain"/>), for
    /// <see cref="NewsQuery"/>. Computed once, on first search.
    /// </summary>
    public string SearchText => _searchText ??= NewsText.Plain(
        Row.Title + " " + Row.Summary + " " + Source.Name + " " + string.Join(" ", Class.DocumentRefs));

    /// <summary>The title alone, as <see cref="SearchText"/>: a word found in the title ranks the article higher.</summary>
    public string SearchTitle => _searchTitle ??= NewsText.Plain(Row.Title);
}

/// <summary>
/// The relevant articles of the last <see cref="Days"/> days, classified and grouped into stories, newest first.
/// Built once per change of the stored articles (<see cref="DigitalNewsCorpusCache"/>) and then only read.
/// </summary>
public sealed class NewsCorpus
{
    /// <summary>The longest window the page offers.</summary>
    public const int Days = 90;

    /// <summary>At most this many articles are analysed (newest first).</summary>
    public const int MaxArticles = 6000;

    /// <summary>Order in which a story's sources are listed and its title is chosen: most official first.</summary>
    public static readonly IReadOnlyList<string> KindPriority = new[]
    {
        DigitalNews.Kind.Government, DigitalNews.Kind.Organization, DigitalNews.Kind.Press,
        DigitalNews.Kind.Research, DigitalNews.Kind.Industry,
    };

    public required IReadOnlyList<ClassifiedArticle> Articles { get; init; }
    public required IReadOnlyDictionary<Guid, ClassifiedArticle> ById { get; init; }
    /// <summary>Story id → its articles, most official first, then oldest first.</summary>
    public required IReadOnlyDictionary<Guid, IReadOnlyList<ClassifiedArticle>> Stories { get; init; }

    public static NewsCorpus Build(IEnumerable<NewsArticleRow> rows, IReadOnlyDictionary<Guid, NewsSourceInfo> sources)
    {
        var articles = new List<ClassifiedArticle>();
        foreach (var row in rows)
        {
            if (!sources.TryGetValue(row.SourceId, out var source)) continue;
            var classification = NewsClassifier.Classify(row.Title, row.Summary, source.Scope, source.Kind);
            if (!classification.Relevant) continue;
            articles.Add(new ClassifiedArticle { Row = row, Source = source, Class = classification });
        }

        var storyOf = NewsStoryClusterer.Cluster(
            articles.Select(a => new StoryCandidate(a.Id, a.Row.Title, a.Row.SourceId, a.PublishedAt)).ToList());
        foreach (var article in articles) article.StoryId = storyOf.TryGetValue(article.Id, out var story) ? story : article.Id;

        var stories = articles
            .GroupBy(a => a.StoryId)
            .ToDictionary(g => g.Key, g => (IReadOnlyList<ClassifiedArticle>)g.OrderBy(KindRank).ThenBy(a => a.PublishedAt).ToList());

        var ordered = articles.OrderByDescending(a => a.PublishedAt).ThenBy(a => a.Id).ToList();
        return new NewsCorpus
        {
            Articles = ordered,
            ById = ordered.ToDictionary(a => a.Id),
            Stories = stories,
        };
    }

    public static int KindRank(ClassifiedArticle article)
    {
        var index = KindPriority.ToList().IndexOf(article.Source.Kind);
        return index < 0 ? KindPriority.Count : index;
    }

    /// <summary>Distinct sources of a story.</summary>
    public int StorySourceCount(Guid storyId) =>
        Stories.TryGetValue(storyId, out var members) ? members.Select(m => m.Row.SourceId).Distinct().Count() : 1;

    public NewsArticleDto ToDto(ClassifiedArticle article)
    {
        var members = Stories.TryGetValue(article.StoryId, out var list) ? list : new[] { article };
        return new NewsArticleDto
        {
            Id = article.Id,
            Title = article.Row.Title,
            Summary = article.Row.Summary,
            Url = article.Row.Url,
            ImageUrl = article.Row.ImageUrl,
            PublishedAt = article.PublishedAt,
            Source = new NewsSourceRefDto
            {
                Id = article.Source.Id,
                Code = article.Source.Code,
                Name = article.Source.Name,
                Kind = article.Source.Kind,
                Region = article.Source.Region,
                Language = article.Source.Language,
            },
            Domains = article.Class.Domains.ToList(),
            Topics = article.Class.Topics.ToList(),
            IsPolicy = article.Class.IsPolicy,
            DocumentRefs = article.Class.DocumentRefs.ToList(),
            StoryId = article.StoryId,
            StorySourceCount = members.Select(m => m.Row.SourceId).Distinct().Count(),
            // One line per other source (its first article of the story).
            AlsoReportedBy = members
                .Where(m => m.Row.SourceId != article.Row.SourceId)
                .GroupBy(m => m.Row.SourceId)
                .Select(g => g.First())
                .Take(8)
                .Select(m => new NewsCoverageDto
                {
                    ArticleId = m.Id,
                    SourceName = m.Source.Name,
                    Kind = m.Source.Kind,
                    Region = m.Source.Region,
                    Url = m.Row.Url,
                    PublishedAt = m.PublishedAt,
                })
                .ToList(),
        };
    }
}

/// <summary>
/// Keeps the built <see cref="NewsCorpus"/> while the stored articles do not change (same count, same last change, same
/// day): the analysis is not redone on every page load. Singleton; one build at a time.
/// </summary>
public sealed class DigitalNewsCorpusCache
{
    private static readonly TimeSpan MaxAge = TimeSpan.FromMinutes(30);
    private readonly SemaphoreSlim _gate = new(1, 1);
    private sealed record Entry(string Version, DateTimeOffset BuiltAt, NewsCorpus Corpus);

    // A reference: read and replaced atomically by concurrent requests.
    private volatile Entry? _current;

    public async Task<NewsCorpus> GetAsync(IApplicationDbContext context, DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var from = now.AddDays(-NewsCorpus.Days);
        var visible = context.NewsArticles.AsNoTracking()
            .Where(a => a.Status == Statuses.NewsArticle.Visible && a.PublishedAt >= from);
        var count = await visible.CountAsync(cancellationToken);
        var lastChange = await visible.MaxAsync(a => (DateTimeOffset?)a.UpdatedAt, cancellationToken);
        var sourceChange = await context.NewsSources.AsNoTracking().MaxAsync(s => (DateTimeOffset?)s.UpdatedAt, cancellationToken);
        // Source edits (kind, scope) change the analysis too; LastCheckedAt changes UpdatedAt on every read, which only
        // costs a rebuild per read cycle.
        var version = $"{count}|{lastChange?.UtcTicks}|{sourceChange?.UtcTicks}|{from:yyyyMMdd}";

        if (_current is { } cached && cached.Version == version && now - cached.BuiltAt < MaxAge) return cached.Corpus;

        await _gate.WaitAsync(cancellationToken);
        try
        {
            if (_current is { } again && again.Version == version && now - again.BuiltAt < MaxAge) return again.Corpus;

            var sources = await context.NewsSources.AsNoTracking()
                .Select(s => new NewsSourceInfo(s.Id, s.Code, s.Name, s.Kind, s.Region, s.Language, s.Scope))
                .ToDictionaryAsync(s => s.Id, cancellationToken);
            var rows = await visible
                .OrderByDescending(a => a.PublishedAt)
                .Take(NewsCorpus.MaxArticles)
                .Select(a => new NewsArticleRow(a.Id, a.SourceId, a.Title, a.Summary, a.Url, a.ImageUrl, a.PublishedAt))
                .ToListAsync(cancellationToken);

            var corpus = NewsCorpus.Build(rows, sources);
            _current = new Entry(version, now, corpus);
            return corpus;
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>Forgets the corpus (after new articles were stored).</summary>
    public void Invalidate() => _current = null;
}
