using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.News.GetDigitalNewsOverview;

/// <summary>
/// GET /digital-news/overview — the analysis of the news page (same for every organization: the sources are public).
/// </summary>
public class GetDigitalNewsOverviewUseCase(
    IApplicationDbContext context,
    DigitalNewsCorpusCache cache,
    DigitalNewsOptions options,
    TimeProvider time) : IUseCase<GetDigitalNewsOverviewUseCaseInput, DigitalNewsOverviewDto>
{
    public async Task<DigitalNewsOverviewDto> ExecuteAsync(GetDigitalNewsOverviewUseCaseInput input)
    {
        var now = time.GetUtcNow();
        var corpus = await cache.GetAsync(context, now);
        var sources = await context.NewsSources.AsNoTracking().ToListAsync();
        var collectingSince = await context.NewsArticles.AsNoTracking().MinAsync(a => (DateTimeOffset?)a.FetchedAt);
        return NewsAnalysis.Overview(corpus, sources, now, input.Days, options.RefreshMinutes, collectingSince);
    }
}
