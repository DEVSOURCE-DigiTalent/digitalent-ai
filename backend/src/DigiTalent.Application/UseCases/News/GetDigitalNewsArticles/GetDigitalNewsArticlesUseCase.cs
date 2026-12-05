using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.Models;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.News.GetDigitalNewsArticles;

/// <summary>
/// GET /digital-news/articles — the news feed with its filters, newest first. Collapsed (default), a story told by
/// several sources is one card: its most official article, with the other sources listed on it.
/// </summary>
public class GetDigitalNewsArticlesUseCase(
    IApplicationDbContext context,
    DigitalNewsCorpusCache cache,
    TimeProvider time) : IUseCase<GetDigitalNewsArticlesUseCaseInput, PagedList<NewsArticleDto>>
{
    public async Task<PagedList<NewsArticleDto>> ExecuteAsync(GetDigitalNewsArticlesUseCaseInput input)
    {
        var now = time.GetUtcNow();
        var corpus = await cache.GetAsync(context, now);
        var matching = Filter(corpus, input, now).ToList();

        // Collapsed: one card per story, placed by its newest article, showing its most official one.
        var cards = input.Collapse && input.StoryId is null
            ? matching
                .GroupBy(a => a.StoryId)
                .Select(g => (Card: g.OrderBy(NewsCorpus.KindRank).ThenBy(a => a.PublishedAt).First(), Latest: g.Max(a => a.PublishedAt)))
                .OrderByDescending(x => x.Latest)
                .ThenBy(x => x.Card.Id)
                .Select(x => x.Card)
                .ToList()
            : matching;

        return new PagedList<NewsArticleDto>
        {
            Items = cards.Skip((input.PageIndex - 1) * input.PageSize).Take(input.PageSize).Select(corpus.ToDto).ToList(),
            PageIndex = input.PageIndex,
            PageSize = input.PageSize,
            TotalItems = cards.Count,
        };
    }

    public static IEnumerable<ClassifiedArticle> Filter(NewsCorpus corpus, GetDigitalNewsArticlesUseCaseInput input, DateTimeOffset now)
    {
        var from = now.AddDays(-input.Days);
        var search = NewsQuery.Parse(input.Search);
        foreach (var article in corpus.Articles)
        {
            if (article.PublishedAt < from) break; // newest first
            if (input.StoryId is { } story && article.StoryId != story) continue;
            if (input.Domain is { } domain && !article.Class.Domains.Contains(domain)) continue;
            if (!string.IsNullOrEmpty(input.Topic) && !article.Class.Topics.Contains(input.Topic)) continue;
            if (!string.IsNullOrEmpty(input.Region) && article.Source.Region != input.Region) continue;
            if (!string.IsNullOrEmpty(input.Kind) && article.Source.Kind != input.Kind) continue;
            if (input.SourceId is { } source && article.Row.SourceId != source) continue;
            if (input.PolicyOnly && !article.Class.IsPolicy) continue;
            // Every word, in any order, at the start of a word of the title, summary, source or document number.
            if (!search.IsEmpty && !search.Matches(article)) continue;
            yield return article;
        }
    }
}
