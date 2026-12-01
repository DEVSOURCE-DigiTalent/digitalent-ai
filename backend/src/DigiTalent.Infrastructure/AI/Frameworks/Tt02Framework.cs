using DigiTalent.Application.UseCases.Platform.Circulars;

namespace DigiTalent.Infrastructure.AI.Frameworks;

/// <summary>
/// Circular 02/2025/TT-BGDĐT as shipped with the backend (<c>tt02-2025-framework.json</c>, embedded, extracted from the
/// Circular's text in docs/tt02). Since schema v3.14 it only seeds the first row of <c>platform_circulars</c>
/// (<see cref="Persistence.Seed.CircularSeeder"/>): the AI reads the circulars from the database, where Platform Admin
/// edits them and adds new ones.
/// </summary>
public static class Tt02Framework
{
    public const string DocumentNumber = "02/2025/TT-BGDĐT";
    public const string Title = "Quy định Khung năng lực số cho người học";
    public const string Issuer = "Bộ Giáo dục và Đào tạo";
    public static readonly DateOnly IssuedOn = new(2025, 1, 24);
    public static readonly DateOnly EffectiveOn = new(2025, 3, 11);

    private const string ResourceSuffix = "tt02-2025-framework.json";
    private static readonly Lazy<CircularContent> Loaded = new(Read);

    /// <summary>The framework of the file, normalized as a saved circular is.</summary>
    public static CircularContent Content() => CircularRules.Normalize(CircularRules.Parse(CircularRules.Serialize(Loaded.Value)));

    /// <summary>The framework as the AI reads it (tests, and the seed's check).</summary>
    public static CircularFramework Framework(Guid? id = null) => new(id ?? Guid.Empty, DocumentNumber, Title, Content());

    private static CircularContent Read()
    {
        var assembly = typeof(Tt02Framework).Assembly;
        var name = assembly.GetManifestResourceNames().Single(n => n.EndsWith(ResourceSuffix, StringComparison.Ordinal));
        using var stream = assembly.GetManifestResourceStream(name)!;
        using var reader = new StreamReader(stream);
        return CircularRules.Normalize(CircularRules.Parse(reader.ReadToEnd()));
    }
}
