namespace DigiTalent.Application.UseCases.News;

/// <summary>Where an article comes from (shown on every card so the reader sees how official it is).</summary>
public sealed class NewsSourceRefDto
{
    public Guid Id { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    /// <summary>GOVERNMENT / ORGANIZATION / PRESS / RESEARCH / INDUSTRY.</summary>
    public string Kind { get; set; } = string.Empty;
    /// <summary>VN / INTL.</summary>
    public string Region { get; set; } = string.Empty;
    public string Language { get; set; } = string.Empty;
}

/// <summary>Another source that told the same story.</summary>
public sealed class NewsCoverageDto
{
    public Guid ArticleId { get; set; }
    public string SourceName { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public string Region { get; set; } = string.Empty;
    public string Url { get; set; } = string.Empty;
    public DateTimeOffset PublishedAt { get; set; }
}

public sealed class NewsArticleDto
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Summary { get; set; }
    public string Url { get; set; } = string.Empty;
    public string? ImageUrl { get; set; }
    public DateTimeOffset PublishedAt { get; set; }
    public NewsSourceRefDto Source { get; set; } = new();
    /// <summary>Competency domains 1–6 (Circular 02/2025) the article's topics belong to.</summary>
    public List<int> Domains { get; set; } = new();
    /// <summary>Topic codes (<see cref="NewsLexicon.Topics"/>).</summary>
    public List<string> Topics { get; set; } = new();
    public bool IsPolicy { get; set; }
    /// <summary>Document numbers in the title ("02/2025/TT-BGDĐT", "EU AI Act").</summary>
    public List<string> DocumentRefs { get; set; } = new();
    /// <summary>The story the article belongs to (its first article's id).</summary>
    public Guid StoryId { get; set; }
    /// <summary>How many different sources told this story.</summary>
    public int StorySourceCount { get; set; }
    /// <summary>The other sources of the story (at most 8), most official first.</summary>
    public List<NewsCoverageDto> AlsoReportedBy { get; set; } = new();
}

public sealed class NewsTotalsDto
{
    public int Articles { get; set; }
    public int PreviousArticles { get; set; }
    public int Domestic { get; set; }
    public int International { get; set; }
    public int Policies { get; set; }
    /// <summary>Stories told by at least two sources.</summary>
    public int SharedStories { get; set; }
    public int ActiveSources { get; set; }
    public int DomesticSources { get; set; }
    public int InternationalSources { get; set; }
}

public sealed class NewsDayDto
{
    /// <summary>yyyy-MM-dd, Vietnam time.</summary>
    public string Date { get; set; } = string.Empty;
    public int Domestic { get; set; }
    public int International { get; set; }
}

public sealed class NewsDomainDto
{
    public int Number { get; set; }
    public string Name { get; set; } = string.Empty;
    public int Count { get; set; }
    public int Previous { get; set; }
    public int Domestic { get; set; }
    public int International { get; set; }
    /// <summary>The domain's topics with the most articles (at most 3).</summary>
    public List<string> TopTopics { get; set; } = new();
    /// <summary>The domain's most covered recent article.</summary>
    public Guid? LeadArticleId { get; set; }
}

public sealed class NewsTopicDto
{
    public string Code { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public int Domain { get; set; }
    public int Count { get; set; }
    public int Previous { get; set; }
    public int Domestic { get; set; }
    public int International { get; set; }
    /// <summary>Share of the domestic articles with a topic that are about this one (0–1).</summary>
    public double DomesticShare { get; set; }
    /// <summary>Share of the international articles with a topic that are about this one (0–1).</summary>
    public double InternationalShare { get; set; }
    /// <summary>
    /// EARLY_SIGNAL = the world talks about it much more than Vietnamese sources (it is likely to come);
    /// LOCAL_FOCUS = Vietnamese sources talk about it much more; SHARED = both; null = too few articles.
    /// </summary>
    public string? Signal { get; set; }
    /// <summary>NEW / RISING / STEADY / FADING against the previous window of the same length.</summary>
    public string Trend { get; set; } = "STEADY";
}

public sealed class NewsStoryDto
{
    public Guid Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public Guid LeadArticleId { get; set; }
    /// <summary>The story's articles, most official first.</summary>
    public List<Guid> ArticleIds { get; set; } = new();
    public int SourceCount { get; set; }
    /// <summary>Distinct domestic / international sources.</summary>
    public int DomesticSources { get; set; }
    public int InternationalSources { get; set; }
    /// <summary>Distinct sources per kind (GOVERNMENT, PRESS…).</summary>
    public Dictionary<string, int> Kinds { get; set; } = new();
    public List<int> Domains { get; set; } = new();
    public List<string> Topics { get; set; } = new();
    public DateTimeOffset FirstSeen { get; set; }
    public DateTimeOffset LastSeen { get; set; }
}

public sealed class NewsSourceDto
{
    public Guid Id { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Publisher { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public string Region { get; set; } = string.Empty;
    public string Language { get; set; } = string.Empty;
    public string HomeUrl { get; set; } = string.Empty;
    /// <summary>OK / FAILING (the last read failed) / WAITING (not read yet).</summary>
    public string Health { get; set; } = "WAITING";
    public DateTimeOffset? LastSuccessAt { get; set; }
    public DateTimeOffset? LatestArticleAt { get; set; }
    /// <summary>Articles kept from this source in the window.</summary>
    public int Articles { get; set; }
}

public sealed class DigitalNewsOverviewDto
{
    public DateTimeOffset GeneratedAt { get; set; }
    /// <summary>When the sources were last read (null = never yet).</summary>
    public DateTimeOffset? LastRefreshAt { get; set; }
    /// <summary>The sources are read again every this many minutes.</summary>
    public int RefreshMinutes { get; set; }
    public int Days { get; set; }
    /// <summary>When the first article was read (null = nothing read yet): before it the page has no news.</summary>
    public DateTimeOffset? CollectingSince { get; set; }
    /// <summary>
    /// True once the sources were read during the window before too: only then are the "previous" counts and the
    /// topic trends a comparison (until then every trend is STEADY and the page says it is still collecting).
    /// </summary>
    public bool ComparisonReady { get; set; }
    public NewsTotalsDto Totals { get; set; } = new();
    public List<NewsDayDto> Daily { get; set; } = new();
    public List<NewsDomainDto> Domains { get; set; } = new();
    public List<NewsTopicDto> Topics { get; set; } = new();
    public List<NewsStoryDto> Stories { get; set; } = new();
    /// <summary>Recent laws, policies and standards (one per story), newest first.</summary>
    public List<Guid> PolicyArticleIds { get; set; } = new();
    public List<NewsSourceDto> Sources { get; set; } = new();
    /// <summary>Every article the lists above refer to.</summary>
    public List<NewsArticleDto> Articles { get; set; } = new();
}
