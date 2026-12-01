import type { CircularDetail } from '@/services/platform-circulars.service';
import { COURSE_LEVELS, COURSE_LEVEL_NAMES, circularFileName, levelBacs } from './circulars';

/**
 * A circular as a page to print or save as PDF (PA-19 "Tải xuống → PDF"): the same layout as the Word file the server
 * writes — A4, Times New Roman, the identity, the course levels and their bậc, then domains, competencies, levels and
 * requirements — with page numbers where the browser supports page margin boxes.
 */
export type PrintableCircular = Pick<CircularDetail,
  'name' | 'documentNumber' | 'title' | 'issuer' | 'issuedOn' | 'effectiveOn' | 'basedOnName' | 'changeNote' | 'status' | 'revision' | 'content'>;

const escapeHtml = (text: string | null | undefined) =>
  (text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Text with line breaks kept. */
const lines = (text: string | null | undefined) => escapeHtml(text?.trim()).replace(/\r?\n/g, '<br>');

/** A CSS string (page footer): quotes and backslashes escaped, no line breaks. */
const cssString = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ')}"`;

const day = (value: string | null | undefined) => {
  const [y, m, d] = (value ?? '').slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
};

export function circularPrintHtml(c: PrintableCircular, exportedAt = new Date()): string {
  const meta = [
    c.issuer,
    c.issuedOn ? `ban hành ngày ${day(c.issuedOn)}` : null,
    c.effectiveOn ? `hiệu lực từ ngày ${day(c.effectiveOn)}` : null,
  ].filter(Boolean).join(' · ');
  const exported = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(exportedAt);

  const levels = COURSE_LEVELS.map((level) => {
    const bacs = levelBacs(c.content, level);
    return `<tr><td>${COURSE_LEVEL_NAMES[level]}</td><td>${bacs.length ? `Bậc ${bacs.join(', ')}` : 'Chưa gắn'}</td></tr>`;
  }).join('');

  const domains = [...c.content.domains].sort((a, b) => a.number - b.number).map((domain) => {
    const competencies = domain.competencies.map((competency) => {
      const steps = [...competency.levels].sort((a, b) => a.bac - b.bac).map((level) => {
        const outcomes = level.outcomes.filter((o) => o.trim()).map((o) => `<li>${escapeHtml(o.trim())}</li>`).join('');
        return `<section class="level">
<h4>Bậc ${level.bac}${level.tier.trim() ? ` · ${escapeHtml(level.tier.trim())}` : ''}</h4>
${level.context.trim() ? `<p class="context">${lines(level.context)}</p>` : ''}
${outcomes ? `<ul>${outcomes}</ul>` : ''}
</section>`;
      }).join('');
      return `<section class="competency">
<h3>${escapeHtml(competency.code)}. ${escapeHtml(competency.name)}</h3>
${competency.description.trim() ? `<p>${lines(competency.description)}</p>` : ''}
${steps}
</section>`;
    }).join('');
    return `<section class="domain">
<h2>Miền ${domain.number}. ${escapeHtml(domain.name)}</h2>
${domain.overview?.trim() ? `<p>${lines(domain.overview)}</p>` : ''}
${domain.description?.trim() ? `<p>${lines(domain.description)}</p>` : ''}
${competencies}
</section>`;
  }).join('');

  const footer = `${c.name} · trang `;
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<title>${escapeHtml(circularFileName(c.documentNumber, ''))}</title>
<style>
@page {
  size: A4;
  margin: 20mm 20mm 22mm 30mm;
  @bottom-center { content: ${cssString(footer)} counter(page) "/" counter(pages); font: 9pt "Times New Roman", Times, serif; color: #64748b; }
}
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: #0f172a; font: 13pt/1.45 "Times New Roman", Times, serif; }
h1 { margin: 0 0 4pt; color: #156c70; font-size: 16pt; text-align: center; letter-spacing: .02em; }
.title { margin: 0 0 4pt; font-size: 14pt; font-weight: 700; text-align: center; }
.meta { margin: 0 0 14pt; color: #475569; font-size: 12pt; font-style: italic; text-align: center; }
h2 { margin: 18pt 0 6pt; color: #156c70; font-size: 14pt; break-after: avoid; }
h3 { margin: 12pt 0 4pt; font-size: 13pt; break-after: avoid; }
h4 { margin: 8pt 0 2pt; color: #334155; font-size: 13pt; font-style: italic; break-after: avoid; }
p { margin: 0 0 6pt; text-align: justify; }
.context { font-style: italic; }
ul { margin: 0 0 6pt; padding-left: 18pt; }
li { margin: 0 0 2pt; break-inside: avoid; }
table { width: 100%; margin: 4pt 0 8pt; border-collapse: collapse; }
th, td { padding: 4pt 6pt; border: 1px solid #a9d9d0; text-align: left; }
th { background: #e3f3ef; }
.end { margin-top: 18pt; color: #64748b; font-size: 10pt; text-align: center; }
</style>
</head>
<body>
<h1>${escapeHtml(c.name.toLocaleUpperCase('vi-VN'))}</h1>
<p class="title">${escapeHtml(c.title)}</p>
${meta ? `<p class="meta">${escapeHtml(meta)}</p>` : ''}
${c.status === 'DRAFT' ? '<p class="meta">Bản đang soạn, chưa xuất bản.</p>' : ''}
${c.basedOnName ? `<p class="context">Sửa đổi, bổ sung ${escapeHtml(c.basedOnName)}.</p>` : ''}
${c.changeNote?.trim() ? `<p>${lines(c.changeNote)}</p>` : ''}
<h2>Mức khóa học của DigiTalent</h2>
<p>Mỗi mức khóa học dạy các bậc sau của thông tư; Trợ lý soạn nội dung chỉ dùng yêu cầu của các bậc này.</p>
<table><thead><tr><th>Mức khóa học</th><th>Bậc của thông tư</th></tr></thead><tbody>${levels}</tbody></table>
${c.content.note?.trim() ? `<p class="context">${lines(c.content.note)}</p>` : ''}
${domains}
<p class="end">${escapeHtml(c.name)} · xuất từ DigiTalent AI ngày ${exported} · sửa lần ${c.revision}</p>
</body>
</html>`;
}
