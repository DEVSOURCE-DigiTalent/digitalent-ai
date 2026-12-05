using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Infrastructure.Persistence.Seed;

/// <summary>
/// The official sources of the digital-competency news page (schema v3.15), in Vietnam and abroad: government bodies,
/// international organizations, licensed newspapers and public broadcasters, scientific publishers, and the newsrooms
/// of the companies that make the AI models (first-hand announcements). Every feed was checked to answer RSS / Atom.
/// Runs in every environment and only adds the codes that are missing: a source changed or paused in the database
/// stays as it is.
/// </summary>
public static class NewsSourceSeeder
{
    private sealed record Seed(
        string Code, string Name, string Publisher, string Kind, string Region, string HomeUrl, string FeedUrl, string Scope);

    private const string Vn = DigitalNews.Region.Vietnam;
    private const string Intl = DigitalNews.Region.International;
    private const string Mixed = DigitalNews.Scope.Mixed;
    private const string Focused = DigitalNews.Scope.Focused;

    private static readonly Seed[] Sources =
    {
        // ── Trong nước ──
        new("BAOCHINHPHU", "Báo Điện tử Chính phủ", "Văn phòng Chính phủ", DigitalNews.Kind.Government, Vn,
            "https://baochinhphu.vn", "https://baochinhphu.vn/khoa-hoc-cong-nghe.rss", Mixed),
        new("MST", "Bộ Khoa học và Công nghệ", "Bộ Khoa học và Công nghệ", DigitalNews.Kind.Government, Vn,
            "https://mst.gov.vn", "https://mst.gov.vn/rss/home.rss", Mixed),
        new("NHANDAN", "Báo Nhân Dân · Khoa học – Công nghệ", "Cơ quan Trung ương của Đảng Cộng sản Việt Nam", DigitalNews.Kind.Press, Vn,
            "https://nhandan.vn", "https://nhandan.vn/rss/khoahoc-congnghe.rss", Mixed),
        new("VIETNAMPLUS", "VietnamPlus · Khoa học – Công nghệ", "Thông tấn xã Việt Nam", DigitalNews.Kind.Press, Vn,
            "https://www.vietnamplus.vn", "https://www.vietnamplus.vn/rss/khoahoc-congnghe-325.rss", Mixed),
        new("GDTD", "Báo Giáo dục và Thời đại", "Bộ Giáo dục và Đào tạo", DigitalNews.Kind.Press, Vn,
            "https://giaoducthoidai.vn", "https://giaoducthoidai.vn/rss/giao-duc.rss", Mixed),
        new("VNEXPRESS", "VnExpress · Số hóa", "Bộ Khoa học và Công nghệ", DigitalNews.Kind.Press, Vn,
            "https://vnexpress.net/so-hoa", "https://vnexpress.net/rss/so-hoa.rss", Mixed),
        new("TUOITRE", "Tuổi Trẻ · Nhịp sống số", "Thành Đoàn TP. Hồ Chí Minh", DigitalNews.Kind.Press, Vn,
            "https://tuoitre.vn/nhip-song-so.htm", "https://tuoitre.vn/rss/nhip-song-so.rss", Mixed),
        new("THANHNIEN", "Thanh Niên · Công nghệ", "Trung ương Hội Liên hiệp Thanh niên Việt Nam", DigitalNews.Kind.Press, Vn,
            "https://thanhnien.vn/cong-nghe.htm", "https://thanhnien.vn/rss/cong-nghe.rss", Mixed),
        new("DANTRI", "Dân trí · Công nghệ", "Báo điện tử Dân trí", DigitalNews.Kind.Press, Vn,
            "https://dantri.com.vn/cong-nghe.htm", "https://dantri.com.vn/rss/cong-nghe.rss", Mixed),

        // ── Quốc tế ──
        new("ITU", "ITU News", "Liên minh Viễn thông Quốc tế (Liên Hợp Quốc)", DigitalNews.Kind.Organization, Intl,
            "https://www.itu.int", "https://www.itu.int/hub/feed/", Mixed),
        new("EU_DIGITAL", "Shaping Europe's digital future", "Ủy ban châu Âu", DigitalNews.Kind.Organization, Intl,
            "https://digital-strategy.ec.europa.eu", "https://digital-strategy.ec.europa.eu/en/rss.xml", Focused),
        new("UK_DSIT", "UK Department for Science, Innovation and Technology", "Chính phủ Vương quốc Anh", DigitalNews.Kind.Government, Intl,
            "https://www.gov.uk/government/organisations/department-for-science-innovation-and-technology",
            "https://www.gov.uk/government/organisations/department-for-science-innovation-and-technology.atom", Mixed),
        new("UK_AISI", "UK AI Security Institute", "Chính phủ Vương quốc Anh", DigitalNews.Kind.Government, Intl,
            "https://www.gov.uk/government/organisations/ai-security-institute",
            "https://www.gov.uk/government/organisations/ai-security-institute.atom", Focused),
        new("NIST", "NIST News", "Bộ Thương mại Hoa Kỳ", DigitalNews.Kind.Government, Intl,
            "https://www.nist.gov/news-events/news", "https://www.nist.gov/news-events/news/rss.xml", Mixed),
        new("BBC_TECH", "BBC News · Technology", "British Broadcasting Corporation", DigitalNews.Kind.Press, Intl,
            "https://www.bbc.com/news/technology", "https://feeds.bbci.co.uk/news/technology/rss.xml", Mixed),
        new("GUARDIAN_AI", "The Guardian · Artificial intelligence", "Guardian Media Group", DigitalNews.Kind.Press, Intl,
            "https://www.theguardian.com/technology/artificialintelligenceai",
            "https://www.theguardian.com/technology/artificialintelligenceai/rss", Focused),
        new("MIT_TR", "MIT Technology Review · AI", "Massachusetts Institute of Technology", DigitalNews.Kind.Press, Intl,
            "https://www.technologyreview.com/topic/artificial-intelligence",
            "https://www.technologyreview.com/topic/artificial-intelligence/feed", Focused),
        new("IEEE_SPECTRUM", "IEEE Spectrum · Artificial Intelligence", "IEEE", DigitalNews.Kind.Research, Intl,
            "https://spectrum.ieee.org/topic/artificial-intelligence",
            "https://spectrum.ieee.org/feeds/topic/artificial-intelligence.rss", Focused),
        new("SCIENCE", "Science · News", "American Association for the Advancement of Science", DigitalNews.Kind.Research, Intl,
            "https://www.science.org/news", "https://www.science.org/rss/news_current.xml", Mixed),
        new("NATURE_ML", "Nature · Machine learning", "Springer Nature", DigitalNews.Kind.Research, Intl,
            "https://www.nature.com/subjects/machine-learning", "https://www.nature.com/subjects/machine-learning.rss", Focused),
        new("MSR", "Microsoft Research Blog", "Microsoft", DigitalNews.Kind.Industry, Intl,
            "https://www.microsoft.com/en-us/research/blog", "https://www.microsoft.com/en-us/research/feed/", Focused),
        new("GOOGLE_AI", "Google · AI", "Google", DigitalNews.Kind.Industry, Intl,
            "https://blog.google/technology/ai", "https://blog.google/technology/ai/rss/", Focused),
        new("DEEPMIND", "Google DeepMind", "Google", DigitalNews.Kind.Industry, Intl,
            "https://deepmind.google/discover/blog", "https://deepmind.google/blog/rss.xml", Focused),
        new("OPENAI", "OpenAI News", "OpenAI", DigitalNews.Kind.Industry, Intl,
            "https://openai.com/news", "https://openai.com/news/rss.xml", Focused),
    };

    public static int Count => Sources.Length;

    public static async Task SeedAsync(AppDbContext db)
    {
        var existing = await db.NewsSources.Select(s => s.Code).ToListAsync();
        var known = existing.ToHashSet(StringComparer.Ordinal);
        var added = false;
        foreach (var seed in Sources.Where(s => !known.Contains(s.Code)))
        {
            db.NewsSources.Add(new NewsSource
            {
                Code = seed.Code,
                Name = seed.Name,
                Publisher = seed.Publisher,
                Kind = seed.Kind,
                Region = seed.Region,
                Language = seed.Region == Vn ? DigitalNews.Language.Vietnamese : DigitalNews.Language.English,
                HomeUrl = seed.HomeUrl,
                FeedUrl = seed.FeedUrl,
                Scope = seed.Scope,
                Status = Statuses.NewsSource.Active,
            });
            added = true;
        }
        if (added) await db.SaveChangesAsync();
    }
}
