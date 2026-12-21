/**
 * A link is allowed only when it is an http(s) address or a path on this site. Anything else
 * (javascript:, data:, protocol-relative //host, a bare word) is shown as text, never as an href.
 * Mirrors backend `SafeUrl` (Application/Common/SafeUrl.cs).
 */
const DANGEROUS_SCHEMES = ['javascript', 'data', 'vbscript', 'file', 'blob'];

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export function safeHref(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || CONTROL_CHARS.test(trimmed)) return undefined;

  if (trimmed.startsWith('/')) {
    return trimmed.length === 1 || (trimmed[1] !== '/' && trimmed[1] !== '\\') ? trimmed : undefined;
  }

  try {
    const url = new URL(trimmed);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * True when free text starts with a scheme a browser would run or open as a document. Tabs and line
 * breaks inside the scheme are ignored by browsers, so whitespace and control characters are dropped first.
 */
export function hasDangerousScheme(value: string | null | undefined): boolean {
  if (!value || !value.trim()) return false;
  // eslint-disable-next-line no-control-regex
  const compact = value.replace(/[\s\u0000-\u001f\u007f]/g, '');
  const colon = compact.indexOf(':');
  if (colon <= 0) return false;
  return DANGEROUS_SCHEMES.includes(compact.slice(0, colon).toLowerCase());
}
