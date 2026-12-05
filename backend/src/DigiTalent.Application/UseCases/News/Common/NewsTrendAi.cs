namespace DigiTalent.Application.UseCases.News;

/*
 * What the news AI is given and what it answers (IGeminiService.AnalyzeNewsTrendsAsync). The AI only reads a numbered
 * list of articles and the rule-based figures; every trend and signal it writes must cite the numbers of its articles,
 * and NewsTrendInsight keeps only what cites real ones.
 */

/// <summary>The window the AI reads: figures from the rules, then the numbered articles.</summary>
/// <param name="Focus">What the reader asked about (the articles are already narrowed to it); null = the whole bulletin.</param>
/// <param name="Comparable">False while the window before was not read: the AI must not say "more / fewer than before".</param>
public sealed record NewsTrendAiInput(
    int Days,
    string? Focus,
    bool Comparable,
    int Articles,
    int Domestic,
    int International,
    int PreviousArticles,
    IReadOnlyList<NewsTrendAiDomain> Domains,
    IReadOnlyList<NewsTrendAiTopic> Topics,
    IReadOnlyList<NewsTrendAiDay> Daily,
    IReadOnlyList<NewsTrendAiArticle> Items);

public sealed record NewsTrendAiDomain(int Number, string Name, int Count, int Previous);

/// <param name="Trend">The rules' trend (NEW / RISING / STEADY / FADING).</param>
/// <param name="Signal">EARLY_SIGNAL / LOCAL_FOCUS / SHARED / null.</param>
public sealed record NewsTrendAiTopic(
    string Code, string Label, int Domain, int Count, int Previous, int Domestic, int International, string Trend, string? Signal);

/// <summary>yyyy-MM-dd (Vietnam time).</summary>
public sealed record NewsTrendAiDay(string Date, int Domestic, int International);

/// <param name="Number">The number the AI cites ([1]…).</param>
/// <param name="Date">yyyy-MM-dd, Vietnam time.</param>
/// <param name="Sources">Distinct sources that told the story in the window.</param>
public sealed record NewsTrendAiArticle(
    int Number,
    string Date,
    string Region,
    string Source,
    string Kind,
    string Title,
    string? Summary,
    IReadOnlyList<int> Domains,
    IReadOnlyList<string> Topics,
    int Sources,
    bool IsPolicy);

/// <summary>The AI's answer as written (numbers not checked yet).</summary>
public sealed record NewsTrendAiResult(
    string Headline,
    string Summary,
    IReadOnlyList<NewsTrendAiTrend> Trends,
    IReadOnlyList<NewsTrendAiSignal> Signals,
    IReadOnlyList<NewsTrendAiAction> Actions,
    string Model);

/// <param name="Direction">RISING / NEW / ONGOING / FADING.</param>
/// <param name="Evidence">Numbers of the articles it rests on.</param>
/// <param name="Impact">How much it touches a company, 1 (worth knowing) – 3 (changes how people work, a rule, a big risk); null = not said.</param>
/// <param name="Horizon">NOW (act now) / NEXT (prepare within 3–6 months) / WATCH (keep an eye on it); null = not said.</param>
public sealed record NewsTrendAiTrend(
    string Title,
    string Direction,
    string Explanation,
    string Implication,
    IReadOnlyList<int> Domains,
    IReadOnlyList<string> Topics,
    IReadOnlyList<int> Evidence,
    int? Impact = null,
    string? Horizon = null);

/// <param name="Domains">The competency domains 1–6 it concerns; null = not said.</param>
public sealed record NewsTrendAiSignal(string Title, string Explanation, IReadOnlyList<int> Evidence, IReadOnlyList<int>? Domains = null);

/// <param name="Trends">1-based numbers of the trends the action follows from.</param>
/// <param name="When">NOW (within 30 days) / QUARTER (within 3 months) / YEAR (within the year); null = not said.</param>
public sealed record NewsTrendAiAction(string Title, string Detail, int? Domain, IReadOnlyList<int> Trends, string? When = null);

/* ── What the page receives (GET /digital-news/ai-insight) ── */

/// <summary>An article a trend or signal rests on: the reader opens it on the source's site.</summary>
public sealed class NewsAiEvidenceDto
{
    public Guid ArticleId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Url { get; set; } = string.Empty;
    public string SourceName { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public string Region { get; set; } = string.Empty;
    public DateTimeOffset PublishedAt { get; set; }
}

public sealed class NewsAiTrendDto
{
    public string Title { get; set; } = string.Empty;
    /// <summary>RISING / NEW / ONGOING / FADING.</summary>
    public string Direction { get; set; } = NewsTrendInsight.Ongoing;
    public string Explanation { get; set; } = string.Empty;
    /// <summary>What it means for the company and its people.</summary>
    public string Implication { get; set; } = string.Empty;
    public List<int> Domains { get; set; } = new();
    /// <summary>Topic codes (NewsLexicon.Topics): the page narrows the news list by the first one.</summary>
    public List<string> Topics { get; set; } = new();
    public List<NewsAiEvidenceDto> Evidence { get; set; } = new();
    /// <summary>Distinct sources among the evidence; domestic / international articles among it.</summary>
    public int Sources { get; set; }
    public int Domestic { get; set; }
    public int International { get; set; }
    /// <summary>How much it touches a company: 1 worth knowing, 2 notable for some roles, 3 high (the page sizes its mark by it).</summary>
    public int Impact { get; set; } = 2;
    /// <summary>NOW act now / NEXT prepare within 3–6 months / WATCH keep an eye on it (the ring of the trend map).</summary>
    public string Horizon { get; set; } = NewsTrendInsight.HorizonNext;
}

public sealed class NewsAiSignalDto
{
    public string Title { get; set; } = string.Empty;
    public string Explanation { get; set; } = string.Empty;
    /// <summary>The competency domains 1–6 it concerns (the map puts it in the first one, on the WATCH ring).</summary>
    public List<int> Domains { get; set; } = new();
    public List<NewsAiEvidenceDto> Evidence { get; set; } = new();
}

public sealed class NewsAiActionDto
{
    public string Title { get; set; } = string.Empty;
    public string Detail { get; set; } = string.Empty;
    /// <summary>The competency domain 1–6 it concerns, when there is one.</summary>
    public int? Domain { get; set; }
    /// <summary>1-based numbers of the trends (in <see cref="NewsAiInsightDto.Trends"/>) it follows from.</summary>
    public List<int> Trends { get; set; } = new();
    /// <summary>NOW within 30 days / QUARTER within 3 months / YEAR within the year (the lane of the action plan).</summary>
    public string When { get; set; } = NewsTrendInsight.WhenQuarter;
}

/// <summary>The AI's reading of the window: always labelled as the AI's, each statement tied to its articles.</summary>
public sealed class NewsAiInsightDto
{
    /// <summary>READY, or NOT_ENOUGH_NEWS (too few articles to analyse: the AI was not asked).</summary>
    public string Status { get; set; } = NewsTrendInsight.Ready;
    public int Days { get; set; }
    /// <summary>What the reader asked about; null = the whole bulletin.</summary>
    public string? Focus { get; set; }
    public DateTimeOffset GeneratedAt { get; set; }
    public string? Model { get; set; }
    /// <summary>Articles of the window (about the focus) and how many of them the AI read (one per story, at most 120).</summary>
    public int Articles { get; set; }
    public int ArticlesRead { get; set; }
    /// <summary>The window before was read too: the AI could compare.</summary>
    public bool Comparable { get; set; }
    /// <summary>News came in after this analysis (a new one is made once this one is 45 minutes old).</summary>
    public bool Outdated { get; set; }
    public string Headline { get; set; } = string.Empty;
    public string Summary { get; set; } = string.Empty;
    public List<NewsAiTrendDto> Trends { get; set; } = new();
    public List<NewsAiSignalDto> Signals { get; set; } = new();
    public List<NewsAiActionDto> Actions { get; set; } = new();

    /// <summary>The same analysis with another <see cref="Outdated"/> (the cached one is never changed).</summary>
    public NewsAiInsightDto WithOutdated(bool outdated)
    {
        var copy = (NewsAiInsightDto)MemberwiseClone();
        copy.Outdated = outdated;
        return copy;
    }
}
