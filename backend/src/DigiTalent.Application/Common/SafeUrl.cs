namespace DigiTalent.Application.Common;

/// <summary>
/// Rules for text that a page may show as a link. A link is allowed only when it is an http(s) address or a path
/// on this site; anything else (javascript:, data:, protocol-relative //host, a bare word) is not a link.
/// </summary>
public static class SafeUrl
{
    private static readonly string[] DangerousSchemes = { "javascript", "data", "vbscript", "file", "blob" };

    /// <summary>True for an absolute http(s) URL with a host, or a site path starting with one "/".</summary>
    public static bool IsHttpOrRelative(string? value)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrEmpty(trimmed) || trimmed.Any(char.IsControl))
        {
            return false;
        }

        if (trimmed[0] == '/')
        {
            return trimmed.Length == 1 || (trimmed[1] != '/' && trimmed[1] != '\\');
        }

        return Uri.TryCreate(trimmed, UriKind.Absolute, out var uri)
            && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
            && !string.IsNullOrEmpty(uri.Host);
    }

    /// <summary>
    /// True when the text starts with a scheme a browser would run or open as a document (javascript:, data:, vbscript:,
    /// file:, blob:). Browsers ignore tabs and line breaks inside the scheme, so those are dropped before looking.
    /// Used for free-text fields (such as "where did the bug happen") that may or may not hold a link.
    /// </summary>
    public static bool HasDangerousScheme(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return false;
        }

        var compact = new string(value.Where(c => !char.IsWhiteSpace(c) && !char.IsControl(c)).ToArray());
        var colon = compact.IndexOf(':');
        if (colon <= 0)
        {
            return false;
        }

        return DangerousSchemes.Contains(compact[..colon], StringComparer.OrdinalIgnoreCase);
    }
}
