using DigiTalent.Domain.Common;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Table platform_circulars (schema v3.14): one circular — a legal document that sets the digital competency framework
/// (Circular 02/2025/TT-BGDĐT, and any circular that amends or replaces it) — which the course builder's AI uses to
/// suggest and check module content. Platform Admin adds and edits them; each company picks the one its AI scans with
/// (system_settings <c>content_ai.circular</c>), else the default one is used.
/// </summary>
public class PlatformCircular : BaseEntity
{
    /// <summary>"02/2025/TT-BGDĐT"; unique among the circulars not archived.</summary>
    public string DocumentNumber { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Issuer { get; set; }
    public DateOnly? IssuedOn { get; set; }
    public DateOnly? EffectiveOn { get; set; }

    /// <summary>The circular this one amends or supplements (its content was copied from it).</summary>
    public Guid? BasedOnId { get; set; }
    public string? ChangeNote { get; set; }

    /// <summary><see cref="Statuses.PlatformCircular"/>.</summary>
    public string Status { get; set; } = Statuses.PlatformCircular.Draft;

    /// <summary>Exactly one published circular is the default (companies that chose none, or chose an archived one).</summary>
    public bool IsDefault { get; set; }

    /// <summary>The framework as JSON (jsonb): system levels and domains → competencies → levels → outcomes.</summary>
    public string Content { get; set; } = "{}";

    /// <summary>Bumped on every save; a save sends the revision it read (a newer one = someone else saved in between).</summary>
    public int Revision { get; set; } = 1;

    public Guid? CreatedByUserId { get; set; }
    public Guid? UpdatedByUserId { get; set; }
    public DateTimeOffset? PublishedAt { get; set; }
    public Guid? PublishedByUserId { get; set; }
}
