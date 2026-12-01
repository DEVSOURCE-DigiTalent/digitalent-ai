using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// Rules of "Nhập từ file Word" (PA-19): limits of the file, and what is done with the AI's answer — domains numbered in
/// order, competency codes under their domain, the framework normalized like a save, and every requirement looked up word
/// for word in the file (a legal text: the AI must copy, not rephrase).
/// </summary>
public static partial class CircularImport
{
    public const long MaxFileBytes = 20 * 1024 * 1024;
    public const int MinCharacters = 300;
    public const int MaxCharacters = 400_000;
    public const int MaxMismatches = 100;

    /// <summary>Domains read at the same time (each answer is long; more at once meets the rate limit).</summary>
    public const int Parallel = 3;

    public static async IAsyncEnumerable<CircularImportEvent> None()
    {
        await Task.CompletedTask;
        yield break;
    }

    [GeneratedRegex(@"^\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*$")]
    private static partial Regex Code();

    /// <summary>The outline as the AI gave it, put in order: domains 1, 2, 3… and codes "n.k" under their domain.</summary>
    public static List<CircularOutlineDomain> Tidy(IEnumerable<CircularOutlineDomain> domains)
    {
        var tidy = new List<CircularOutlineDomain>();
        foreach (var domain in domains.Where(d => d != null && !string.IsNullOrWhiteSpace(d.Name)))
        {
            var number = tidy.Count + 1;
            var used = new HashSet<string>();
            var competencies = new List<CircularOutlineCompetency>();
            foreach (var competency in domain.Competencies.Where(c => c != null && !string.IsNullOrWhiteSpace(c.Name)))
            {
                var code = CodeIn(number, competency.Code, competencies.Count + 1);
                // A code given twice: the next free one of the domain
                while (!used.Add(code)) code = $"{number}.{used.Max(u => int.Parse(u[(u.IndexOf('.') + 1)..])) + 1}";
                competencies.Add(new CircularOutlineCompetency { Code = code, Name = competency.Name.Trim() });
            }
            tidy.Add(new CircularOutlineDomain
            {
                Number = number,
                Name = domain.Name.Trim(),
                Overview = domain.Overview?.Trim(),
                Description = domain.Description?.Trim(),
                Competencies = competencies,
            });
            if (tidy.Count == CircularRules.MaxDomains) break;
        }
        return tidy;
    }

    /// <summary>"n.k" keeping the k the circular gave when it can, else the position in the domain.</summary>
    public static string CodeIn(int domain, string? code, int position)
    {
        var match = Code().Match(code ?? "");
        return match.Success ? $"{domain}.{int.Parse(match.Groups[2].Value)}" : $"{domain}.{position}";
    }

    /// <summary>
    /// The framework: each outline domain with the competencies the AI read for it (matched by code, else by order;
    /// competencies it did not read keep their name without levels, so the editor lists them as gaps).
    /// </summary>
    public static CircularContent Build(CircularOutline outline, IReadOnlyList<CircularOutlineDomain> domains,
        IReadOnlyDictionary<int, List<CircularCompetencyContent>> read)
    {
        var content = CircularRules.Empty();
        content.Note = outline.Note?.Trim();
        foreach (var domain in domains)
        {
            var answers = read.GetValueOrDefault(domain.Number) ?? new List<CircularCompetencyContent>();
            var byCode = answers.Where(a => a != null)
                .GroupBy(a => CodeIn(domain.Number, a.Code, 0)).ToDictionary(g => g.Key, g => g.First());
            var competencies = domain.Competencies.Select((c, i) =>
            {
                var answer = byCode.GetValueOrDefault(c.Code) ?? (answers.Count == domain.Competencies.Count ? answers[i] : null);
                return new CircularCompetencyContent
                {
                    Code = c.Code,
                    Name = string.IsNullOrWhiteSpace(answer?.Name) ? c.Name : answer!.Name,
                    Description = answer?.Description ?? "",
                    Levels = answer?.Levels ?? new List<CircularLevelContent>(),
                };
            }).ToList();
            content.Domains.Add(new CircularDomainContent
            {
                Number = domain.Number,
                Name = domain.Name,
                Overview = domain.Overview,
                Description = domain.Description,
                Competencies = competencies,
            });
        }
        return CircularRules.Normalize(content);
    }

    /// <summary>Requirements not found word for word in the file (case, spaces and punctuation aside).</summary>
    public static List<CircularImportMismatch> Mismatches(CircularContent content, string source)
    {
        var text = Plain(source);
        return content.Domains.SelectMany(d => d.Competencies).SelectMany(c => c.Levels.SelectMany(l => l.Outcomes
                .Where(o => Plain(o) is { Length: > 0 } plain && !text.Contains(plain, StringComparison.Ordinal))
                .Select(o => new CircularImportMismatch { Competency = c.Code, Bac = l.Bac, Text = o })))
            .ToList();
    }

    /// <summary>Lower-case letters and digits separated by single spaces (NFC).</summary>
    public static string Plain(string text)
    {
        var builder = new StringBuilder(text.Length);
        var space = false;
        foreach (var c in text.Normalize(NormalizationForm.FormC))
        {
            if (char.IsLetterOrDigit(c))
            {
                if (space && builder.Length > 0) builder.Append(' ');
                builder.Append(char.ToLower(c, CultureInfo.InvariantCulture));
                space = false;
            }
            else
            {
                space = true;
            }
        }
        return builder.ToString();
    }

    public static DateOnly? Day(string? value) =>
        DateOnly.TryParseExact(value?.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) ? day : null;
}
