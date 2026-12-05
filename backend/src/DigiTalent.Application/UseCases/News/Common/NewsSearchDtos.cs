namespace DigiTalent.Application.UseCases.News;

/// <summary>A topic of the search: of the matching articles (<c>topTopics</c>) or named by the words (<c>topics</c>).</summary>
public sealed class NewsSearchTopicDto
{
    public string Code { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public int Domain { get; set; }
    /// <summary>Matching articles with the topic (topTopics), or every article of the window with it (topics).</summary>
    public int Count { get; set; }
}

public sealed class NewsSearchDomainDto
{
    public int Number { get; set; }
    public string Name { get; set; } = string.Empty;
    /// <summary>Articles of the window in the domain.</summary>
    public int Count { get; set; }
}

public sealed class NewsSearchSourceDto
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public string Region { get; set; } = string.Empty;
    /// <summary>Matching articles of the source (topSources), or every article of the window from it (sources).</summary>
    public int Count { get; set; }
}

/// <summary>A document number the words name ("Nghị quyết 57", "EU AI Act") and its latest article.</summary>
public sealed class NewsSearchDocumentDto
{
    public string Reference { get; set; } = string.Empty;
    /// <summary>Matching articles that name it.</summary>
    public int Count { get; set; }
    public Guid ArticleId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Url { get; set; } = string.Empty;
    public DateTimeOffset PublishedAt { get; set; }
}

/// <summary>GET /digital-news/search: what the window says about the words typed, and where to go from there.</summary>
public sealed class DigitalNewsSearchDto
{
    /// <summary>The search as typed.</summary>
    public string Query { get; set; } = string.Empty;
    public int Days { get; set; }

    /// <summary>Matching articles of the window.</summary>
    public int Total { get; set; }
    public int Domestic { get; set; }
    public int International { get; set; }
    /// <summary>Distinct stories among them.</summary>
    public int Stories { get; set; }
    public int Policies { get; set; }
    /// <summary>Matching articles per day of the window.</summary>
    public List<NewsDayDto> Daily { get; set; } = new();
    /// <summary>The topics the matching articles are about, most first.</summary>
    public List<NewsSearchTopicDto> TopTopics { get; set; } = new();
    /// <summary>The sources that wrote most of them.</summary>
    public List<NewsSearchSourceDto> TopSources { get; set; } = new();

    /// <summary>The best matching articles, one per story, best first.</summary>
    public List<NewsArticleDto> Articles { get; set; } = new();

    /// <summary>Topics the words name (by a keyword or the label).</summary>
    public List<NewsSearchTopicDto> Topics { get; set; } = new();
    /// <summary>Domains the words name (by name, or through a topic they name).</summary>
    public List<NewsSearchDomainDto> Domains { get; set; } = new();
    /// <summary>Sources whose name the words name.</summary>
    public List<NewsSearchSourceDto> Sources { get; set; } = new();
    /// <summary>Document numbers of the matching articles that a word names ("57" → "57-NQ/TW").</summary>
    public List<NewsSearchDocumentDto> Documents { get; set; } = new();
}
