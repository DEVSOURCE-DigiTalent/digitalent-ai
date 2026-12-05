using DigiTalent.Application.UseCases.News;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.News;

public class NewsStoryClustererTests
{
    private static readonly DateTimeOffset Start = new(2026, 12, 1, 8, 0, 0, TimeSpan.Zero);

    private static StoryCandidate Article(string title, int hours, Guid? source = null) =>
        new(Guid.NewGuid(), title, source ?? Guid.NewGuid(), Start.AddHours(hours));

    /// <summary>Filler titles so rare words are rare, as in a real week of news.</summary>
    private static IEnumerable<StoryCandidate> Background() => new[]
    {
        "Trí tuệ nhân tạo giúp bác sĩ đọc phim X-quang", "Doanh nghiệp nhỏ chuyển đổi số với chi phí thấp",
        "Cảnh báo lừa đảo trực tuyến dịp cuối năm", "Học sinh làm quen kỹ năng số từ tiểu học",
        "Trí tuệ nhân tạo trong ngân hàng: cơ hội và rủi ro", "Mạng 5G phủ sóng thêm 10 tỉnh",
        "Bảo vệ dữ liệu cá nhân khi mua sắm trực tuyến", "Chính phủ số: thêm 50 dịch vụ công trực tuyến",
        "New AI model tops coding benchmark", "Regulators study AI risks in finance",
        "Quantum chip startup raises new funding", "How schools teach digital literacy",
    }.Select((title, i) => Article(title, i * 5));

    [Fact]
    public void The_same_event_told_by_three_newspapers_is_one_story()
    {
        var a = Article("Việt Nam ban hành Chiến lược quốc gia về trí tuệ nhân tạo đến năm 2030", 0);
        var b = Article("Chiến lược quốc gia về trí tuệ nhân tạo đến năm 2030 có gì mới?", 3);
        var c = Article("Thủ tướng phê duyệt Chiến lược quốc gia về trí tuệ nhân tạo", 20);
        var all = Background().Concat(new[] { a, b, c }).ToList();

        var stories = NewsStoryClusterer.Cluster(all);

        stories[b.Id].Should().Be(stories[a.Id]);
        stories[c.Id].Should().Be(stories[a.Id]);
    }

    [Fact]
    public void A_named_launch_joins_across_languages_but_general_ai_news_does_not()
    {
        var english = Article("OpenAI launches GPT-6 with longer memory", 0);
        var vietnamese = Article("OpenAI ra mắt GPT-6, nhớ lâu hơn", 6);
        var other = Article("Trí tuệ nhân tạo giúp nông dân dự báo thời tiết", 7);
        var all = Background().Concat(new[] { english, vietnamese, other }).ToList();

        var stories = NewsStoryClusterer.Cluster(all);

        stories[vietnamese.Id].Should().Be(stories[english.Id]);
        stories[other.Id].Should().Be(other.Id);
    }

    [Fact]
    public void The_same_template_with_another_partner_country_is_another_story()
    {
        var germany = Article("Việt Nam - Đức thúc đẩy hợp tác nghiên cứu, phát triển công nghệ chiến lược", 0);
        var russia = Article("Việt Nam và Nga thúc đẩy cùng nghiên cứu công nghệ chiến lược", 2);
        var japan = Article("Việt Nam – Nhật Bản đồng tài trợ 11 dự án nghiên cứu công nghệ bán dẫn", 3);
        var japanAgain = Article("Việt Nam - Nhật Bản rót gần 500 tỉ đồng cho 11 dự án bán dẫn", 5);
        var all = Background().Concat(new[] { germany, russia, japan, japanAgain }).ToList();

        var stories = NewsStoryClusterer.Cluster(all);

        stories[russia.Id].Should().Be(russia.Id);
        stories[japanAgain.Id].Should().Be(stories[japan.Id]);
        NewsStoryClusterer.Explain(all, 0).Single(p => p.A == russia.Id && p.B == germany.Id).DifferentPlaces.Should().BeTrue();
    }

    [Fact]
    public void Posts_of_one_source_join_only_when_they_are_nearly_the_same()
    {
        var itu = Guid.NewGuid();
        var first = Article("PP-26 perspective: Connected world, sustainable space", 0, itu);
        var second = Article("PP-26 perspective: When warnings are not enough", 4, itu);
        var guardian = Guid.NewGuid();
        var podcast = Article("Has AI cracked encryption? - The Latest", 1, guardian);
        var podcastAgain = Article("'No longer a drill': has AI cracked encryption? – The Latest", 2, guardian);
        var all = Background().Concat(new[] { first, second, podcast, podcastAgain }).ToList();

        var stories = NewsStoryClusterer.Cluster(all);

        stories[second.Id].Should().Be(second.Id);
        stories[podcastAgain.Id].Should().Be(stories[podcast.Id]);
    }

    [Fact]
    public void Articles_more_than_three_days_apart_are_two_stories()
    {
        var first = Article("Hội nghị An ninh mạng quốc gia Vietnam Security Summit khai mạc", 0);
        var later = Article("Hội nghị An ninh mạng quốc gia Vietnam Security Summit khai mạc", 80);

        var stories = NewsStoryClusterer.Cluster(Background().Concat(new[] { first, later }).ToList());

        stories[later.Id].Should().Be(later.Id);
    }

    [Fact]
    public void Every_article_gets_a_story_and_the_result_does_not_depend_on_input_order()
    {
        var all = Background().ToList();

        var forward = NewsStoryClusterer.Cluster(all);
        var backward = NewsStoryClusterer.Cluster(all.AsEnumerable().Reverse().ToList());

        forward.Keys.Should().BeEquivalentTo(all.Select(a => a.Id));
        forward.Should().BeEquivalentTo(backward);
    }
}
