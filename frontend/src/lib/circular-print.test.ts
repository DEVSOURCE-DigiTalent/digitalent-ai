import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { circularPrintHtml, type PrintableCircular } from './circular-print';
import { parseCircularFile } from './circulars';

const tt02 = (): PrintableCircular => ({
  name: 'Thông tư 02/2025/TT-BGDĐT',
  documentNumber: '02/2025/TT-BGDĐT',
  title: 'Quy định Khung năng lực số cho người học',
  issuer: 'Bộ Giáo dục và Đào tạo',
  issuedOn: '2025-01-24',
  effectiveOn: '2025-03-11',
  basedOnName: null,
  changeNote: null,
  status: 'PUBLISHED',
  revision: 2,
  content: parseCircularFile(readFileSync(resolve(process.cwd(), '../backend/src/DigiTalent.Infrastructure/AI/Frameworks/tt02-2025-framework.json'), 'utf8')).content,
});

describe('circular print page (PDF)', () => {
  it('lays out the whole framework like the Word file', () => {
    const html = circularPrintHtml(tt02(), new Date('2026-12-01T03:00:00Z'));
    const page = new DOMParser().parseFromString(html, 'text/html');

    expect(page.title).toBe('thong-tu-02-2025-tt-bgddt');
    expect(page.querySelector('h1')?.textContent).toBe('THÔNG TƯ 02/2025/TT-BGDĐT');
    expect(page.querySelector('.meta')?.textContent).toBe('Bộ Giáo dục và Đào tạo · ban hành ngày 24/01/2025 · hiệu lực từ ngày 11/03/2025');
    expect([...page.querySelectorAll('h2')].map((h) => h.textContent)).toContain('Miền 6. Ứng dụng trí tuệ nhân tạo');
    expect(page.querySelectorAll('h3')).toHaveLength(24);
    expect(page.querySelectorAll('li')).toHaveLength(421);
    expect(page.querySelector('tbody')?.textContent).toContain('Trung cấpBậc 3, 4');
    expect(page.querySelector('.end')?.textContent).toBe('Thông tư 02/2025/TT-BGDĐT · xuất từ DigiTalent AI ngày 01/12/2026 · sửa lần 2');
  });

  it('keeps typed text as text and says a draft is not published', () => {
    const circular = { ...tt02(), status: 'DRAFT' as const, title: '<script>alert(1)</script> & "x"', name: 'Thông tư "A"' };
    circular.content = { ...circular.content, domains: [{ number: 1, name: '<b>Miền</b>', competencies: [] }] };
    const html = circularPrintHtml(circular);
    const page = new DOMParser().parseFromString(html, 'text/html');

    expect(page.querySelector('script')).toBeNull();
    expect(page.querySelector('.title')?.textContent).toBe('<script>alert(1)</script> & "x"');
    expect(page.querySelectorAll('h2')[1]?.textContent).toBe('Miền 1. <b>Miền</b>');
    expect(html).toContain('Bản đang soạn, chưa xuất bản.');
    // The page footer is a CSS string: its quotes are escaped.
    expect(html).toContain('content: "Thông tư \\"A\\" · trang " counter(page)');
  });
});
