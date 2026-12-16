import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from '../sanitize-html';

const container = (html: string) => {
  const host = document.createElement('div');
  host.innerHTML = sanitizeHtml(html);
  return host;
};

describe('sanitizeHtml', () => {
  it('strips_script_tags', () => {
    expect(sanitizeHtml('<p>an toàn</p><script>alert(1)</script>')).toBe('<p>an toàn</p>');
  });

  it('strips_event_handlers', () => {
    const host = container('<p onclick="x()" onmouseover="y()">a</p><img src=x onerror=alert(1)>');
    expect(host.innerHTML).toBe('<p>a</p>');
  });

  it('strips_javascript_href', () => {
    for (const href of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'java&#10;script:alert(1)',
      '&#x6A;avascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x']) {
      const link = container(`<a href="${href}">x</a>`).querySelector('a');
      expect(link?.getAttribute('href') ?? null, href).toBeNull();
    }
  });

  it('keeps_basic_formatting', () => {
    const html = '<p><strong>a</strong> <em>b</em> <u>c</u> <s>d</s></p><h2>T</h2><ul><li>x<ul><li>y</li></ul></li></ul><ol><li>1</li></ol><blockquote><p>q</p></blockquote><p>l1<br>l2</p>';
    expect(sanitizeHtml(html)).toBe(html);
  });

  it('forces_links_safe_rel', () => {
    const link = container('<a href="https://example.com/a?x=1&y=2" target="_self" rel="opener">x</a>').querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://example.com/a?x=1&y=2');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('keeps_http_mailto_and_site_links', () => {
    for (const href of ['http://example.com', 'https://example.com', 'mailto:a@b.vn', '/enterprise/me/path', '#muc', 'tai-lieu/x.pdf']) {
      expect(container(`<a href="${href}">x</a>`).querySelector('a')?.getAttribute('href'), href).toBe(href);
    }
  });

  it('keeps_only_text_align_from_style', () => {
    const host = container('<p style="text-align: center; color: red; background: url(javascript:alert(1))">a</p><p style="color:red">b</p><p style="TEXT-ALIGN:right;">c</p>');
    const [first, second, third] = Array.from(host.querySelectorAll('p'));
    expect(first!.getAttribute('style')).toBe('text-align: center');
    expect(second!.hasAttribute('style')).toBe(false);
    expect(third!.getAttribute('style')).toBe('text-align: right');
  });

  it('drops_every_other_attribute', () => {
    const host = container('<p id="a" class="b" title="t" data-x="1" aria-label="l">x</p>');
    expect(host.querySelector('p')!.attributes.length).toBe(0);
  });

  it('removes_active_and_external_elements_but_keeps_their_text_safe', () => {
    const vectors = [
      '<iframe src="https://evil"></iframe>', '<object data="x"></object><embed src="x">',
      '<svg onload=alert(1)><circle/></svg>', '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
      '<style>p{background:url(javascript:alert(1))}</style><p>s</p>', '<img src="https://tracker/p.gif">',
      '<form action="https://evil"><input name="a"><button formaction="javascript:alert(1)">b</button></form>',
      '<base href="https://evil/"><meta http-equiv="refresh" content="0;url=https://evil">',
      '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
      '<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>',
      '<video><source onerror=alert(1)></video><template><script>alert(1)</script></template>',
    ];
    for (const vector of vectors) {
      const host = container(vector);
      expect(host.querySelector('script,iframe,object,embed,svg,math,style,img,form,input,button,base,meta,video,source,template'), vector).toBeNull();
      expect(host.innerHTML, vector).not.toMatch(/\son\w+\s*=|javascript:/i);
    }
  });

  it('is_stable_when_applied_twice', () => {
    const once = sanitizeHtml('<p style="text-align:center">a <a href="https://x.vn">b</a></p><script>1</script>');
    expect(sanitizeHtml(once)).toBe(once);
  });

  it('returns_an_empty_string_for_empty_input', () => {
    expect(sanitizeHtml('')).toBe('');
    expect(sanitizeHtml(undefined)).toBe('');
    expect(sanitizeHtml(null)).toBe('');
  });
});
