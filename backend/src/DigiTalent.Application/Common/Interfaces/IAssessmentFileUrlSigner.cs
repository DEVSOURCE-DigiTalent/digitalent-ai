namespace DigiTalent.Application.Common.Interfaces;

/// <summary>
/// Signed links to the files of post-learning assessment: the audio / video / document of a block and what employees
/// hand in. &lt;audio&gt;, &lt;video&gt; and download links carry no bearer token, so only a response that already
/// checked who is asking hands out a link, and the link expires.
/// </summary>
public interface IAssessmentFileUrlSigner
{
    /// <summary>Path relative to the API root (api/v1/): "post-assessments/files/{id}/content?exp=…&amp;sig=…".</summary>
    string ContentPath(Guid fileId);

    bool IsValid(Guid fileId, long expiresAtUnixSeconds, string? signature);
}
