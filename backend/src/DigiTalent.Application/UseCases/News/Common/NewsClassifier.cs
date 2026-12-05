using System.Text.RegularExpressions;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.News;

/// <summary>What an article is about: its topics, the competency domains they belong to, and whether it is a policy item.</summary>
public sealed record NewsClassification(
    bool Relevant,
    IReadOnlyList<string> Topics,
    IReadOnlyList<int> Domains,
    bool IsPolicy,
    IReadOnlyList<string> DocumentRefs);

/// <summary>
/// Pure rules over <see cref="NewsLexicon"/>: an article of a FOCUSED source (only digital / AI news) is always kept; an
/// article of a MIXED source (a general newspaper's science page) only when a strong word of a topic is in it.
/// </summary>
public static class NewsClassifier
{
    private sealed record Keyword(string Needle, bool Prefix, bool KeepCase, bool Weak);

    private sealed record CompiledTopic(NewsTopic Topic, Keyword[] Keywords);

    private static readonly CompiledTopic[] Compiled = NewsLexicon.Topics
        .Select(t => new CompiledTopic(t, t.Keywords.Select(Compile).ToArray()))
        .ToArray();

    private static readonly Keyword[] StrongPolicy = NewsLexicon.StrongPolicyWords.Select(Compile).ToArray();
    private static readonly Keyword[] GovernmentPolicy = NewsLexicon.GovernmentPolicyWords.Select(Compile).ToArray();

    // Folded and padded (" công nghệ chiến lược "): such a phrase holds a policy word but names no document.
    private static readonly string[] NotPolicyPhrases = NewsLexicon.NotPolicyPhrases.Select(NewsText.Fold).ToArray();

    private static readonly Regex[] DocumentPatterns =
    {
        // 02/2025/TT-BGDĐT, 13/2023/NĐ-CP, 71/2025/QH15
        new(@"\b\d{1,4}/\d{4}/[A-ZĐ][A-ZĐ0-9]*(?:-[A-ZĐ0-9]+)*", RegexOptions.CultureInvariant),
        // 57-NQ/TW, 1131/QĐ-TTg
        new(@"\b\d{1,4}[-/](?:NQ|QĐ|CT|KH|CĐ|TB)[-/][A-ZĐa-z]+(?:/[A-Z]+)?", RegexOptions.CultureInvariant),
        // Digital Services Act, EU AI Act, Online Safety Act, CHIPS and Science Act: the word before "Act" names a digital
        // subject, so "Why companies act now" is not a law.
        new(@"\b(?:(?:EU|UK|US)\s)?(?:[A-Z][A-Za-z]+\s|and\s){0,3}(?:AI|Data|Digital|Services|Markets|Safety|Cyber|Resilience|CHIPS|Chips|Science|Privacy|Security|Protection|Intelligence|Technology|Copyright|Information|Governance|Innovation)\sAct\b", RegexOptions.CultureInvariant),
        // Executive Order 14110
        new(@"\bExecutive Order\s+\d{3,6}\b", RegexOptions.CultureInvariant),
    };

    // "Nghị quyết 57", "Thông tư số 02" when the full number is not written.
    private static readonly Regex ShortDocument = new(
        @"\b(Nghị quyết|Nghị định|Thông tư|Chỉ thị|Quyết định)\s+(?:số\s+)?(\d{1,4})(?![\d/\-])",
        RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    public static NewsClassification Classify(string title, string? summary, string sourceScope, string sourceKind)
    {
        var folded = NewsText.Fold(title + " . " + summary);
        var cased = NewsText.PadKeepCase(title + " . " + summary);

        var strongTopics = new List<NewsTopic>();
        var weakTopics = new List<NewsTopic>();
        foreach (var compiled in Compiled)
        {
            var strong = false;
            var weak = false;
            foreach (var keyword in compiled.Keywords)
            {
                if (!Matches(keyword, folded, cased)) continue;
                if (keyword.Weak) weak = true;
                else
                {
                    strong = true;
                    break;
                }
            }
            if (strong) strongTopics.Add(compiled.Topic);
            else if (weak) weakTopics.Add(compiled.Topic);
        }

        var relevant = strongTopics.Count > 0 || sourceScope == DigitalNews.Scope.Focused;
        var topics = relevant ? strongTopics.Concat(weakTopics).ToList() : new List<NewsTopic>();
        // AI_CORE is the general AI topic: once a more precise AI topic is found it adds nothing.
        if (topics.Count > 1 && topics.Any(t => t.Domain == 6 && t.Code != "AI_CORE"))
            topics.RemoveAll(t => t.Code == "AI_CORE");

        var (isPolicy, refs) = relevant ? Policy(title, sourceKind) : (false, Array.Empty<string>());
        return new NewsClassification(
            relevant,
            topics.Select(t => t.Code).ToList(),
            topics.Select(t => t.Domain).Distinct().Order().ToList(),
            isPolicy,
            refs);
    }

    /// <summary>The domains a strong word of the text names (a weak word such as "data" alone does not).</summary>
    public static IReadOnlyList<int> StrongDomains(string text)
    {
        var folded = NewsText.Fold(text);
        var cased = NewsText.PadKeepCase(text);
        return Compiled
            .Where(c => c.Keywords.Any(k => !k.Weak && Matches(k, folded, cased)))
            .Select(c => c.Topic.Domain)
            .Distinct()
            .Order()
            .ToList();
    }

    /// <summary>
    /// A law, policy or standard: a strong word in the title (any source), or a policy word in the title of a government
    /// or international body. The document numbers found in the title are returned (at most 4).
    /// </summary>
    public static (bool IsPolicy, IReadOnlyList<string> Refs) Policy(string title, string sourceKind)
    {
        var folded = NewsText.Fold(title);
        var cased = NewsText.PadKeepCase(title);
        foreach (var phrase in NotPolicyPhrases)
        {
            folded = folded.Replace(phrase, " ", StringComparison.Ordinal);
            cased = cased.Replace(phrase, " ", StringComparison.OrdinalIgnoreCase);
        }
        var refs = DocumentRefs(title);
        var official = sourceKind is DigitalNews.Kind.Government or DigitalNews.Kind.Organization;
        var isPolicy = refs.Count > 0
            || StrongPolicy.Any(k => Matches(k, folded, cased))
            || (official && GovernmentPolicy.Any(k => Matches(k, folded, cased)));
        return (isPolicy, refs);
    }

    public static IReadOnlyList<string> DocumentRefs(string title)
    {
        var refs = new List<string>();
        foreach (var pattern in DocumentPatterns)
        {
            foreach (Match match in pattern.Matches(title))
            {
                var value = match.Value.Trim();
                if (value.StartsWith("The ", StringComparison.Ordinal)) value = value[4..];
                if (!refs.Contains(value, StringComparer.OrdinalIgnoreCase)) refs.Add(value);
            }
        }
        foreach (Match match in ShortDocument.Matches(title))
        {
            var kind = char.ToUpperInvariant(match.Groups[1].Value[0]) + match.Groups[1].Value[1..].ToLowerInvariant();
            var number = match.Groups[2].Value;
            // "Nghị quyết 57" is said only when "57-NQ/TW" is not already there.
            if (refs.Any(r => r.StartsWith(number + "-", StringComparison.Ordinal) || r.StartsWith(number + "/", StringComparison.Ordinal))) continue;
            var value = $"{kind} {number}";
            if (!refs.Contains(value, StringComparer.OrdinalIgnoreCase)) refs.Add(value);
        }
        return refs.Take(4).ToList();
    }

    private static readonly (string? Code, Keyword Keyword)[] PlaceKeywords = NewsLexicon.Places
        .SelectMany(p => p.Names.Select(n => (p.Code, Keyword: Compile(n))))
        .OrderByDescending(p => p.Keyword.Needle.Length)
        .ToArray();

    /// <summary>The places a title names (codes of <see cref="NewsLexicon.Places"/>), Việt Nam left out.</summary>
    public static IReadOnlySet<string> Places(string title)
    {
        var folded = NewsText.Fold(title);
        var cased = NewsText.PadKeepCase(title);
        var places = new HashSet<string>(StringComparer.Ordinal);
        foreach (var (code, keyword) in PlaceKeywords)
        {
            if (!Matches(keyword, folded, cased)) continue;
            if (code is not null) places.Add(code);
            // A name read once is blanked, so the shorter names inside it ("Lào" in "Lào Cai") are not read again.
            var blank = new string(' ', keyword.Needle.Length);
            if (keyword.KeepCase) cased = cased.Replace(keyword.Needle, blank, StringComparison.Ordinal);
            else folded = folded.Replace(keyword.Needle, blank, StringComparison.Ordinal);
        }
        return places;
    }

    private static Keyword Compile(string raw)
    {
        var weak = raw.StartsWith('~');
        var text = weak ? raw[1..] : raw;
        var keepCase = text.StartsWith('=');
        if (keepCase) text = text[1..];
        var prefix = text.EndsWith('*');
        if (prefix) text = text[..^1];
        var padded = keepCase ? NewsText.PadKeepCase(text) : NewsText.Fold(text);
        // " word " for a whole word; " stem" for a prefix.
        var needle = prefix ? padded.TrimEnd() : padded;
        return new Keyword(needle, prefix, keepCase, weak);
    }

    private static bool Matches(Keyword keyword, string folded, string cased) =>
        (keyword.KeepCase ? cased : folded).Contains(keyword.Needle, StringComparison.Ordinal);
}
