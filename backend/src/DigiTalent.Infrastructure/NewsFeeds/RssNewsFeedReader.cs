using System.Net;
using System.Xml;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.News;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Infrastructure.NewsFeeds;

/// <summary>
/// Downloads a feed (typed HttpClient, gzip / brotli accepted, at most <see cref="MaxBytes"/>) and parses it with
/// <see cref="NewsFeedParser"/>. Every failure becomes a short Vietnamese reason on the source, never an exception.
/// </summary>
public sealed class RssNewsFeedReader(HttpClient http, DigitalNewsOptions options, ILogger<RssNewsFeedReader> logger) : INewsFeedReader
{
    /// <summary>A feed larger than this is refused (a feed is a few hundred kilobytes).</summary>
    public const int MaxBytes = 5 * 1024 * 1024;

    public const string UserAgent = "Mozilla/5.0 (compatible; DigiTalentNews/1.0; +digital-competency-news)";

    public async Task<NewsFeedResult> ReadAsync(string feedUrl, TimeSpan defaultOffset, CancellationToken cancellationToken)
    {
        if (!Uri.TryCreate(feedUrl, UriKind.Absolute, out var uri) || (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp))
            return NewsFeedResult.Fail("Đường dẫn nguồn không hợp lệ.");

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(Math.Clamp(options.FeedTimeoutSeconds, 5, 120)));
        try
        {
            // HTTP/2 when the server offers it: some CDNs refuse HTTP/1.1 clients that are not browsers.
            using var request = new HttpRequestMessage(HttpMethod.Get, uri)
            {
                Version = HttpVersion.Version20,
                VersionPolicy = HttpVersionPolicy.RequestVersionOrLower,
            };
            request.Headers.TryAddWithoutValidation("User-Agent", UserAgent);
            request.Headers.TryAddWithoutValidation("Accept",
                "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5");
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            if (!response.IsSuccessStatusCode)
                return NewsFeedResult.Fail($"Nguồn trả lỗi HTTP {(int)response.StatusCode}.");
            if (response.Content.Headers.ContentLength is > MaxBytes)
                return NewsFeedResult.Fail("Nguồn trả về dữ liệu quá lớn.");

            await using var body = await response.Content.ReadAsStreamAsync(timeout.Token);
            using var buffer = new MemoryStream();
            var chunk = new byte[81920];
            int read;
            while ((read = await body.ReadAsync(chunk, timeout.Token)) > 0)
            {
                if (buffer.Length + read > MaxBytes) return NewsFeedResult.Fail("Nguồn trả về dữ liệu quá lớn.");
                buffer.Write(chunk, 0, read);
            }
            buffer.Position = 0;

            var items = NewsFeedParser.Parse(buffer, response.RequestMessage?.RequestUri ?? uri, defaultOffset, DigitalNewsIngestion.MaxItemsPerFeed);
            return NewsFeedResult.Ok(items);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return NewsFeedResult.Fail("Nguồn không phản hồi kịp.");
        }
        catch (HttpRequestException ex)
        {
            logger.LogInformation("News feed {Feed} unreachable: {Message}", feedUrl, ex.Message);
            return NewsFeedResult.Fail(ex.StatusCode is { } code ? $"Nguồn trả lỗi HTTP {(int)code}." : "Không kết nối được tới nguồn.");
        }
        catch (Exception ex) when (ex is XmlException or FormatException)
        {
            logger.LogInformation("News feed {Feed} is not a readable RSS / Atom document: {Message}", feedUrl, ex.Message);
            return NewsFeedResult.Fail("Nguồn không trả về RSS / Atom đọc được.");
        }
    }

    /// <summary>The handler of the typed client: compressed answers, a few redirects, no cookies.</summary>
    public static HttpMessageHandler CreateHandler() => new SocketsHttpHandler
    {
        AutomaticDecompression = DecompressionMethods.All,
        AllowAutoRedirect = true,
        MaxAutomaticRedirections = 5,
        UseCookies = false,
        PooledConnectionLifetime = TimeSpan.FromMinutes(10),
    };
}
