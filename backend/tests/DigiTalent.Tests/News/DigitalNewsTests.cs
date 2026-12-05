using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.News;
using DigiTalent.Application.UseCases.News.GetDigitalNewsArticles;
using DigiTalent.Application.UseCases.News.GetDigitalNewsOverview;
using DigiTalent.Application.UseCases.News.RefreshDigitalNews;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.News;

/// <summary>Reading the sources, the analysis of the page and the feed, on an in-memory database.</summary>
public class DigitalNewsTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 5, 3, 0, 0, TimeSpan.Zero);

    private static AppDbContext NewContext() =>
        new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    /// <summary>Answers per feed link; a link without an answer fails like an unreachable server.</summary>
    private sealed class FakeReader(Dictionary<string, IReadOnlyList<NewsFeedItem>> feeds) : INewsFeedReader
    {
        public int Calls { get; private set; }

        public Task<NewsFeedResult> ReadAsync(string feedUrl, TimeSpan defaultOffset, CancellationToken cancellationToken)
        {
            Calls++;
            return Task.FromResult(feeds.TryGetValue(feedUrl, out var items)
                ? NewsFeedResult.Ok(items)
                : NewsFeedResult.Fail("Không kết nối được tới nguồn."));
        }
    }

    private static NewsSource Source(string code, string region, string kind, string scope) => new()
    {
        Code = code,
        Name = code,
        Publisher = code,
        Kind = kind,
        Region = region,
        Language = region == DigitalNews.Region.Vietnam ? DigitalNews.Language.Vietnamese : DigitalNews.Language.English,
        HomeUrl = $"https://{code.ToLowerInvariant()}.example",
        FeedUrl = $"https://{code.ToLowerInvariant()}.example/rss",
        Scope = scope,
        Status = Statuses.NewsSource.Active,
    };

    private static NewsFeedItem Item(string title, string url, double hoursAgo, string? summary = null) =>
        new(title, url, summary, null, Now.AddHours(-hoursAgo));

    private static async Task<(AppDbContext Db, NewsSource Vn, NewsSource Gov, NewsSource Intl)> SeededAsync()
    {
        var db = NewContext();
        var vn = Source("VNPRESS", DigitalNews.Region.Vietnam, DigitalNews.Kind.Press, DigitalNews.Scope.Mixed);
        var gov = Source("VNGOV", DigitalNews.Region.Vietnam, DigitalNews.Kind.Government, DigitalNews.Scope.Mixed);
        var intl = Source("INTL", DigitalNews.Region.International, DigitalNews.Kind.Press, DigitalNews.Scope.Focused);
        db.NewsSources.AddRange(vn, gov, intl);
        await db.SaveChangesAsync();
        return (db, vn, gov, intl);
    }

    [Fact]
    public async Task Reading_keeps_new_relevant_articles_once_and_records_each_source()
    {
        var (db, vn, gov, intl) = await SeededAsync();
        var reader = new FakeReader(new()
        {
            [vn.FeedUrl] = new[]
            {
                Item("Doanh nghiệp tăng tốc ứng dụng AI tạo sinh", "https://vnpress.example/ai?utm_source=rss#top", 2),
                Item("Giá vàng hôm nay tăng mạnh", "https://vnpress.example/vang", 3),
                Item("Doanh nghiệp tăng tốc ứng dụng AI tạo sinh", "https://vnpress.example/ai", 2),
                Item("Lừa đảo trực tuyến tăng cuối năm", "javascript:alert(1)", 2),
                Item("Chuyển đổi số ngành y tế", "https://vnpress.example/old", 24 * 120),
                Item("Mạng 5G phủ sóng toàn quốc", "https://vnpress.example/5g", -48),
            },
            [intl.FeedUrl] = new[] { Item("Our research residency opens", "https://intl.example/residency", 5) },
        });

        var first = await DigitalNewsIngestion.RunAsync(db, reader, Now);
        var second = await DigitalNewsIngestion.RunAsync(db, reader, Now.AddHours(2));

        first.Should().BeEquivalentTo(new { Ran = true, Sources = 3, Succeeded = 2, Failed = 1, NewArticles = 3 });
        second.NewArticles.Should().Be(0);
        var stored = await db.NewsArticles.OrderBy(a => a.Url).ToListAsync();
        stored.Select(a => a.Url).Should().Equal("https://intl.example/residency", "https://vnpress.example/5g", "https://vnpress.example/ai");
        // An article dated in the future is set to the time it was read.
        stored.Single(a => a.Url.EndsWith("5g")).PublishedAt.Should().Be(Now);
        var failing = await db.NewsSources.SingleAsync(s => s.Id == gov.Id);
        failing.ConsecutiveFailures.Should().Be(2);
        failing.LastError.Should().Be("Không kết nối được tới nguồn.");
        failing.LastSuccessAt.Should().BeNull();
        (await db.NewsSources.SingleAsync(s => s.Id == vn.Id)).LastSuccessAt.Should().Be(Now.AddHours(2));
    }

    [Theory]
    [InlineData("https://Example.vn/a?utm_source=x&id=3#c", "https://example.vn/a?id=3")]
    [InlineData("http://example.vn:80/a", "http://example.vn/a")]
    [InlineData("ftp://example.vn/a", null)]
    [InlineData("/relative", null)]
    public void Links_are_normalized_before_comparing(string raw, string? expected)
    {
        DigitalNewsIngestion.NormalizeUrl(raw).Should().Be(expected);
    }

    [Fact]
    public void The_same_article_over_http_and_https_is_one_row()
    {
        DigitalNewsIngestion.UrlKey("http://example.vn/a").Should().Be(DigitalNewsIngestion.UrlKey("https://example.vn/a/"));
    }

    [Fact]
    public async Task The_overview_compares_domestic_and_international_coverage()
    {
        var (db, vn, gov, intl) = await SeededAsync();
        var vnItems = new List<NewsFeedItem>
        {
            Item("Thủ tướng phê duyệt Chiến lược quốc gia về trí tuệ nhân tạo đến năm 2030", "https://vnpress.example/s1", 4),
            Item("Lừa đảo trực tuyến qua mạng xã hội tăng mạnh", "https://vnpress.example/c1", 10),
            Item("Cảnh báo lừa đảo trực tuyến bằng cuộc gọi video", "https://vnpress.example/c2", 30),
            Item("Tin tặc tấn công mạng nhắm vào ngân hàng", "https://vnpress.example/c3", 50),
            Item("Mã độc mới đánh cắp dữ liệu cá nhân", "https://vnpress.example/c4", 70),
        };
        var govItems = new List<NewsFeedItem>
        {
            Item("Chiến lược quốc gia về trí tuệ nhân tạo đến năm 2030 được phê duyệt", "https://vngov.example/s1", 2),
        };
        var intlItems = new List<NewsFeedItem>
        {
            Item("New AI agents automate office work", "https://intl.example/a1", 5),
            Item("Agentic AI assistants arrive in spreadsheets", "https://intl.example/a2", 15),
            Item("Companies test AI agents for customer support", "https://intl.example/a3", 40),
            Item("AI agent startups raise record funding", "https://intl.example/a4", 60),
        };
        var reader = new FakeReader(new() { [vn.FeedUrl] = vnItems, [gov.FeedUrl] = govItems, [intl.FeedUrl] = intlItems });
        await DigitalNewsIngestion.RunAsync(db, reader, Now);

        var useCase = new GetDigitalNewsOverviewUseCase(db, new DigitalNewsCorpusCache(), new DigitalNewsOptions(), new FixedTime(Now));
        var overview = await useCase.ExecuteAsync(new GetDigitalNewsOverviewUseCaseInput { Days = 7 });

        overview.Totals.Should().BeEquivalentTo(new
        {
            Articles = 10, Domestic = 6, International = 4, ActiveSources = 3, DomesticSources = 2, InternationalSources = 1,
        }, o => o.ExcludingMissingMembers());
        overview.Daily.Should().HaveCount(7);
        overview.Daily.Sum(d => d.Domestic + d.International).Should().Be(10);
        overview.Topics.Single(t => t.Code == "AI_AGENTS").Signal.Should().Be("EARLY_SIGNAL");
        overview.Topics.Single(t => t.Code == "CYBER").Signal.Should().Be("LOCAL_FOCUS");
        overview.Domains.Single(d => d.Number == 4).Count.Should().BeGreaterThanOrEqualTo(4);

        // The strategy told by the newspaper and the government portal is one story, led by the government.
        var story = overview.Stories.Should().ContainSingle().Subject;
        story.SourceCount.Should().Be(2);
        story.Kinds.Should().ContainKey(DigitalNews.Kind.Government);
        overview.Articles.Single(a => a.Id == story.LeadArticleId).Source.Code.Should().Be("VNGOV");
        overview.PolicyArticleIds.Should().ContainSingle().Which.Should().Be(story.LeadArticleId);
        overview.Sources.Should().HaveCount(3);
        overview.Sources.Single(s => s.Code == "INTL").Articles.Should().Be(4);
    }

    private static Task<DigitalNewsOverviewDto> OverviewAsync(AppDbContext db, int days) =>
        new GetDigitalNewsOverviewUseCase(db, new DigitalNewsCorpusCache(), new DigitalNewsOptions(), new FixedTime(Now))
            .ExecuteAsync(new GetDigitalNewsOverviewUseCaseInput { Days = days });

    [Fact]
    public async Task Trends_wait_until_the_window_before_was_read()
    {
        var (db, vn, _, intl) = await SeededAsync();
        await DigitalNewsIngestion.RunAsync(db, new FakeReader(new()
        {
            [intl.FeedUrl] = new[]
            {
                Item("New AI agents automate office work", "https://intl.example/a1", 5),
                Item("Agentic AI assistants arrive in spreadsheets", "https://intl.example/a2", 15),
                Item("Companies test AI agents for customer support", "https://intl.example/a3", 40),
            },
        }), Now);

        // Read for the first time today: there is no "7 days before" to compare with, nothing is new or rising.
        var first = await OverviewAsync(db, 7);
        first.CollectingSince.Should().Be(Now);
        first.ComparisonReady.Should().BeFalse();
        first.Topics.Should().OnlyContain(t => t.Trend == "STEADY");

        // Sources read since 16 days ago: the week before was observed, the month before was not.
        await DigitalNewsIngestion.RunAsync(db, new FakeReader(new()
        {
            [vn.FeedUrl] = new[] { Item("Chuyển đổi số ngành y tế", "https://vnpress.example/old", 24 * 16 + 1) },
        }), Now.AddDays(-16));

        var week = await OverviewAsync(db, 7);
        week.CollectingSince.Should().Be(Now.AddDays(-16));
        week.ComparisonReady.Should().BeTrue();
        week.Topics.Single(t => t.Code == "AI_AGENTS").Trend.Should().Be("NEW");
        (await OverviewAsync(db, 30)).ComparisonReady.Should().BeFalse();
    }

    [Fact]
    public async Task Each_domain_leads_with_a_story_the_page_does_not_show_elsewhere()
    {
        var (db, vn, gov, intl) = await SeededAsync();
        await DigitalNewsIngestion.RunAsync(db, new FakeReader(new()
        {
            [vn.FeedUrl] = new[]
            {
                Item("Phê duyệt Chiến lược quốc gia về dữ liệu lớn và trí tuệ nhân tạo đến năm 2030", "https://vnpress.example/s1", 4),
                Item("Doanh nghiệp được mở kho dữ liệu mở của các bộ ngành", "https://vnpress.example/d1", 20),
                Item("Lừa đảo trực tuyến qua mạng xã hội tăng mạnh", "https://vnpress.example/c1", 10),
            },
            [gov.FeedUrl] = new[]
            {
                Item("Chiến lược quốc gia về dữ liệu lớn và trí tuệ nhân tạo đến năm 2030 được phê duyệt", "https://vngov.example/s1", 2),
                Item("Cảnh báo mã độc đánh cắp mật khẩu ngân hàng", "https://vngov.example/c2", 12),
                Item("Mở rộng dịch vụ công trực tuyến toàn trình", "https://vngov.example/g1", 30),
            },
            [intl.FeedUrl] = new[] { Item("New AI agents automate office work", "https://intl.example/a1", 5) },
        }), Now);

        var overview = await OverviewAsync(db, 7);

        var story = overview.Stories.Should().ContainSingle().Subject;
        story.Domains.Should().Contain(new[] { 1, 6 });
        string LeadUrl(int number) =>
            overview.Articles.Single(a => a.Id == overview.Domains.Single(d => d.Number == number).LeadArticleId).Url;
        // The strategy is the front story: data and AI each lead with their own news instead of repeating it.
        LeadUrl(1).Should().Be("https://vnpress.example/d1");
        LeadUrl(6).Should().Be("https://intl.example/a1");
        // The government portal already leads online public services: safety leads with the newspaper's article,
        // although an official source would otherwise come first.
        LeadUrl(2).Should().Be("https://vngov.example/g1");
        LeadUrl(4).Should().Be("https://vnpress.example/c1");
    }

    [Fact]
    public async Task The_feed_shows_one_card_per_story_and_filters_by_domain_and_region()
    {
        var (db, vn, gov, intl) = await SeededAsync();
        var reader = new FakeReader(new()
        {
            [vn.FeedUrl] = new[]
            {
                Item("Thủ tướng phê duyệt Chiến lược quốc gia về trí tuệ nhân tạo đến năm 2030", "https://vnpress.example/s1", 4),
                Item("Lừa đảo trực tuyến qua mạng xã hội tăng mạnh", "https://vnpress.example/c1", 10),
            },
            [gov.FeedUrl] = new[] { Item("Chiến lược quốc gia về trí tuệ nhân tạo đến năm 2030 được phê duyệt", "https://vngov.example/s1", 2) },
            [intl.FeedUrl] = new[] { Item("New AI agents automate office work", "https://intl.example/a1", 5) },
        });
        await DigitalNewsIngestion.RunAsync(db, reader, Now);
        var useCase = new GetDigitalNewsArticlesUseCase(db, new DigitalNewsCorpusCache(), new FixedTime(Now));

        var all = await useCase.ExecuteAsync(new GetDigitalNewsArticlesUseCaseInput());
        var safety = await useCase.ExecuteAsync(new GetDigitalNewsArticlesUseCaseInput { Domain = 4 });
        var world = await useCase.ExecuteAsync(new GetDigitalNewsArticlesUseCaseInput { Region = DigitalNews.Region.International });
        var searched = await useCase.ExecuteAsync(new GetDigitalNewsArticlesUseCaseInput { Search = "lua dao" });

        all.TotalItems.Should().Be(3);
        var strategy = all.Items.Single(a => a.StorySourceCount == 2);
        strategy.Source.Code.Should().Be("VNGOV");
        strategy.AlsoReportedBy.Should().ContainSingle().Which.SourceName.Should().Be("VNPRESS");
        safety.Items.Should().ContainSingle().Which.Title.Should().StartWith("Lừa đảo");
        world.Items.Should().ContainSingle().Which.Source.Region.Should().Be(DigitalNews.Region.International);
        searched.Items.Should().ContainSingle();
    }

    [Fact]
    public async Task Asking_to_read_again_too_soon_reads_nothing()
    {
        var (db, vn, _, _) = await SeededAsync();
        var reader = new FakeReader(new() { [vn.FeedUrl] = Array.Empty<NewsFeedItem>() });
        var options = new DigitalNewsOptions { ManualCooldownMinutes = 10 };

        var first = await new RefreshDigitalNewsUseCase(db, reader, new DigitalNewsCorpusCache(), options, new FixedTime(Now))
            .ExecuteAsync(new RefreshDigitalNewsUseCaseInput());
        var callsAfterFirst = reader.Calls;
        var second = await new RefreshDigitalNewsUseCase(db, reader, new DigitalNewsCorpusCache(), options, new FixedTime(Now.AddMinutes(4)))
            .ExecuteAsync(new RefreshDigitalNewsUseCaseInput());

        first.Refreshed.Should().BeTrue();
        second.Should().BeEquivalentTo(new { Refreshed = false, Reason = "COOLDOWN", NextAllowedAt = Now.AddMinutes(10) },
            o => o.ExcludingMissingMembers());
        reader.Calls.Should().Be(callsAfterFirst);
    }

    [Fact]
    public void Signals_and_trends_follow_their_thresholds()
    {
        NewsAnalysis.Signal(domestic: 1, international: 6, domesticShare: 0.02, internationalShare: 0.20).Should().Be("EARLY_SIGNAL");
        NewsAnalysis.Signal(domestic: 8, international: 1, domesticShare: 0.25, internationalShare: 0.03).Should().Be("LOCAL_FOCUS");
        NewsAnalysis.Signal(domestic: 4, international: 4, domesticShare: 0.10, internationalShare: 0.11).Should().Be("SHARED");
        NewsAnalysis.Signal(domestic: 0, international: 2, domesticShare: 0, internationalShare: 0.30).Should().BeNull();

        NewsAnalysis.Trend(count: 4, previous: 0).Should().Be("NEW");
        NewsAnalysis.Trend(count: 9, previous: 5).Should().Be("RISING");
        NewsAnalysis.Trend(count: 2, previous: 6).Should().Be("FADING");
        NewsAnalysis.Trend(count: 5, previous: 5).Should().Be("STEADY");
    }
}
