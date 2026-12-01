using DigiTalent.Application.UseCases.Platform.Circulars;

namespace DigiTalent.Application.Common.Interfaces;

/// <summary>A circular as a document people read and pass around (PA-19 "Tải xuống").</summary>
public sealed record CircularDocument(
    string Name,
    string Title,
    string? Issuer,
    DateOnly? IssuedOn,
    DateOnly? EffectiveOn,
    string? BasedOnName,
    string? ChangeNote,
    bool Published,
    int Revision,
    DateTimeOffset ExportedAt,
    CircularContent Content);

/// <summary>Writes a circular as a Word file (Infrastructure: Open XML).</summary>
public interface ICircularDocumentWriter
{
    /// <summary>The circular as a .docx: identity, course levels → bậc, then domains, competencies, levels and requirements.</summary>
    byte[] Word(CircularDocument document);
}
