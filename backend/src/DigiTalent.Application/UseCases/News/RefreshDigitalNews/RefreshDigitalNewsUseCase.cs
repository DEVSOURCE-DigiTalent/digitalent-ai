using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.News.RefreshDigitalNews;

/// <summary>
/// POST /digital-news/refresh — reads every source now instead of waiting for the background. Not more often than
/// every <see cref="DigitalNewsOptions.ManualCooldownMinutes"/> minutes (counted from the last read, by anyone): asking
/// earlier answers COOLDOWN and reads nothing — the publishers' servers are not ours to load.
/// </summary>
public class RefreshDigitalNewsUseCase(
    IApplicationDbContext context,
    INewsFeedReader reader,
    DigitalNewsCorpusCache cache,
    DigitalNewsOptions options,
    TimeProvider time) : IUseCase<RefreshDigitalNewsUseCaseInput, RefreshDigitalNewsUseCaseOutput>
{
    public async Task<RefreshDigitalNewsUseCaseOutput> ExecuteAsync(RefreshDigitalNewsUseCaseInput input)
    {
        var now = time.GetUtcNow();
        var last = await context.NewsSources.AsNoTracking().MaxAsync(s => s.LastCheckedAt);
        var cooldown = TimeSpan.FromMinutes(Math.Max(1, options.ManualCooldownMinutes));
        if (last is { } at && now - at < cooldown)
        {
            return new RefreshDigitalNewsUseCaseOutput
            {
                Refreshed = false,
                Reason = "COOLDOWN",
                NextAllowedAt = at + cooldown,
                LastRefreshAt = at,
            };
        }

        var result = await DigitalNewsIngestion.RunAsync(context, reader, now);
        if (!result.Ran)
            return new RefreshDigitalNewsUseCaseOutput { Refreshed = false, Reason = "RUNNING", LastRefreshAt = last };

        cache.Invalidate();
        return new RefreshDigitalNewsUseCaseOutput
        {
            Refreshed = true,
            LastRefreshAt = result.At,
            Sources = result.Sources,
            Succeeded = result.Succeeded,
            Failed = result.Failed,
            NewArticles = result.NewArticles,
        };
    }
}
