namespace DigiTalent.Application.UseCases.News.GetDigitalNewsArticles;

public class GetDigitalNewsArticlesUseCaseInput
{
    public int PageIndex { get; set; } = 1;
    public int PageSize { get; set; } = 12;

    /// <summary>7, 30 or 90 days back.</summary>
    public int Days { get; set; } = 30;

    /// <summary>Competency domain 1–6.</summary>
    public int? Domain { get; set; }

    /// <summary>Topic code (NewsLexicon.Topics).</summary>
    public string? Topic { get; set; }

    /// <summary>VN or INTL.</summary>
    public string? Region { get; set; }

    /// <summary>GOVERNMENT / ORGANIZATION / PRESS / RESEARCH / INDUSTRY.</summary>
    public string? Kind { get; set; }

    public Guid? SourceId { get; set; }

    /// <summary>Only the articles of this story (every source, not collapsed).</summary>
    public Guid? StoryId { get; set; }

    /// <summary>Only laws, policies and standards.</summary>
    public bool PolicyOnly { get; set; }

    /// <summary>Words of the title or summary; accents optional.</summary>
    public string? Search { get; set; }

    /// <summary>One card per story (its most official article) instead of one per article.</summary>
    public bool Collapse { get; set; } = true;
}
