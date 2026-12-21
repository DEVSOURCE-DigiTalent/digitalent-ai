import DOMPurify from 'dompurify';

/**
 * Cleans rich text before it is written into the page as HTML (course pages, final prompts, AI suggestions).
 * The server already cleans on save; this is the second wall for rows saved earlier or reached another way.
 * It mirrors the server rules (`HtmlContentSanitizer`): the formatting the course editor makes, links over
 * http(s) / mailto / site paths, `text-align` as the only style, no images (they would load outside resources).
 */
const ALLOWED_TAGS = [
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'a', 'blockquote', 'span',
  'code', 'pre', 'hr',
];
const ALLOWED_ATTR = ['href', 'target', 'rel', 'style'];
/** http(s), mailto, or no scheme at all (a site path, an anchor, a relative file). Anything else is dropped. */
const ALLOWED_URI = /^(?:https?:|mailto:|(?![a-z][a-z0-9+.-]*:))/i;
const TEXT_ALIGN = /^\s*text-align\s*:\s*(left|right|center|justify)\s*;?\s*$/i;

const purifier = DOMPurify(window);

purifier.addHook('uponSanitizeAttribute', (_node, data) => {
  if (data.attrName !== 'style') return;
  const align = data.attrValue.split(';').map((rule) => TEXT_ALIGN.exec(rule)).find(Boolean);
  if (align) data.attrValue = `text-align: ${align[1]!.toLowerCase()}`;
  else data.keepAttr = false;
});

purifier.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return '';
  return purifier.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP: ALLOWED_URI,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
}
