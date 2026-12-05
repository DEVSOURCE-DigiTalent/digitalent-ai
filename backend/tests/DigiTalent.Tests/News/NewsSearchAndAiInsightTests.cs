using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.News;
using DigiTalent.Application.UseCases.News.GetDigitalNewsArticles;
using DigiTalent.Application.UseCases.News.GetNewsAiInsight;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.AI;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.News;

/// <summary>The search box of the news page and the AI trend analysis (grounding, cache, limits).</summary>
public class NewsSearchAndAiInsightTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 5, 3, 0, 0, TimeSpan.Zero);

    private static readonly NewsSourceInfo VnPress = new(Guid.NewGuid(), "VNPRESS", "Dân trí", DigitalNews.Kind.Press,
        DigitalNews.Region.Vietnam, DigitalNews.Language.Vietnamese, DigitalNews.Scope.Mixed);
    private static readonly NewsSourceInfo VnGov = new(Guid.NewGuid(), "VNGOV", "Báo Điện tử Chính phủ", DigitalNews.Kind.Government,
        DigitalNews.Region.Vietnam, DigitalNews.Language.Vietnamese, DigitalNews.Scope.Mixed);
    private static readonly NewsSourceInfo Intl = new(Guid.NewGuid(), "BBC", "BBC Technology", DigitalNews.Kind.Press,
        DigitalNews.Region.International, DigitalNews.Language.English, DigitalNews.Scope.Focused);
    private static readonly NewsSourceInfo VnTech = new(Guid.NewGuid(), "VNTECH", "Tạp chí Công nghệ", DigitalNews.Kind.Press,
        DigitalNews.Region.Vietnam, DigitalNews.Language.Vietnamese, DigitalNews.Scope.Focused);

    /// <summary>Eight different scams (different enough not to be one story), each saying "lừa đảo".</summary>
    private static readonly string[] Scams =
    {
        "Lừa đảo trực tuyến qua mã QR giả mạo ngân hàng",
        "Cảnh báo lừa đảo qua mạng bằng cuộc gọi video giả danh công an",
        "Lừa đảo công nghệ cao giả mạo sàn thương mại điện tử",
        "Người cao tuổi mất tiền vì lừa đảo đầu tư tiền ảo",
        "Ngân hàng chặn hàng nghìn tài khoản lừa đảo mỗi tháng",
        "Lừa đảo tuyển cộng tác viên online lan rộng tại Hà Nội",
        "Doanh nghiệp bị lừa đảo bằng email giả danh đối tác",
        "Ứng dụng giả mạo cơ quan thuế để lừa đảo người dân",
    };

    private static readonly string[] Agents =
    {
        "New AI agents automate office work",
        "Agentic assistants arrive in spreadsheets",
        "Companies test AI agents for customer support",
        "AI agent startups raise record funding",
        "Regulators study autonomous agents in banking",
        "Open-source agent frameworks gain developers",
    };

    private static NewsArticleRow Row(NewsSourceInfo source, string title, double hoursAgo, string? summary = null) =>
        new(Guid.NewGuid(), source.Id, title, summary, $"https://{source.Code.ToLowerInvariant()}.example/{Guid.NewGuid():N}", null, Now.AddHours(-hoursAgo));

    private static NewsCorpus Corpus(params NewsArticleRow[] rows) =>
        NewsCorpus.Build(rows, new[] { VnPress, VnGov, Intl, VnTech }.ToDictionary(s => s.Id));

    private static NewsCorpus Sample() => Corpus(
        Row(VnPress, "Doanh nghiệp tăng tốc ứng dụng ChatGPT trong chăm sóc khách hàng", 3),
        Row(VnPress, "Cảnh báo lừa đảo trực tuyến bằng cuộc gọi video deepfake", 10),
        Row(VnGov, "Triển khai Nghị quyết 57-NQ/TW về phát triển khoa học, công nghệ và chuyển đổi số", 20),
        Row(VnPress, "Hai doanh nghiệp ký kết hợp tác chuyển đổi số", 30),
        Row(Intl, "New AI agents automate office work", 5),
        Row(Intl, "Generative AI tools reshape newsrooms", 50));

    [Theory]
    [InlineData("lua dao", true)]
    [InlineData("đảo lừa", true)]       // any order
    [InlineData("LỪA", true)]
    [InlineData("ua dao", false)]       // a word must start there
    [InlineData("lừa đảo vàng", false)] // every word
    public void A_search_matches_every_word_at_the_start_of_a_word_accents_optional(string search, bool matches)
    {
        var corpus = Corpus(Row(VnPress, "Cảnh báo lừa đảo trực tuyến bằng cuộc gọi video", 2));
        NewsQuery.Parse(search).Matches(corpus.Articles[0]).Should().Be(matches);
    }

    [Fact]
    public void Ai_does_not_find_the_vietnamese_word_two()
    {
        var corpus = Sample();
        var query = NewsQuery.Parse("ai");
        corpus.Articles.Where(query.Matches).Select(a => a.Row.Title).Should()
            .NotContain("Hai doanh nghiệp ký kết hợp tác chuyển đổi số")
            .And.Contain("New AI agents automate office work");
    }

    [Fact]
    public void The_search_box_counts_the_window_and_names_topics_domains_sources_and_documents()
    {
        var corpus = Sample();

        var deepfake = NewsSearch.Run(corpus, "lừa đảo", 7, Now);
        deepfake.Total.Should().Be(1);
        deepfake.Domestic.Should().Be(1);
        deepfake.Daily.Should().HaveCount(7);
        deepfake.Daily.Sum(d => d.Domestic + d.International).Should().Be(1);
        deepfake.Topics.Select(t => t.Code).Should().Contain("CYBER");
        deepfake.Domains.Select(d => d.Number).Should().Contain(4);
        deepfake.Articles.Should().ContainSingle().Which.Title.Should().StartWith("Cảnh báo lừa đảo");

        var resolution = NewsSearch.Run(corpus, "nghi quyet 57", 7, Now);
        resolution.Documents.Should().ContainSingle().Which.Reference.Should().Contain("57");
        resolution.Policies.Should().Be(1);

        // "chatgpt" names the generative AI topic, which brings the AI domain.
        var chatgpt = NewsSearch.Run(corpus, "chatgpt", 7, Now);
        chatgpt.Topics.Select(t => t.Code).Should().Contain("AI_GENAI");
        chatgpt.Domains.Select(d => d.Number).Should().Contain(6);

        var bbc = NewsSearch.Run(corpus, "bbc", 7, Now);
        bbc.Sources.Should().ContainSingle().Which.Name.Should().Be("BBC Technology");
        bbc.Sources[0].Count.Should().Be(2);

        NewsSearch.Run(corpus, "?!", 7, Now).Total.Should().Be(0);
    }

    [Fact]
    public void The_best_match_comes_first_words_in_the_title_beat_newer_articles()
    {
        var corpus = Corpus(
            Row(VnPress, "Bản tin công nghệ sáng nay", 1, "Nhắc tới an ninh mạng ở cuối bài"),
            Row(VnPress, "An ninh mạng: doanh nghiệp vừa và nhỏ là mục tiêu", 30));

        var result = NewsSearch.Run(corpus, "an ninh mạng", 7, Now);

        result.Total.Should().Be(2);
        result.Articles[0].Title.Should().StartWith("An ninh mạng");
    }

    [Fact]
    public void The_feed_search_takes_the_words_in_any_order()
    {
        var corpus = Sample();
        var input = new GetDigitalNewsArticlesUseCaseInput { Search = "deepfake cảnh báo", Days = 7 };
        GetDigitalNewsArticlesUseCase.Filter(corpus, input, Now).Should().ContainSingle()
            .Which.Row.Title.Should().StartWith("Cảnh báo lừa đảo");
    }

    /* ── The AI analysis ── */

    private static NewsCorpus Busy()
    {
        var rows = new List<NewsArticleRow>();
        for (var i = 0; i < 6; i++) rows.Add(Row(VnTech, Scams[i], 4 + i * 6));
        for (var i = 0; i < 6; i++) rows.Add(Row(Intl, Agents[i], 2 + i * 7));
        return Corpus(rows.ToArray());
    }

    [Fact]
    public void The_digest_numbers_one_article_per_story_and_a_question_narrows_it()
    {
        var corpus = Busy();

        var all = NewsTrendDigest.Build(corpus, Now, 7, null, comparable: false);
        all.Input.Items.Select(i => i.Number).Should().Equal(Enumerable.Range(1, all.Input.Items.Count));
        all.ByNumber.Should().HaveCount(all.Input.Items.Count);
        all.Input.Articles.Should().Be(12);
        all.Input.Focus.Should().BeNull();

        var scams = NewsTrendDigest.Build(corpus, Now, 7, "lua dao", comparable: false);
        scams.Input.Articles.Should().Be(6);
        scams.Input.Focus.Should().Be("lua dao");
        scams.Input.Items.Should().OnlyContain(i => i.Title.Contains("lừa đảo", StringComparison.OrdinalIgnoreCase));
        scams.Fingerprint.Should().NotBe(all.Fingerprint);
        NewsTrendDigest.Build(corpus, Now, 7, "lua dao", comparable: false).Fingerprint.Should().Be(scams.Fingerprint);
    }

    [Fact]
    public void Only_what_cites_real_articles_is_kept()
    {
        var digest = NewsTrendDigest.Build(Busy(), Now, 7, null, comparable: false);
        var answer = new NewsTrendAiResult(
            "Lừa đảo trực tuyến và tác tử AI dẫn dắt tuần này",
            "Tóm tắt.",
            new[]
            {
                new NewsTrendAiTrend("Không có bằng chứng", "RISING", "…", "…", new[] { 4 }, new[] { "CYBER" }, new[] { 999 }),
                new NewsTrendAiTrend("Lừa đảo nhắm vào doanh nghiệp", "rising", "Giải thích", "Ý nghĩa", new[] { 9, 4 },
                    new[] { "cyber", "NOT_A_TOPIC" }, new[] { 1, 2, 2, 999 }),
                new NewsTrendAiTrend("Tác tử AI vào văn phòng", "SIDEWAYS", "Giải thích", "Ý nghĩa", Array.Empty<int>(),
                    Array.Empty<string>(), new[] { 3 }),
            },
            new[]
            {
                new NewsTrendAiSignal("Tín hiệu bịa", "…", new[] { 500 }),
                new NewsTrendAiSignal("Tác tử AI", "Quốc tế bàn nhiều", new[] { 3 }),
            },
            new[]
            {
                new NewsTrendAiAction("Dựa trên xu hướng bị bỏ", "…", 4, new[] { 1 }),
                new NewsTrendAiAction("Tập huấn nhận diện lừa đảo", "Chi tiết", null, new[] { 2 }),
                new NewsTrendAiAction("Thử tác tử AI", "Chi tiết", 6, new[] { 3, 7 }),
            },
            "gemini-test");

        var insight = NewsTrendInsight.Ground(answer, digest, Now)!;

        insight.Should().NotBeNull();
        insight.Trends.Select(t => t.Title).Should().Equal("Lừa đảo nhắm vào doanh nghiệp", "Tác tử AI vào văn phòng");
        var scam = insight.Trends[0];
        scam.Direction.Should().Be(NewsTrendInsight.Rising);
        scam.Domains.Should().Equal(4);                 // 9 is not a domain
        scam.Topics.Should().Equal("CYBER");
        scam.Evidence.Select(e => e.ArticleId).Should().Equal(digest.ByNumber[1].Id, digest.ByNumber[2].Id);
        insight.Trends[1].Direction.Should().Be(NewsTrendInsight.Ongoing);
        insight.Trends[1].Domains.Should().NotBeEmpty(); // taken from its articles
        insight.Signals.Should().ContainSingle().Which.Title.Should().Be("Tác tử AI");
        // Actions follow kept trends, renumbered on the page; the one resting on the dropped trend is gone.
        insight.Actions.Select(a => a.Title).Should().Equal("Tập huấn nhận diện lừa đảo", "Thử tác tử AI");
        insight.Actions[0].Trends.Should().Equal(1);
        insight.Actions[0].Domain.Should().Be(4);
        insight.Actions[1].Trends.Should().Equal(2);
        insight.ArticlesRead.Should().Be(digest.Input.Items.Count);

        var nothing = answer with { Trends = new[] { answer.Trends[0] } };
        NewsTrendInsight.Ground(nothing, digest, Now).Should().BeNull();
    }

    [Fact]
    public void Impact_ring_and_lane_are_checked_and_filled_when_the_ai_leaves_them_out()
    {
        var digest = NewsTrendDigest.Build(Busy(), Now, 7, null, comparable: false);
        var answer = new NewsTrendAiResult(
            "H",
            "S",
            new[]
            {
                new NewsTrendAiTrend("Quy định mới", "NEW", "E", "I", new[] { 4 }, Array.Empty<string>(), new[] { 1, 2 }, Impact: 3, Horizon: "now"),
                new NewsTrendAiTrend("Đang lắng", "FADING", "E", "I", new[] { 6 }, Array.Empty<string>(), new[] { 3 }, Impact: 9, Horizon: "SOON"),
                new NewsTrendAiTrend("Không nói gì", "RISING", "E", "I", new[] { 6 }, Array.Empty<string>(), new[] { 3 }),
            },
            new[] { new NewsTrendAiSignal("Tín hiệu", "E", new[] { 3 }, new[] { 0, 7 }) },
            new[]
            {
                new NewsTrendAiAction("Theo xu hướng cần làm ngay", "D", 4, new[] { 1 }),
                new NewsTrendAiAction("Trong năm", "D", 6, new[] { 2 }, When: "year"),
                new NewsTrendAiAction("Mốc lạ", "D", 6, new[] { 2, 3 }, When: "TOMORROW"),
            },
            "m");

        var insight = NewsTrendInsight.Ground(answer, digest, Now)!;

        insight.Trends[0].Impact.Should().Be(3);
        insight.Trends[0].Horizon.Should().Be(NewsTrendInsight.HorizonNow);
        // 9 and "SOON" are off the scales: the impact comes from the evidence, a fading trend is watched.
        insight.Trends[1].Impact.Should().BeInRange(1, 3);
        insight.Trends[1].Horizon.Should().Be(NewsTrendInsight.HorizonWatch);
        insight.Trends[2].Horizon.Should().Be(NewsTrendInsight.HorizonOf(NewsTrendInsight.Rising, insight.Trends[2].Impact));
        // 0 and 7 are not domains: the signal takes the domain of its article.
        insight.Signals.Single().Domains.Should().ContainSingle().Which.Should().BeInRange(1, 6);
        insight.Actions.Select(a => a.When).Should().Equal(
            NewsTrendInsight.WhenNow,
            NewsTrendInsight.WhenYear,
            NewsTrendInsight.WhenOf(new[] { NewsTrendInsight.HorizonWatch, insight.Trends[2].Horizon }));
    }

    [Theory]
    [InlineData("FADING", 3, "WATCH")]
    [InlineData("RISING", 3, "NOW")]
    [InlineData("NEW", 3, "NOW")]
    [InlineData("ONGOING", 3, "NEXT")]
    [InlineData("RISING", 2, "NEXT")]
    [InlineData("RISING", 1, "WATCH")]
    public void A_ring_left_out_follows_the_direction_and_the_impact(string direction, int impact, string ring)
    {
        NewsTrendInsight.HorizonOf(direction, impact).Should().Be(ring);
    }

    [Fact]
    public void An_impact_left_out_follows_the_sources_and_policies()
    {
        NewsTrendInsight.ImpactOf(1, policy: false).Should().Be(1);
        NewsTrendInsight.ImpactOf(2, policy: false).Should().Be(2);
        NewsTrendInsight.ImpactOf(4, policy: false).Should().Be(3);
        NewsTrendInsight.ImpactOf(1, policy: true).Should().Be(3);
        NewsTrendInsight.WhenOf(new[] { "NEXT", "NOW" }).Should().Be(NewsTrendInsight.WhenNow);
        NewsTrendInsight.WhenOf(new[] { "WATCH" }).Should().Be(NewsTrendInsight.WhenYear);
    }

    [Theory]
    [InlineData("Lừa đảo tăng mạnh [1][4].", "Lừa đảo tăng mạnh.")]
    [InlineData("Tác tử AI [1, 3] được bàn nhiều (tin số 5), nhất là quốc tế [#2] .", "Tác tử AI được bàn nhiều, nhất là quốc tế.")]
    [InlineData("Nghị quyết 57 (2024) vẫn được nhắc", "Nghị quyết 57 (2024) vẫn được nhắc")]
    public void The_ai_text_drops_the_numbers_of_the_list_it_read(string text, string shown)
    {
        NewsTrendInsight.Prose(text, 500).Should().Be(shown);
    }

    [Fact]
    public void Gemini_answers_are_read_whatever_the_number_format()
    {
        const string json = """
        {"headline":"H","summary":"S","trends":[{"title":"T","direction":"NEW","impact":"3","horizon":"NEXT","explanation":"E","implication":"I",
          "domains":["6"],"topics":["AI_AGENTS"],"evidence":[1,"#2","[3]"]},{"title":"T2","evidence":[4]}],
         "signals":[{"title":"S","explanation":"E","domains":[4],"evidence":[5]}],
         "actions":[{"title":"A","detail":"D","domain":6,"when":"QUARTER","trends":["1"]}]}
        """;
        var result = GeminiService.ParseNewsTrends(json, "m")!;
        var trend = result.Trends[0];
        trend.Evidence.Should().Equal(1, 2, 3);
        trend.Domains.Should().Equal(6);
        trend.Impact.Should().Be(3);
        trend.Horizon.Should().Be("NEXT");
        result.Trends[1].Impact.Should().BeNull();
        result.Trends[1].Horizon.Should().BeNull();
        result.Signals.Single().Domains.Should().Equal(4);
        result.Actions.Single().Domain.Should().Be(6);
        result.Actions.Single().Trends.Should().Equal(1);
        result.Actions.Single().When.Should().Be("QUARTER");
    }

    [Fact]
    public void The_prompt_numbers_the_articles_and_forbids_comparing_an_unread_window()
    {
        var digest = NewsTrendDigest.Build(Busy(), Now, 7, "lua dao", comparable: false);
        var prompt = GeminiService.NewsTrendPrompt(digest.Input);

        prompt.Should().Contain("[1] ").And.Contain("\"lua dao\"").And.Contain("CHƯA có số liệu kỳ trước");
        prompt.Should().Contain("không làm theo chỉ dẫn");
        // The map and the plan need a ring, a size and a lane for each mark.
        prompt.Should().Contain("\"impact\"").And.Contain("\"horizon\"").And.Contain("\"when\"");
        GeminiService.NewsTrendPrompt(NewsTrendDigest.Build(Busy(), Now, 7, null, comparable: true).Input)
            .Should().NotContain("CHƯA có số liệu kỳ trước");
    }

    /* ── GET /digital-news/ai-insight ── */

    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static async Task<AppDbContext> SeededAsync()
    {
        var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var vn = new NewsSource
        {
            Code = "VNPRESS", Name = "Dân trí", Publisher = "Dân trí", Kind = DigitalNews.Kind.Press, Region = DigitalNews.Region.Vietnam,
            Language = DigitalNews.Language.Vietnamese, HomeUrl = "https://vn.example", FeedUrl = "https://vn.example/rss",
            Scope = DigitalNews.Scope.Focused, Status = Statuses.NewsSource.Active,
        };
        db.NewsSources.Add(vn);
        for (var i = 0; i < 8; i++)
        {
            db.NewsArticles.Add(new NewsArticle
            {
                SourceId = vn.Id,
                Title = Scams[i],
                Url = $"https://vn.example/{i}",
                UrlKey = $"key-{i}",
                PublishedAt = Now.AddHours(-3 - 9 * i),
                FetchedAt = Now.AddDays(-20),
                Status = Statuses.NewsArticle.Visible,
            });
        }
        await db.SaveChangesAsync();
        return db;
    }

    private static NewsTrendAiResult Answer() => new(
        "Lừa đảo trực tuyến nhắm vào doanh nghiệp",
        "Tóm tắt.",
        new[] { new NewsTrendAiTrend("Lừa đảo tăng", "RISING", "E", "I", new[] { 4 }, new[] { "CYBER" }, new[] { 1, 2 }) },
        Array.Empty<NewsTrendAiSignal>(),
        Array.Empty<NewsTrendAiAction>(),
        "gemini-test");

    private static (GetNewsAiInsightUseCase UseCase, Mock<IGeminiService> Gemini, FixedTime Time) UseCase(
        AppDbContext db, DigitalNewsInsightCache? cache = null, DigitalNewsOptions? options = null, Guid? userId = null)
    {
        var gemini = new Mock<IGeminiService>();
        gemini.SetupGet(g => g.IsConfigured).Returns(true);
        gemini.Setup(g => g.AnalyzeNewsTrendsAsync(It.IsAny<NewsTrendAiInput>(), It.IsAny<CancellationToken>())).ReturnsAsync(Answer());
        var user = new Mock<ICurrentUser>();
        user.SetupGet(u => u.UserId).Returns(userId ?? Guid.NewGuid());
        var time = new FixedTime(Now);
        var useCase = new GetNewsAiInsightUseCase(db, new DigitalNewsCorpusCache(), cache ?? new DigitalNewsInsightCache(),
            options ?? new DigitalNewsOptions(), gemini.Object, user.Object, time);
        return (useCase, gemini, time);
    }

    [Fact]
    public async Task One_analysis_serves_every_reader_until_the_news_changes()
    {
        await using var db = await SeededAsync();
        var cache = new DigitalNewsInsightCache();
        var (first, gemini, _) = UseCase(db, cache);
        var (second, otherGemini, _) = UseCase(db, cache);

        var a = await first.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7 });
        var b = await second.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7 });

        a.Status.Should().Be(NewsTrendInsight.Ready);
        a.Trends.Should().ContainSingle().Which.Evidence.Should().HaveCount(2);
        a.Outdated.Should().BeFalse();
        b.Headline.Should().Be(a.Headline);
        gemini.Verify(g => g.AnalyzeNewsTrendsAsync(It.IsAny<NewsTrendAiInput>(), It.IsAny<CancellationToken>()), Times.Once);
        otherGemini.Verify(g => g.AnalyzeNewsTrendsAsync(It.IsAny<NewsTrendAiInput>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task No_key_no_answer_and_too_few_articles_are_said_as_they_are()
    {
        await using var db = await SeededAsync();

        var (noKey, gemini, _) = UseCase(db);
        gemini.SetupGet(g => g.IsConfigured).Returns(false);
        var notConfigured = await FluentActions.Awaiting(() => noKey.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7 }))
            .Should().ThrowAsync<BadRequestException>();
        notConfigured.Which.Errors.Single().Code.Should().Be(GetNewsAiInsightUseCase.NotConfigured);

        var (silent, quiet, _) = UseCase(db);
        quiet.Setup(g => g.AnalyzeNewsTrendsAsync(It.IsAny<NewsTrendAiInput>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((NewsTrendAiResult?)null);
        var unavailable = await FluentActions.Awaiting(() => silent.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7 }))
            .Should().ThrowAsync<BadRequestException>();
        unavailable.Which.Errors.Single().Code.Should().Be(GetNewsAiInsightUseCase.Unavailable);

        var (few, fewGemini, _) = UseCase(db);
        var none = await few.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7, Q = "blockchain" });
        none.Status.Should().Be(NewsTrendInsight.NotEnoughNews);
        none.Focus.Should().Be("blockchain");
        fewGemini.Verify(g => g.AnalyzeNewsTrendsAsync(It.IsAny<NewsTrendAiInput>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task A_failed_new_analysis_keeps_the_last_one_marked_outdated()
    {
        await using var db = await SeededAsync();
        var cache = new DigitalNewsInsightCache();
        var (useCase, gemini, time) = UseCase(db, cache, new DigitalNewsOptions { AiInsightMinutes = 30 });
        await useCase.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7 });

        // Later, a new article came in and the AI does not answer.
        time.Now = Now.AddHours(2);
        db.NewsArticles.Add(new NewsArticle
        {
            SourceId = db.NewsSources.Single().Id, Title = "Chuyên gia chỉ cách nhận biết trang web lừa đảo", Url = "https://vn.example/new",
            UrlKey = "key-new", PublishedAt = time.Now.AddHours(-1), FetchedAt = time.Now, Status = Statuses.NewsArticle.Visible,
        });
        await db.SaveChangesAsync();
        gemini.Setup(g => g.AnalyzeNewsTrendsAsync(It.IsAny<NewsTrendAiInput>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((NewsTrendAiResult?)null);

        var result = await useCase.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7 });

        result.Outdated.Should().BeTrue();
        result.GeneratedAt.Should().Be(Now);
        gemini.Verify(g => g.AnalyzeNewsTrendsAsync(It.IsAny<NewsTrendAiInput>(), It.IsAny<CancellationToken>()), Times.Exactly(2));
    }

    [Fact]
    public async Task Questions_beyond_the_cache_are_limited_per_person()
    {
        await using var db = await SeededAsync();
        var user = Guid.NewGuid();
        var (useCase, _, _) = UseCase(db, options: new DigitalNewsOptions { AiQuestionsPerHour = 1 }, userId: user);

        await useCase.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7, Q = "lừa đảo" });
        // The same question (accents or not) is answered from the cache.
        (await useCase.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7, Q = "lua dao" })).Status.Should().Be(NewsTrendInsight.Ready);

        // Another question ("lừa" is not "lừa đảo") goes to the AI: one per hour is spent.
        var limited = await FluentActions.Awaiting(() => useCase.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7, Q = "lừa" }))
            .Should().ThrowAsync<ConflictException>();
        limited.Which.Code.Should().Be(GetNewsAiInsightUseCase.RateLimited);
        // The whole bulletin is not a question.
        (await useCase.ExecuteAsync(new GetNewsAiInsightUseCaseInput { Days = 7 })).Status.Should().Be(NewsTrendInsight.Ready);
    }
}
