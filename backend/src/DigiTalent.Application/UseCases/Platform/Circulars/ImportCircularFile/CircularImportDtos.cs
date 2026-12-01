namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>First pass of the AI: what the circular is and how its framework is organised.</summary>
public sealed class CircularOutline
{
    public string? DocumentNumber { get; set; }
    public string? Title { get; set; }
    public string? Issuer { get; set; }

    /// <summary>yyyy-mm-dd as the AI read it.</summary>
    public string? IssuedOn { get; set; }
    public string? EffectiveOn { get; set; }
    public string? Note { get; set; }
    public List<CircularOutlineDomain> Domains { get; set; } = new();
}

public sealed class CircularOutlineDomain
{
    public int Number { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Overview { get; set; }
    public string? Description { get; set; }
    public List<CircularOutlineCompetency> Competencies { get; set; } = new();
}

public sealed class CircularOutlineCompetency
{
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
}

/// <summary>The identity read from the file, to fill "Thêm thông tư" (the admin checks it before creating).</summary>
public sealed class CircularImportInfo
{
    public string? DocumentNumber { get; set; }
    public string? Title { get; set; }
    public string? Issuer { get; set; }
    public DateOnly? IssuedOn { get; set; }
    public DateOnly? EffectiveOn { get; set; }
}

/// <summary>A requirement the AI wrote differently from the file (not found word for word): to check by hand.</summary>
public sealed class CircularImportMismatch
{
    public string Competency { get; set; } = string.Empty;
    public int Bac { get; set; }
    public string Text { get; set; } = string.Empty;
}

/// <summary>One server-sent event of the import: <see cref="Progress"/> while reading, then <see cref="Done"/>.</summary>
public sealed class CircularImportEvent
{
    public const string Progress = "progress";
    public const string Done = "done";

    public string Kind { get; set; } = Progress;

    // progress
    public string? Label { get; set; }
    public int Step { get; set; }
    public int Steps { get; set; }

    // done
    public CircularImportInfo? Info { get; set; }
    public CircularContent? Content { get; set; }
    public List<CircularProblemDto>? Problems { get; set; }

    /// <summary>Requirements not found word for word in the file (at most <see cref="CircularImport.MaxMismatches"/>).</summary>
    public List<CircularImportMismatch>? Mismatches { get; set; }
    public int MismatchCount { get; set; }

    /// <summary>Domains the AI could not read at all (kept with their competency names, without levels).</summary>
    public List<int>? UnreadDomains { get; set; }
}

/// <summary>The import once the file was read: its size, then the events as the AI answers.</summary>
public sealed class CircularImportStream
{
    public int Characters { get; set; }
    public IAsyncEnumerable<CircularImportEvent> Events { get; set; } = CircularImport.None();
}
