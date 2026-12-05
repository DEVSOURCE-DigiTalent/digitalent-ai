using DigiTalent.Application.UseCases.News;
using DigiTalent.Domain.Constants;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.News;

public class NewsClassifierTests
{
    private const string Mixed = DigitalNews.Scope.Mixed;
    private const string Focused = DigitalNews.Scope.Focused;
    private const string Press = DigitalNews.Kind.Press;
    private const string Government = DigitalNews.Kind.Government;

    [Fact]
    public void A_vietnamese_ai_article_belongs_to_domain_6()
    {
        var result = NewsClassifier.Classify("Doanh nghiệp Việt tăng tốc ứng dụng AI tạo sinh", null, Mixed, Press);

        result.Relevant.Should().BeTrue();
        result.Topics.Should().Contain("AI_GENAI").And.Contain("AI_TOOLS_WORK");
        result.Domains.Should().Equal(6);
    }

    [Fact]
    public void Ai_as_the_vietnamese_word_for_who_is_not_artificial_intelligence()
    {
        var result = NewsClassifier.Classify("Ai là người chiến thắng giải bóng đá năm nay?", "Câu hỏi ai cũng muốn biết.", Mixed, Press);

        result.Relevant.Should().BeFalse();
        result.Topics.Should().BeEmpty();
    }

    [Theory]
    [InlineData("Bitcoin sập giá về 42.000 USD, người chơi sợ hãi")]
    [InlineData("Chân dung 6 nhà khoa học nhận giải thưởng về đại dương")]
    [InlineData("Đào tạo giáo viên mầm non theo chương trình mới")]
    public void General_news_of_a_mixed_source_is_left_out(string title)
    {
        NewsClassifier.Classify(title, null, Mixed, Press).Relevant.Should().BeFalse();
    }

    [Fact]
    public void Weak_words_count_once_the_article_is_about_a_digital_topic()
    {
        var result = NewsClassifier.Classify("Bình dân học vụ số: đào tạo kỹ năng cho sinh viên", null, Mixed, Press);

        result.Relevant.Should().BeTrue();
        result.Topics.Should().Contain("DIGITAL_SKILLS");
        result.Domains.Should().Contain(5);
    }

    [Fact]
    public void Online_fraud_on_social_networks_is_safety_and_online_behaviour()
    {
        var result = NewsClassifier.Classify("Lừa đảo trực tuyến qua mạng xã hội tăng mạnh cuối năm", null, Mixed, Press);

        result.Topics.Should().Contain(new[] { "CYBER", "ONLINE_COLLAB" });
        result.Domains.Should().Equal(2, 4);
    }

    [Fact]
    public void An_article_of_a_focused_source_is_kept_without_a_topic()
    {
        var result = NewsClassifier.Classify("Introducing our new research residency", null, Focused, DigitalNews.Kind.Industry);

        result.Relevant.Should().BeTrue();
        result.Topics.Should().BeEmpty();
    }

    [Fact]
    public void The_general_ai_topic_steps_aside_for_a_precise_one()
    {
        var result = NewsClassifier.Classify("Artificial intelligence: large language models learn to plan", null, Focused, DigitalNews.Kind.Research);

        result.Topics.Should().Contain("AI_GENAI").And.NotContain("AI_CORE");
    }

    [Fact]
    public void Document_numbers_make_a_policy_item()
    {
        var result = NewsClassifier.Classify(
            "Hướng dẫn thực hiện Thông tư 02/2025/TT-BGDĐT về khung năng lực số", null, Mixed, Press);

        result.IsPolicy.Should().BeTrue();
        result.DocumentRefs.Should().Equal("02/2025/TT-BGDĐT");
    }

    [Fact]
    public void A_resolution_is_named_once()
    {
        var refs = NewsClassifier.DocumentRefs("Triển khai Nghị quyết 57-NQ/TW về chuyển đổi số quốc gia");

        refs.Should().Equal("57-NQ/TW");
        NewsClassifier.DocumentRefs("Một năm thực hiện Nghị quyết 57").Should().Equal("Nghị quyết 57");
    }

    [Fact]
    public void Digital_laws_of_other_countries_are_found()
    {
        var (isPolicy, refs) = NewsClassifier.Policy("EU AI Act: obligations for general-purpose AI models apply", DigitalNews.Kind.Organization);

        isPolicy.Should().BeTrue();
        refs.Should().Contain("EU AI Act");
        NewsClassifier.DocumentRefs("Why companies act now on cloud costs").Should().BeEmpty();
    }

    [Theory]
    [InlineData("Việt Nam - Đức thúc đẩy hợp tác công nghệ chiến lược", "DE")]
    [InlineData("Lào Cai chuyển đổi số nông nghiệp", "VN-LC")]
    [InlineData("TP.HCM xây dựng trung tâm dữ liệu siêu lớn", "VN-SG")]
    [InlineData("Japan and Korea sign AI safety pact", "JP,KR")]
    [InlineData("Mỹ siết xuất khẩu chip AI sang Trung Quốc", "CN,US")]
    [InlineData("Pháp luật về trí tuệ nhân tạo cần đi trước", "")]
    [InlineData("Ý tưởng khởi nghiệp AI của sinh viên Việt Nam", "")]
    [InlineData("Đạo đức AI trong thẩm mỹ viện", "")]
    public void Places_are_read_in_both_languages_without_lookalike_words(string title, string expected)
    {
        var places = NewsClassifier.Places(title).OrderBy(p => p, StringComparer.Ordinal);

        string.Join(",", places).Should().Be(expected);
    }

    [Fact]
    public void A_strategy_is_a_policy_only_when_a_government_body_publishes_it()
    {
        const string title = "Chiến lược dữ liệu số đến năm 2030";

        NewsClassifier.Policy(title, Government).IsPolicy.Should().BeTrue();
        NewsClassifier.Policy(title, Press).IsPolicy.Should().BeFalse();
    }

    [Theory]
    [InlineData("Transparency data: GDS Responsible AI Advisory Panel: meeting summaries", "6")]
    [InlineData("Doanh nghiệp được mở kho dữ liệu mở của các bộ ngành", "1")]
    [InlineData("Cảnh báo mã độc đánh cắp dữ liệu cá nhân", "4")]
    public void A_title_names_a_domain_only_with_a_strong_word(string title, string expected)
    {
        string.Join(",", NewsClassifier.StrongDomains(title)).Should().Be(expected);
    }
}
