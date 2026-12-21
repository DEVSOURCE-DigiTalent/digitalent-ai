namespace DigiTalent.Domain.Constants;

/// <summary>
/// Values of the platform catalog tables (SQL sections 12A and 18, v3.2). Must match their CHECK constraints.
/// Status values live in <see cref="Statuses"/> (PlatformFramework, PlatformCatalogVersion, PlatformCourseSales,
/// Organization).
/// </summary>
public static class PlatformCatalog
{
    /// <summary>platform_courses.level: Basic / Intermediate / Advanced.</summary>
    public const short MinLevel = 1;
    public const short MaxLevel = 3;

    /// <summary>Framework of the Circular 02/2025 standard (the six TT02 domains).</summary>
    public const string Tt02FrameworkCode = "TT02_2025";


    /// <summary>platform_catalog_courses.change_kind</summary>
    public static class ChangeKind
    {
        public const string New = "NEW";
        public const string Edited = "EDITED";
        public const string Unchanged = "UNCHANGED";
    }

    /// <summary>platform_module_blocks.block_type</summary>
    public static class BlockType
    {
        public const string Text = "TEXT";
        public const string Slide = "SLIDE";
        public const string Image = "IMAGE";
        public const string Video = "VIDEO";
        public const string Pdf = "PDF";

        public static readonly string[] All = { Text, Slide, Image, Video, Pdf };

        public static bool IsValid(string? value) => value is Text or Slide or Image or Video or Pdf;
    }

    /// <summary>platform_assets.kind and its size limits (ck_platform_assets_size).</summary>
    public static class AssetKind
    {
        public const string Image = "IMAGE";
        public const string Video = "VIDEO";
        public const string Pdf = "PDF";

        public const long MaxImageBytes = 10L * 1024 * 1024;
        public const long MaxVideoBytes = 500L * 1024 * 1024;
        public const long MaxPdfBytes = 50L * 1024 * 1024;

        public static long MaxBytes(string kind) => kind switch
        {
            Video => MaxVideoBytes,
            Pdf => MaxPdfBytes,
            _ => MaxImageBytes,
        };
    }

    /// <summary>platform_asset_captions (schema v3.11): captions of a video, for learners who are deaf or hard of hearing.</summary>
    public static class Captions
    {
        /// <summary>platform_asset_captions.language — only Vietnamese for now.</summary>
        public const string Vietnamese = "vi";

        /// <summary>platform_asset_captions.source</summary>
        public const string SourceAi = "AI";
        public const string SourceManual = "MANUAL";

        public const int MaxCues = 2000;
        public const int MaxCueTextLength = 200;
        /// <summary>Longest time one cue stays on screen.</summary>
        public const int MaxCueDurationMs = 60_000;
        /// <summary>Latest end time accepted (6 hours).</summary>
        public const int MaxTimeMs = 6 * 60 * 60 * 1000;
        /// <summary>A cue longer than this is split for reading (two lines of about 42 characters).</summary>
        public const int ReadableCueLength = 84;
        /// <summary>An AI job still PROCESSING after this is considered lost and may be started again.</summary>
        public static readonly TimeSpan StaleAfter = TimeSpan.FromHours(1);
    }

    /// <summary>Review questions of a module: a learner draws 2 per attempt, so 6 gives three different attempts.</summary>
    public const int MinQuestionsPerModule = 2;
    public const int RecommendedQuestionsPerModule = 6;
    public const int MinOptionsPerQuestion = 2;
    public const int MaxOptionsPerQuestion = 5;

    /// <summary>The three default criteria of a course final (manager-graded evidence).</summary>
    public static readonly string[] DefaultFinalCriteria =
    {
        "Nguồn có thể truy vết",
        "Hành động có thể kiểm tra",
        "Kết luận có căn cứ",
    };

    /// <summary>Default price of a new course for a whole organization (VND); Basic is always free.</summary>
    public const long DefaultIntermediatePrice = 399_000;
    public const long DefaultAdvancedPrice = 699_000;

    public static long DefaultPrice(int level) => level switch
    {
        2 => DefaultIntermediatePrice,
        3 => DefaultAdvancedPrice,
        _ => 0,
    };

    /// <summary>
    /// Lowest price of an Intermediate / Advanced course (VND): a paid course is never 0 ₫ (it would be sold at the
    /// level's default price instead, and payOS takes no empty amount).
    /// </summary>
    public const long MinPaidPrice = 1_000;

    /// <summary>Message of a paid course priced under <see cref="MinPaidPrice"/>; code PAID_COURSE_PRICE_TOO_LOW.</summary>
    public const string PaidPriceTooLowMessage = "Khóa Trung cấp và Nâng cao cần có giá từ 1.000 ₫ trở lên.";
    public const string PaidPriceTooLowCode = "PAID_COURSE_PRICE_TOO_LOW";

    public static string LevelName(int level) => level switch
    {
        1 => "Cơ bản",
        2 => "Trung cấp",
        3 => "Nâng cao",
        _ => $"Cấp {level}",
    };
}
