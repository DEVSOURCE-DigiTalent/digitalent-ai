using System.Xml;
using DigiTalent.Infrastructure.NewsFeeds;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.News;

/// <summary>The feed parser against the forms the real sources use (samples cut from their feeds, December 2026).</summary>
public class NewsFeedParserTests
{
    private static readonly Uri Feed = new("https://example.vn/rss/cong-nghe.rss");
    private static readonly TimeSpan Vietnam = TimeSpan.FromHours(7);

    [Fact]
    public void Rss_with_cdata_entities_and_vietnamese_portal_dates()
    {
        const string xml = """
            <?xml version="1.0" encoding="UTF-8"?>
            <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>KHCN</title>
            <item><title><![CDATA[Bitcoin sập gi&aacute; về 42.000 USD]]></title>
              <description><![CDATA[<a href="https://example.vn/a.htm"><img src="https://cdn.example.vn/a.jpg"></a> Bitcoin bất ngờ lao dốc từ v&ugrave;ng giá cũ.]]></description>
              <link><![CDATA[https://example.vn/bitcoin-sap-gia.htm]]></link>
              <pubDate>12/5/2026 9:17:00 AM</pubDate></item>
            <item><title>AI tạo sinh vào doanh nghiệp</title><link>/ai-tao-sinh.htm#binh-luan</link>
              <enclosure url="https://cdn.example.vn/b.png" length="0" type="image/jpeg" />
              <pubDate>Sat, 05 Dec 2026 10:00:00 +0700</pubDate></item>
            </channel></rss>
            """;

        var items = NewsFeedParser.Parse(xml, Feed, Vietnam, 10);

        items.Should().HaveCount(2);
        items[0].Title.Should().Be("Bitcoin sập giá về 42.000 USD");
        items[0].Summary.Should().Be("Bitcoin bất ngờ lao dốc từ vùng giá cũ.");
        items[0].ImageUrl.Should().Be("https://cdn.example.vn/a.jpg");
        // "12/5/2026 9:17:00 AM" is 5 December, Vietnam time.
        items[0].PublishedAt.Should().Be(new DateTimeOffset(2026, 12, 5, 2, 17, 0, TimeSpan.Zero));
        items[1].Url.Should().Be("https://example.vn/ai-tao-sinh.htm#binh-luan");
        items[1].ImageUrl.Should().Be("https://cdn.example.vn/b.png");
        items[1].PublishedAt.Should().Be(new DateTimeOffset(2026, 12, 5, 3, 0, 0, TimeSpan.Zero));
    }

    [Fact]
    public void Escaped_html_descriptions_lose_their_tags_dates_and_bylines()
    {
        const string xml = """
            <rss version="2.0"><channel>
            <item><title>Call for evidence on the Digital Services Act evaluation</title>
              <link>https://digital-strategy.ec.europa.eu/en/consultations/call-evidence</link>
              <description>&lt;span&gt;Call for evidence on the Digital Services Act evaluation&lt;/span&gt; &lt;span&gt;&lt;span&gt;Anonymous (not verified)&lt;/span&gt;&lt;/span&gt; &lt;span&gt;&lt;time datetime="2026-12-04T09:13:00+01:00"&gt;Fri, 12/04/2026 - 09:13&lt;/time&gt;&lt;/span&gt; &lt;p&gt;The Commission seeks views on how the DSA works.&lt;/p&gt;</description>
              <pubDate>Fri, 04 Dec 2026 08:13:00 GMT</pubDate></item>
            </channel></rss>
            """;

        var item = NewsFeedParser.Parse(xml, Feed, TimeSpan.Zero, 10).Single();

        item.Summary.Should().Be("The Commission seeks views on how the DSA works.");
        item.PublishedAt.Should().Be(new DateTimeOffset(2026, 12, 4, 8, 13, 0, TimeSpan.Zero));
    }

    [Fact]
    public void Atom_entries_use_the_alternate_link_and_published_date()
    {
        const string xml = """
            <feed xmlns="http://www.w3.org/2005/Atom"><title>DSIT</title>
              <entry><title>New AI skills drive</title>
                <link rel="self" href="https://www.gov.uk/api/x" />
                <link rel="alternate" type="text/html" href="https://www.gov.uk/government/news/new-ai-skills-drive" />
                <summary>Free training for 7.5 million workers.</summary>
                <updated>2026-12-04T09:30:01Z</updated><published>2026-12-03T10:00:00+00:00</published></entry>
            </feed>
            """;

        var item = NewsFeedParser.Parse(xml, Feed, TimeSpan.Zero, 10).Single();

        item.Url.Should().Be("https://www.gov.uk/government/news/new-ai-skills-drive");
        item.Summary.Should().Be("Free training for 7.5 million workers.");
        item.PublishedAt.Should().Be(new DateTimeOffset(2026, 12, 3, 10, 0, 0, TimeSpan.Zero));
    }

    [Theory]
    [InlineData("Thu, 03 Dec 2026 18:00:00 +0000", "2026-12-03T18:00:00+00:00")]
    [InlineData("Sat, 5 Dec 2026 03:48:39 +0000", "2026-12-05T03:48:39+00:00")]
    [InlineData("Fri, 04 Dec 2026 16:00:00 GMT", "2026-12-04T16:00:00+00:00")]
    [InlineData("2026-12-04 T12:25:00 Z", "2026-12-04T12:25:00+00:00")]
    [InlineData("2026-12-04T09:13:00+01:00", "2026-12-04T08:13:00+00:00")]
    [InlineData("12/4/2026 11:09:00 AM", "2026-12-04T04:09:00+00:00")]
    public void Dates_in_every_form_the_sources_use(string raw, string expected)
    {
        NewsFeedParser.ParseDate(raw, Vietnam).Should().Be(DateTimeOffset.Parse(expected));
    }

    [Fact]
    public void Items_without_a_title_or_a_web_link_are_skipped()
    {
        const string xml = """
            <rss version="2.0"><channel>
            <item><title></title><link>https://example.vn/a</link></item>
            <item><title>Bài có link lạ</title><link>javascript:alert(1)</link></item>
            <item><title>Bài tốt</title><link>https://example.vn/b</link></item>
            </channel></rss>
            """;

        NewsFeedParser.Parse(xml, Feed, Vietnam, 10).Select(i => i.Title).Should().Equal("Bài tốt");
    }

    [Fact]
    public void External_entities_are_never_resolved()
    {
        const string xml = """
            <?xml version="1.0"?>
            <!DOCTYPE rss [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
            <rss version="2.0"><channel><item><title>&xxe;</title><link>https://example.vn/a</link></item></channel></rss>
            """;

        var read = () => NewsFeedParser.Parse(xml, Feed, Vietnam, 10);

        read.Should().Throw<XmlException>();
    }

    [Fact]
    public void A_web_page_is_not_a_feed()
    {
        var read = () => NewsFeedParser.Parse("<html><body>Không có RSS</body></html>", Feed, Vietnam, 10);

        read.Should().Throw<FormatException>();
    }
}
