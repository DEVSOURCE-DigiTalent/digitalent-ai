namespace DigiTalent.Application.UseCases.News;

/// <summary>A topic of the news page, tied to one domain of the digital competency framework (Circular 02/2025).</summary>
public sealed record NewsTopic(string Code, string Label, int Domain, IReadOnlyList<string> Keywords);

/// <summary>A country, group or province (<paramref name="Code"/>) and the ways a title writes it; no code = not a place.</summary>
public sealed record NewsPlace(string? Code, IReadOnlyList<string> Names);

/// <summary>
/// The words that tell what a news article is about, in Vietnamese and English (the sources are in both). One place
/// for the rules: a better word list applies to every stored article the next time the page is read.
/// <para>
/// Keyword syntax: <c>word</c> or <c>two words</c> = whole words, any case; <c>stem*</c> = a word starting with stem;
/// <c>=AI</c> = whole word with this exact case (in Vietnamese "ai" also means "who"); <c>~word</c> = weak: counts for the
/// topic only when the article is already about a digital topic through another word (alone it does not make an
/// article of a general newspaper relevant).
/// </para>
/// </summary>
public static class NewsLexicon
{
    /// <summary>The six domains of Circular 02/2025/TT-BGDĐT (numbers 1–6, same order as everywhere in the product).</summary>
    public static readonly IReadOnlyList<string> DomainNames = new[]
    {
        "Khai thác dữ liệu và thông tin",
        "Giao tiếp và hợp tác trong môi trường số",
        "Sáng tạo nội dung số",
        "An toàn",
        "Giải quyết vấn đề",
        "Ứng dụng trí tuệ nhân tạo",
    };

    public static readonly IReadOnlyList<NewsTopic> Topics = new NewsTopic[]
    {
        // ── 6. Ứng dụng trí tuệ nhân tạo ──
        new("AI_GENAI", "AI tạo sinh & mô hình ngôn ngữ", 6, new[]
        {
            "ai tạo sinh", "trí tuệ nhân tạo tạo sinh", "mô hình ngôn ngữ", "mô hình ngôn ngữ lớn", "=GenAI", "=LLM", "=LLMs",
            "chatgpt", "gemini", "claude", "copilot", "deepseek", "grok", "llama", "chatbot*", "gpt*", "sora",
            "generative ai", "genai", "large language model*", "language model*", "foundation model*", "multimodal",
            "openai", "anthropic", "mistral", "midjourney",
        }),
        new("AI_AGENTS", "Tác tử AI & tự động hóa", 6, new[]
        {
            "tác tử ai", "tác nhân ai", "agent ai", "ai agent*", "agentic", "trợ lý ai", "trợ lý ảo", "~tự động hóa",
            "~automation", "~autonomous", "~agents", "ai assistant*", "virtual assistant*",
        }),
        new("AI_RESPONSIBLE", "AI có trách nhiệm & an toàn AI", 6, new[]
        {
            "đạo đức ai", "ai có trách nhiệm", "an toàn ai", "rủi ro ai", "rủi ro của ai", "deepfake*", "~thiên kiến",
            "~minh bạch", "~trách nhiệm giải trình", "kiểm soát ai", "quản trị ai", "ai đáng tin cậy",
            "responsible ai", "ai ethics", "ai safety", "ai risk*", "ai governance", "trustworthy ai", "~alignment",
            "~bias", "~transparency", "~accountability",
        }),
        new("AI_TOOLS_WORK", "AI trong công việc & doanh nghiệp", 6, new[]
        {
            "ứng dụng ai", "ứng dụng trí tuệ nhân tạo", "công cụ ai", "dùng ai", "sử dụng ai", "ai cho doanh nghiệp",
            "ai trong doanh nghiệp", "doanh nghiệp ứng dụng ai", "ai adoption", "ai tool*", "enterprise ai",
            "ai at work", "ai in the workplace", "~productivity", "~năng suất",
        }),
        new("AI_CORE", "Trí tuệ nhân tạo & học máy", 6, new[]
        {
            "trí tuệ nhân tạo", "=AI", "học máy", "học sâu", "mạng nơ ron", "thị giác máy tính", "xử lý ngôn ngữ tự nhiên",
            "artificial intelligence", "machine learning", "deep learning", "neural network*", "reinforcement learning",
            "computer vision", "natural language processing", "alphafold", "deepmind", "~benchmark*",
        }),

        // ── 1. Khai thác dữ liệu và thông tin ──
        new("DATA_INFO", "Dữ liệu & khai thác thông tin", 1, new[]
        {
            "dữ liệu lớn", "dữ liệu mở", "cơ sở dữ liệu", "phân tích dữ liệu", "khai thác dữ liệu", "dữ liệu số",
            "kho dữ liệu", "~dữ liệu", "big data", "open data", "dataset*", "data analytics", "data science",
            "database*", "~data", "~analytics", "tìm kiếm thông tin", "công cụ tìm kiếm", "search engine*",
        }),
        new("MISINFO", "Tin giả & kiểm chứng thông tin", 1, new[]
        {
            "tin giả", "thông tin sai lệch", "thông tin sai sự thật", "tin xấu độc", "thông tin xấu độc", "kiểm chứng thông tin",
            "misinformation", "disinformation", "fake news", "fact check*",
        }),

        // ── 2. Giao tiếp và hợp tác trong môi trường số ──
        new("DIGITAL_GOV", "Chính phủ số & dịch vụ công trực tuyến", 2, new[]
        {
            "chính phủ số", "chính quyền số", "chính phủ điện tử", "dịch vụ công trực tuyến", "~dịch vụ công", "định danh điện tử",
            "vneid", "căn cước điện tử", "đề án 06", "chữ ký số", "công dân số", "xã hội số",
            "digital government", "e government", "digital public infrastructure", "digital identity", "digital id",
            "~public services",
        }),
        new("ONLINE_COLLAB", "Nền tảng số & ứng xử trên mạng", 2, new[]
        {
            "mạng xã hội", "nền tảng số", "ứng xử trên mạng", "văn hóa mạng", "làm việc từ xa", "họp trực tuyến",
            "hợp tác trực tuyến", "danh tính số", "tài khoản số", "~facebook", "~tiktok", "~zalo", "~youtube", "~trực tuyến",
            "social media", "social network*", "online platform*", "digital services act", "remote work",
            "online collaboration", "~platforms",
        }),

        // ── 3. Sáng tạo nội dung số ──
        new("CONTENT_IP", "Nội dung số & bản quyền", 3, new[]
        {
            "nội dung số", "sáng tạo nội dung", "nhà sáng tạo nội dung", "bản quyền số", "~bản quyền", "sở hữu trí tuệ",
            "công nghiệp nội dung số", "nội dung do ai tạo", "copyright", "intellectual property", "content creator*",
            "digital content", "creator economy", "~licensing",
        }),
        new("SOFTWARE", "Lập trình & phần mềm", 3, new[]
        {
            "lập trình", "lập trình viên", "phần mềm", "mã nguồn", "mã nguồn mở", "phát triển ứng dụng", "kỹ sư phần mềm",
            "programming", "software", "developer*", "open source", "coding", "~code", "github",
        }),

        // ── 4. An toàn ──
        new("CYBER", "An ninh mạng & lừa đảo trực tuyến", 4, new[]
        {
            "an ninh mạng", "an toàn thông tin", "an toàn không gian mạng", "tấn công mạng", "mã độc", "tin tặc", "hacker*",
            "lừa đảo trực tuyến", "lừa đảo qua mạng", "lừa đảo công nghệ cao", "lỗ hổng bảo mật", "~lỗ hổng", "~bảo mật",
            "ransomware", "phishing", "cybersecurity", "cyber*", "malware", "data breach*", "zero day", "vulnerabilit*",
            "scam*",
        }),
        new("PRIVACY", "Dữ liệu cá nhân & quyền riêng tư", 4, new[]
        {
            "dữ liệu cá nhân", "bảo vệ dữ liệu", "quyền riêng tư", "lộ dữ liệu", "rò rỉ dữ liệu", "lộ lọt dữ liệu",
            "privacy", "personal data", "data protection", "gdpr",
        }),
        new("WELLBEING_GREEN", "Sức khỏe số & công nghệ xanh", 4, new[]
        {
            "sức khỏe số", "nghiện mạng", "nghiện điện thoại", "trẻ em trên mạng", "an toàn cho trẻ", "rác thải điện tử",
            "chuyển đổi xanh", "~tiết kiệm năng lượng", "~phát thải", "screen time", "online safety", "child safety",
            "digital wellbeing", "e waste", "~energy consumption", "~emissions", "~sustainab*", "~carbon",
        }),

        // ── 5. Giải quyết vấn đề ──
        new("DIGITAL_TRANSFORM", "Chuyển đổi số & kinh tế số", 5, new[]
        {
            "chuyển đổi số", "số hóa", "kinh tế số", "doanh nghiệp số", "công nghệ số", "nền kinh tế số", "thương mại điện tử",
            "giải pháp số", "đổi mới sáng tạo", "ứng dụng công nghệ", "digital transformation", "digitali*",
            "digital economy", "e commerce", "~innovation", "~startups", "~khởi nghiệp",
        }),
        new("FRONTIER_INFRA", "Hạ tầng số & công nghệ chiến lược", 5, new[]
        {
            "bán dẫn", "vi mạch", "chip*", "=5G", "=6G", "điện toán đám mây", "~đám mây", "trung tâm dữ liệu", "lượng tử",
            "robot*", "=IoT", "internet vạn vật", "chuỗi khối", "blockchain", "vệ tinh", "siêu máy tính", "công nghệ chiến lược",
            "hạ tầng số", "internet", "semiconductor*", "quantum", "~cloud", "cloud computing", "data cent*", "gpu*",
            "supercomput*", "internet of things", "satellite*", "nvidia",
        }),
        new("DIGITAL_SKILLS", "Kỹ năng số & nhân lực số", 5, new[]
        {
            "kỹ năng số", "năng lực số", "nhân lực số", "nhân lực công nghệ", "bình dân học vụ số", "phổ cập kỹ năng số",
            "đào tạo kỹ năng số", "khung năng lực số", "~đào tạo", "~kỹ năng", "~giáo dục", "~học sinh", "~sinh viên",
            "~giáo viên", "digital skill*", "digital literacy", "ai literacy", "upskill*", "reskill*", "skills gap",
            "~skills", "~workforce", "~education", "~students", "~teachers",
        }),
    };

    /// <summary>Phrases removed from a title before looking for policy words: they contain one but name no document.</summary>
    public static readonly IReadOnlyList<string> NotPolicyPhrases = new[]
    {
        "công nghệ chiến lược", "đối tác chiến lược", "hợp tác chiến lược", "vị trí chiến lược",
        "strategic technologies", "strategic technology", "strategic partner", "strategic partnership",
    };

    /// <summary>Words of a title that make it a law, policy or standard (any source).</summary>
    public static readonly IReadOnlyList<string> StrongPolicyWords = new[]
    {
        "nghị quyết", "nghị định", "thông tư", "dự thảo luật", "dự luật", "luật số", "thông qua luật", "chỉ thị",
        "khung pháp lý", "hành lang pháp lý", "quyết định số",
        "regulation*", "directive", "executive order", "legislation", "ai law", "new law",
    };

    /// <summary>Further words that make a title from a government or international body a policy item.</summary>
    public static readonly IReadOnlyList<string> GovernmentPolicyWords = new[]
    {
        "luật", "chiến lược", "đề án", "chương trình quốc gia", "kế hoạch", "quy định", "ban hành", "chính sách",
        "hướng dẫn", "tiêu chuẩn", "quy chuẩn", "lấy ý kiến",
        "policy", "policies", "strategy", "guidance", "guideline*", "framework", "standard*", "consultation",
        "call for evidence", "action plan", "rules", "code of practice", "regulat*",
    };

    /// <summary>
    /// Countries, groups and Vietnamese provinces a title may name, in both languages, so "Việt Nam – Đức hợp tác công
    /// nghệ" and "Việt Nam và Nga hợp tác công nghệ" are two stories, not one. Việt Nam itself is left out: nearly every
    /// Vietnamese title names it. An entry without a code is a phrase that only looks like a place ("Pháp luật" is law,
    /// not France); longer names are read first, so "Lào Cai" is a province, not Laos.
    /// </summary>
    public static readonly IReadOnlyList<NewsPlace> Places = new NewsPlace[]
    {
        new(null, new[] { "=Pháp luật", "=Pháp lý", "=Pháp chế", "=Pháp nhân", "=Ý tưởng", "=Ý kiến", "=Ý nghĩa", "=Ý thức",
            "=Ý chí", "=Áo dài", "chủ tịch hồ chí minh", "tư tưởng hồ chí minh", "bác hồ chí minh" }),
        new("US", new[] { "=Mỹ", "hoa kỳ", "=US", "=USA", "united states", "american*", "america", "washington", "silicon valley" }),
        new("CN", new[] { "trung quốc", "china", "chinese", "bắc kinh", "beijing", "thượng hải", "shanghai", "thâm quyến", "shenzhen" }),
        new("JP", new[] { "nhật bản", "japan*", "tokyo" }),
        new("KR", new[] { "hàn quốc", "korea*", "seoul" }),
        new("TW", new[] { "đài loan", "taiwan*" }),
        new("IN", new[] { "ấn độ", "india*" }),
        new("SG", new[] { "singapore*" }),
        new("TH", new[] { "thái lan", "thailand", "thai" }),
        new("LA", new[] { "lào", "laos", "lao pdr" }),
        new("KH", new[] { "campuchia", "cambodia*" }),
        new("ID", new[] { "indonesia*" }),
        new("MY", new[] { "malaysia*" }),
        new("PH", new[] { "philippines", "philippine" }),
        new("AU", new[] { "=Úc", "australia*" }),
        new("NZ", new[] { "new zealand" }),
        new("GB", new[] { "=Anh", "vương quốc anh", "=UK", "britain", "british", "london" }),
        new("DE", new[] { "=Đức", "germany", "german" }),
        new("FR", new[] { "=Pháp", "france", "french", "paris" }),
        new("RU", new[] { "=Nga", "russia*", "moscow" }),
        new("IT", new[] { "=Ý", "italia", "italy", "italian" }),
        new("AT", new[] { "=Áo", "austria*" }),
        new("NL", new[] { "hà lan", "netherlands", "dutch" }),
        new("CA", new[] { "canada*" }),
        new("IL", new[] { "israel*" }),
        new("AE", new[] { "uae", "dubai", "abu dhabi" }),
        new("SA", new[] { "ả rập xê út", "saudi" }),
        new("BR", new[] { "brazil*" }),
        new("VU", new[] { "vanuatu" }),
        new("EU", new[] { "=EU", "liên minh châu âu", "european union", "european commission", "ủy ban châu âu", "brussels" }),
        // Provinces (34 since 2025, plus former names still used in titles).
        new("VN-HN", new[] { "hà nội", "hanoi" }),
        new("VN-SG", new[] { "tp hcm", "tphcm", "=HCM", "thành phố hồ chí minh", "tp hồ chí minh", "ho chi minh city", "sài gòn", "bình dương", "bà rịa", "vũng tàu" }),
        new("VN-HP", new[] { "hải phòng", "hải dương" }),
        new("VN-DN", new[] { "đà nẵng", "quảng nam" }),
        new("VN-CT", new[] { "cần thơ", "sóc trăng", "hậu giang" }),
        new("VN-HUE", new[] { "huế" }),
        new("VN-QNI", new[] { "quảng ninh" }),
        new("VN-HT", new[] { "hà tĩnh" }),
        new("VN-NA", new[] { "nghệ an" }),
        new("VN-TH", new[] { "thanh hóa", "thanh hoá" }),
        new("VN-DL", new[] { "đắk lắk", "phú yên" }),
        new("VN-HY", new[] { "hưng yên", "thái bình" }),
        new("VN-BN", new[] { "bắc ninh", "bắc giang" }),
        new("VN-TN", new[] { "thái nguyên", "bắc kạn" }),
        new("VN-PT", new[] { "phú thọ", "vĩnh phúc", "=Hòa Bình", "=Hoà Bình" }),
        new("VN-NB", new[] { "ninh bình", "hà nam", "nam định" }),
        new("VN-QT", new[] { "quảng trị", "quảng bình" }),
        new("VN-QNG", new[] { "quảng ngãi", "kon tum" }),
        new("VN-GL", new[] { "gia lai", "bình định" }),
        new("VN-KH", new[] { "khánh hòa", "khánh hoà", "ninh thuận", "nha trang" }),
        new("VN-LD", new[] { "lâm đồng", "đà lạt", "đắk nông", "bình thuận" }),
        new("VN-DNA", new[] { "đồng nai", "bình phước" }),
        new("VN-TNI", new[] { "tây ninh", "long an" }),
        new("VN-VL", new[] { "vĩnh long", "bến tre", "trà vinh" }),
        new("VN-DT", new[] { "đồng tháp", "tiền giang" }),
        new("VN-CM", new[] { "cà mau", "bạc liêu" }),
        new("VN-AG", new[] { "an giang", "kiên giang", "phú quốc" }),
        new("VN-LC", new[] { "lào cai", "yên bái" }),
        new("VN-TQ", new[] { "tuyên quang", "hà giang" }),
        new("VN-LCH", new[] { "lai châu" }),
        new("VN-DB", new[] { "điện biên" }),
        new("VN-SL", new[] { "sơn la" }),
        new("VN-LS", new[] { "lạng sơn" }),
        new("VN-CB", new[] { "cao bằng" }),
    };

    /// <summary>Words left out when titles are compared to find the same story told by several sources.</summary>
    public static readonly IReadOnlySet<string> StopWords = new HashSet<string>(StringComparer.Ordinal)
    {
        // Vietnamese
        "và", "của", "cho", "các", "những", "là", "có", "được", "với", "trong", "để", "một", "này", "đã", "sẽ", "về", "từ",
        "khi", "đến", "theo", "tại", "người", "nhiều", "không", "ra", "vào", "hơn", "như", "thế", "nào", "gì", "bị", "cũng",
        "mới", "đang", "vẫn", "việc", "trên", "lên", "nhất", "rằng", "thì", "mà", "hay", "hoặc", "nên", "năm", "ngày", "sau",
        "trước", "giữa", "qua", "do", "bởi", "phải", "cần", "còn", "chỉ", "đó", "ông", "bà", "anh", "chị",
        // English
        "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "by", "at", "from", "as", "is", "are", "was",
        "be", "its", "it", "this", "that", "how", "why", "what", "new", "into", "over", "after", "about", "will", "can",
        "more", "than", "you", "your", "we", "our", "us", "they", "their", "has", "have", "not", "but", "up", "out",
    };
}
