namespace DigiTalent.Domain.Constants;

/// <summary>
/// Digital-competency and AI news (schema v3.15, tables news_sources and news_articles). Must match the CHECK constraints.
/// Status values live in <see cref="Statuses.NewsSource"/> and <see cref="Statuses.NewsArticle"/>.
/// </summary>
public static class DigitalNews
{
    /// <summary>news_sources.kind — what kind of official source it is.</summary>
    public static class Kind
    {
        /// <summary>A ministry, a government portal or a national standards body.</summary>
        public const string Government = "GOVERNMENT";
        /// <summary>An international organization (ITU, European Commission…).</summary>
        public const string Organization = "ORGANIZATION";
        /// <summary>A licensed newspaper or a public broadcaster.</summary>
        public const string Press = "PRESS";
        /// <summary>A scientific journal, a university or a professional body.</summary>
        public const string Research = "RESEARCH";
        /// <summary>A technology company's own newsroom (first-hand announcements).</summary>
        public const string Industry = "INDUSTRY";

        public static readonly string[] All = { Government, Organization, Press, Research, Industry };

        public static bool IsValid(string? value) => value is not null && All.Contains(value);
    }

    /// <summary>news_sources.region — in Vietnam or international.</summary>
    public static class Region
    {
        public const string Vietnam = "VN";
        public const string International = "INTL";

        public static readonly string[] All = { Vietnam, International };

        public static bool IsValid(string? value) => value is Vietnam or International;
    }

    /// <summary>news_sources.language.</summary>
    public static class Language
    {
        public const string Vietnamese = "vi";
        public const string English = "en";

        public static readonly string[] All = { Vietnamese, English };
    }

    /// <summary>news_sources.scope — which articles of the feed are kept.</summary>
    public static class Scope
    {
        /// <summary>The feed is only about digital technology / AI: every article is kept.</summary>
        public const string Focused = "FOCUSED";
        /// <summary>The feed mixes subjects: only the articles about a digital / AI topic are kept.</summary>
        public const string Mixed = "MIXED";

        public static readonly string[] All = { Focused, Mixed };
    }
}
