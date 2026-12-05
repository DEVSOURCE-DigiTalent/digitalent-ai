using System.Security.Cryptography;
using System.Text;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.News;

public sealed class NewsIngestionResult
{
    /// <summary>False when another read was running: nothing was done.</summary>
    public bool Ran { get; set; }
    public int Sources { get; set; }
    public int Succeeded { get; set; }
    public int Failed { get; set; }
    public int NewArticles { get; set; }
    public DateTimeOffset At { get; set; }
}

/// <summary>
/// Reads every ACTIVE news source and stores the new articles: the feeds are read in parallel (one broken feed never
/// stops the others), links are checked (http / https), a link already stored is skipped, articles of a MIXED source
/// are kept only when they are about a digital / AI topic, articles older than <see cref="NewsCorpus.Days"/> days or
/// dated in the future are dropped or set to now. Each source records how its last read went. One run at a time.
/// </summary>
public static class DigitalNewsIngestion
{
    /// <summary>Feeds read at the same time.</summary>
    public const int Parallelism = 4;

    /// <summary>Items taken from one feed per read (newest first).</summary>
    public const int MaxItemsPerFeed = 60;

    private static readonly SemaphoreSlim Gate = new(1, 1);

    public static async Task<NewsIngestionResult> RunAsync(
        IApplicationDbContext context,
        INewsFeedReader reader,
        DateTimeOffset now,
        CancellationToken cancellationToken = default)
    {
        if (!await Gate.WaitAsync(0, cancellationToken)) return new NewsIngestionResult { Ran = false, At = now };
        try
        {
            return await RunLockedAsync(context, reader, now, cancellationToken);
        }
        finally
        {
            Gate.Release();
        }
    }

    private static async Task<NewsIngestionResult> RunLockedAsync(
        IApplicationDbContext context,
        INewsFeedReader reader,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var sources = await context.NewsSources
            .Where(s => s.Status == Statuses.NewsSource.Active)
            .OrderBy(s => s.Code)
            .ToListAsync(cancellationToken);

        // Network first, in parallel; the DbContext is used afterwards, on this thread only.
        var results = new (NewsSource Source, NewsFeedResult Result)[sources.Count];
        using var throttle = new SemaphoreSlim(Parallelism, Parallelism);
        await Task.WhenAll(sources.Select(async (source, index) =>
        {
            await throttle.WaitAsync(cancellationToken);
            try
            {
                var offset = source.Language == DigitalNews.Language.Vietnamese ? NewsAnalysis.VietnamOffset : TimeSpan.Zero;
                NewsFeedResult result;
                try
                {
                    result = await reader.ReadAsync(source.FeedUrl, offset, cancellationToken);
                }
                catch (Exception ex) when (ex is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
                {
                    result = NewsFeedResult.Fail(ex.GetType().Name);
                }
                results[index] = (source, result);
            }
            finally
            {
                throttle.Release();
            }
        }));

        var outcome = new NewsIngestionResult { Ran = true, Sources = sources.Count, At = now };
        var oldest = now.AddDays(-NewsCorpus.Days);
        var candidates = new List<(NewsSource Source, NewsFeedItem Item, string Url, string Key)>();
        foreach (var (source, result) in results)
        {
            source.LastCheckedAt = now;
            if (!result.Succeeded)
            {
                source.ConsecutiveFailures++;
                source.LastError = Truncate(result.Error ?? "Không đọc được nguồn.", 300);
                outcome.Failed++;
                continue;
            }

            source.ConsecutiveFailures = 0;
            source.LastError = null;
            source.LastSuccessAt = now;
            outcome.Succeeded++;

            foreach (var item in result.Items.Take(MaxItemsPerFeed))
            {
                var url = NormalizeUrl(item.Url);
                var title = Truncate(item.Title.Trim(), 500);
                if (url is null || title.Length == 0) continue;
                if (item.PublishedAt is { } published && published < oldest) continue;
                if (source.Scope == DigitalNews.Scope.Mixed &&
                    !NewsClassifier.Classify(title, item.Summary, source.Scope, source.Kind).Relevant) continue;
                candidates.Add((source, item with { Title = title }, url, UrlKey(url)));
            }
        }

        // One row per link, also when two feeds carry the same article.
        var keys = candidates.Select(c => c.Key).Distinct().ToList();
        var known = keys.Count == 0
            ? new HashSet<string>()
            : (await context.NewsArticles.Where(a => keys.Contains(a.UrlKey)).Select(a => a.UrlKey).ToListAsync(cancellationToken))
                .ToHashSet(StringComparer.Ordinal);
        foreach (var (source, item, url, key) in candidates)
        {
            if (!known.Add(key)) continue;
            var published = item.PublishedAt is { } at && at <= now ? at : now;
            context.NewsArticles.Add(new NewsArticle
            {
                SourceId = source.Id,
                Url = Truncate(url, 1000),
                UrlKey = key,
                Title = item.Title,
                Summary = string.IsNullOrWhiteSpace(item.Summary) ? null : Truncate(item.Summary.Trim(), 1000),
                ImageUrl = NormalizeUrl(item.ImageUrl) is { Length: <= 1000 } image ? image : null,
                PublishedAt = published,
                FetchedAt = now,
                Status = Statuses.NewsArticle.Visible,
            });
            outcome.NewArticles++;
        }

        await context.SaveChangesAsync(cancellationToken);
        return outcome;
    }

    /// <summary>An absolute http / https link without its #fragment and tracking parameters (utm_*), else null.</summary>
    public static string? NormalizeUrl(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        if (!Uri.TryCreate(raw.Trim(), UriKind.Absolute, out var uri)) return null;
        if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return null;

        var builder = new UriBuilder(uri) { Fragment = string.Empty };
        if (!string.IsNullOrEmpty(builder.Query))
        {
            var kept = builder.Query.TrimStart('?')
                .Split('&', StringSplitOptions.RemoveEmptyEntries)
                .Where(p => !p.StartsWith("utm_", StringComparison.OrdinalIgnoreCase))
                .ToList();
            builder.Query = string.Join('&', kept);
        }
        if (builder.Uri.IsDefaultPort) builder.Port = -1;
        return builder.Uri.AbsoluteUri;
    }

    /// <summary>SHA-256 (hex, lower case) of the normalized link without its scheme: http and https are one article.</summary>
    public static string UrlKey(string normalizedUrl)
    {
        var withoutScheme = normalizedUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ? normalizedUrl[8..]
            : normalizedUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ? normalizedUrl[7..]
            : normalizedUrl;
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(withoutScheme.TrimEnd('/').ToLowerInvariant()));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..(max - 1)].TrimEnd() + "…";
}
