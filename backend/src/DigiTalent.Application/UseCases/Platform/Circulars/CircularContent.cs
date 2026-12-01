namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// The framework of a circular as stored in <c>platform_circulars.content</c> (jsonb) and exchanged with the editor and
/// the JSON file (same shape as the file the backend shipped before v3.14): the three DigiTalent course levels mapped to
/// the circular's bậc, then domains → component competencies → levels (bậc) → requirements (outcomes).
/// </summary>
public sealed class CircularContent
{
    /// <summary>Keys "1" Cơ bản, "2" Trung cấp, "3" Nâng cao → the bậc of the circular each course level covers.</summary>
    public Dictionary<string, CircularSystemLevel> SystemLevels { get; set; } = new();

    public string? Note { get; set; }
    public List<CircularDomainContent> Domains { get; set; } = new();
}

public sealed class CircularSystemLevel
{
    public string Name { get; set; } = string.Empty;
    public List<int> Bac { get; set; } = new();
}

public sealed class CircularDomainContent
{
    /// <summary>1-based; course M{n}-… teaches domain n.</summary>
    public int Number { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Overview { get; set; }
    public string? Description { get; set; }
    public List<CircularCompetencyContent> Competencies { get; set; } = new();
}

public sealed class CircularCompetencyContent
{
    /// <summary>"{domain}.{k}"; module k of a course teaches competency domain.k.</summary>
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public List<CircularLevelContent> Levels { get; set; } = new();
}

public sealed class CircularLevelContent
{
    public int Bac { get; set; }

    /// <summary>The circular's own name of the band (Cơ bản, Trung cấp, Nâng cao, Chuyên sâu).</summary>
    public string Tier { get; set; } = string.Empty;

    /// <summary>"Ở trình độ cơ bản và có hướng dẫn, người học có thể:"</summary>
    public string Context { get; set; } = string.Empty;

    /// <summary>Requirements to meet (yêu cầu cần đạt), one per line.</summary>
    public List<string> Outcomes { get; set; } = new();
}
