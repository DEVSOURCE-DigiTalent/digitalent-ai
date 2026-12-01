namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>One level (bậc) of a component competency.</summary>
public sealed record CircularLevel(int Bac, string Tier, string Context, IReadOnlyList<string> Outcomes);

/// <summary>A component competency (e.g. 1.1) with its description and its level descriptions.</summary>
public sealed record CircularCompetency(string Code, int Domain, string Name, string Description, IReadOnlyList<CircularLevel> Levels)
{
    /// <summary>The levels among <paramref name="bacs"/>, in order (the bậc of one course level).</summary>
    public IReadOnlyList<CircularLevel> LevelsFor(IReadOnlyCollection<int> bacs) =>
        Levels.Where(l => bacs.Contains(l.Bac)).OrderBy(l => l.Bac).ToList();
}

/// <summary>
/// A circular read for the course builder's AI: which bậc each course level covers and the competencies of each domain.
/// Built from a <c>platform_circulars</c> row (or the seed file); only the competency of the module at the course level
/// is ever sent to the AI, never the whole circular.
/// </summary>
public sealed class CircularFramework
{
    private readonly IReadOnlyDictionary<int, string> _domains;
    private readonly IReadOnlyList<CircularCompetency> _competencies;
    private readonly IReadOnlyDictionary<int, IReadOnlyList<int>> _levels;

    public CircularFramework(Guid id, string documentNumber, string title, CircularContent content)
    {
        Id = id;
        DocumentNumber = documentNumber;
        Title = title;
        _domains = content.Domains.GroupBy(d => d.Number).ToDictionary(g => g.Key, g => g.First().Name);
        _competencies = content.Domains
            .SelectMany(d => d.Competencies.Select(c => new CircularCompetency(
                c.Code, d.Number, c.Name, c.Description,
                c.Levels.OrderBy(l => l.Bac).Select(l => new CircularLevel(l.Bac, l.Tier, l.Context, l.Outcomes)).ToList())))
            .ToList();
        _levels = CircularRules.CourseLevels
            .ToDictionary(level => level, level => (IReadOnlyList<int>)(content.SystemLevels.GetValueOrDefault(level.ToString())?.Bac
                .Distinct().Order().ToList() ?? new List<int>()));
    }

    public Guid Id { get; }
    public string DocumentNumber { get; }
    public string Title { get; }

    /// <summary>"Thông tư 02/2025/TT-BGDĐT": how the AI and the builder name it.</summary>
    public string Name => CircularRules.DisplayName(DocumentNumber);

    public bool HasDomain(int domain) => _domains.ContainsKey(domain);

    public string DomainName(int domain) => _domains.GetValueOrDefault(domain) ?? $"Miền {domain}";

    public IReadOnlyList<CircularCompetency> OfDomain(int domain) => _competencies.Where(c => c.Domain == domain).ToList();

    public CircularCompetency? Find(string? code) =>
        _competencies.FirstOrDefault(c => string.Equals(c.Code, code?.Trim(), StringComparison.Ordinal));

    /// <summary>The bậc a course level covers (1 Cơ bản, 2 Trung cấp, 3 Nâng cao), e.g. 3 and 4 for Trung cấp in Circular 02.</summary>
    public IReadOnlyList<int> BacsOf(int level) => _levels.GetValueOrDefault(level) ?? Array.Empty<int>();

    /// <summary>DigiTalent's course level name: 1 Cơ bản, 2 Trung cấp, 3 Nâng cao.</summary>
    public static string LevelName(int level) => level switch { 1 => "Cơ bản", 2 => "Trung cấp", 3 => "Nâng cao", _ => $"Mức {level}" };
}
