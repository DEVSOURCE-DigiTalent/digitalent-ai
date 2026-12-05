using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.News.GetNewsAiInsight;

/// <summary>
/// GET /digital-news/ai-insight — the trends of the window as the AI reads them (<see cref="NewsTrendDigest"/> →
/// <see cref="IGeminiService.AnalyzeNewsTrendsAsync"/> → <see cref="NewsTrendInsight.Ground"/>), for the whole bulletin
/// or only the articles about a search. The news is public: one analysis serves every organization, kept while the
/// articles are the same and at least <see cref="DigitalNewsOptions.AiInsightMinutes"/> once news came in.
/// No key → 400 AI_NOT_CONFIGURED; no answer → the last analysis (marked outdated) or 400 AI_UNAVAILABLE — never a
/// made-up one. A person may ask about searches <see cref="DigitalNewsOptions.AiQuestionsPerHour"/> times an hour
/// beyond the cache (409 AI_RATE_LIMITED).
/// </summary>
public class GetNewsAiInsightUseCase(
    IApplicationDbContext context,
    DigitalNewsCorpusCache corpusCache,
    DigitalNewsInsightCache insights,
    DigitalNewsOptions options,
    IGeminiService gemini,
    ICurrentUser currentUser,
    TimeProvider time) : IUseCase<GetNewsAiInsightUseCaseInput, NewsAiInsightDto>
{
    public const string NotConfigured = "AI_NOT_CONFIGURED";
    public const string Unavailable = "AI_UNAVAILABLE";
    public const string RateLimited = "AI_RATE_LIMITED";

    public async Task<NewsAiInsightDto> ExecuteAsync(GetNewsAiInsightUseCaseInput input)
    {
        var now = time.GetUtcNow();
        var corpus = await corpusCache.GetAsync(context, now);
        var collectingSince = await context.NewsArticles.AsNoTracking().MinAsync(a => (DateTimeOffset?)a.FetchedAt);
        var comparable = NewsAnalysis.ComparisonReady(collectingSince, now, input.Days);
        var digest = NewsTrendDigest.Build(corpus, now, input.Days, input.Q?.Trim(), comparable);
        var key = DigitalNewsInsightCache.Key(input.Days, digest.Input.Focus);

        if (Cached(key, digest, now) is { } hit) return hit;
        if (digest.Input.Items.Count < NewsTrendDigest.MinArticles) return NewsTrendInsight.NotEnough(digest, now);
        if (!gemini.IsConfigured) throw new BadRequestException("Chưa cấu hình khóa AI (Gemini).", "ai", NotConfigured);

        var gate = insights.GateFor(key);
        await gate.WaitAsync();
        try
        {
            // Another reader may have made it while this one waited.
            if (Cached(key, digest, now) is { } made) return made;
            if (digest.Input.Focus is not null && currentUser.UserId is { } userId
                && !insights.TryAsk(userId, now, Math.Max(1, options.AiQuestionsPerHour)))
            {
                throw new ConflictException(
                    "Bạn đã hỏi AI nhiều lần trong một giờ qua. Thử lại sau ít phút, hoặc xem phân tích của cả bản tin.", "ai", RateLimited);
            }

            var insight = await AnalyseAsync(digest, now);
            if (insight is null)
            {
                var last = insights.Get(key);
                if (last is not null && now - last.CreatedAt < DigitalNewsInsightCache.MaxStale) return last.Insight.WithOutdated(true);
                throw new BadRequestException("AI chưa trả lời được, thử lại sau ít phút.", "ai", Unavailable);
            }

            insights.Put(key, new DigitalNewsInsightCache.Entry(digest.Fingerprint, now, insight));
            return insight;
        }
        finally
        {
            gate.Release();
        }
    }

    /// <summary>The kept analysis while it still holds: same articles, or news came in but it is not old enough yet.</summary>
    private NewsAiInsightDto? Cached(string key, NewsTrendDigest digest, DateTimeOffset now)
    {
        if (insights.Get(key) is not { } entry) return null;
        if (entry.Fingerprint == digest.Fingerprint) return entry.Insight.WithOutdated(false);
        return now - entry.CreatedAt < TimeSpan.FromMinutes(Math.Max(1, options.AiInsightMinutes))
            ? entry.Insight.WithOutdated(true)
            : null;
    }

    private async Task<NewsAiInsightDto?> AnalyseAsync(NewsTrendDigest digest, DateTimeOffset now)
    {
        await insights.Running.WaitAsync();
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(Math.Max(10, options.AiTimeoutSeconds)));
            var answer = await gemini.AnalyzeNewsTrendsAsync(digest.Input, timeout.Token);
            return answer is null ? null : NewsTrendInsight.Ground(answer, digest, now);
        }
        catch (OperationCanceledException)
        {
            return null;
        }
        finally
        {
            insights.Running.Release();
        }
    }
}
