using DigiTalent.Application.UseCases.Platform.Circulars;

namespace DigiTalent.Application.Common.Interfaces;

/// <summary>Plain text of a document uploaded by Platform Admin (Infrastructure: Open XML for .docx).</summary>
public interface IDocumentTextReader
{
    /// <summary>
    /// The text in reading order: paragraphs, list items as "- …", table rows cell by cell. Throws
    /// <see cref="Exceptions.BadRequestException"/> (CIRCULAR_FILE_UNSUPPORTED / CIRCULAR_FILE_UNREADABLE) for anything else.
    /// </summary>
    string Read(Stream content, string fileName);
}

/// <summary>
/// The AI reading a circular's text into the framework of <c>platform_circulars.content</c> (Infrastructure: Gemini).
/// Two passes: the outline (identity, domains, competency names), then each domain with its levels and requirements copied
/// word for word. Null = the AI gave no usable answer.
/// </summary>
public interface ICircularAiReader
{
    bool IsConfigured { get; }

    Task<CircularOutline?> ReadOutlineAsync(string text, CancellationToken cancellationToken = default);

    Task<List<CircularCompetencyContent>?> ReadDomainAsync(string text, CircularOutlineDomain domain, CancellationToken cancellationToken = default);

    /// <summary>One competency, when a whole domain was too long for one answer.</summary>
    Task<CircularCompetencyContent?> ReadCompetencyAsync(string text, CircularOutlineDomain domain, CircularOutlineCompetency competency,
        CancellationToken cancellationToken = default);
}
