using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.News.SearchDigitalNews;

/// <summary>
/// GET /digital-news/search — the search box of the news page (<see cref="NewsSearch"/>): how much the window says about
/// the words, the best articles, and the topics, domains, sources and documents they name. Same for every organization.
/// </summary>
public class SearchDigitalNewsUseCase(
    IApplicationDbContext context,
    DigitalNewsCorpusCache cache,
    TimeProvider time) : IUseCase<SearchDigitalNewsUseCaseInput, DigitalNewsSearchDto>
{
    public async Task<DigitalNewsSearchDto> ExecuteAsync(SearchDigitalNewsUseCaseInput input)
    {
        var now = time.GetUtcNow();
        var corpus = await cache.GetAsync(context, now);
        return NewsSearch.Run(corpus, input.Q, input.Days, now);
    }
}
