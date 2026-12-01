import type {
  CircularCompetency,
  CircularContent,
  CircularDetail,
  CircularInfo,
  CircularProblem,
} from '@/services/platform-circulars.service';

/**
 * Rules of the circulars the course builder's AI uses (schema v3.14) — mirror of backend
 * Application/UseCases/Platform/Circulars/CircularRules.cs, so the editor lists what is wrong or missing while typing;
 * the server checks again on save. Also the JSON file read and written by "Nhập file" / "Tải file".
 */

/** DigiTalent's course levels (F, I, A): each covers some bậc of the circular. */
export const COURSE_LEVELS = [1, 2, 3] as const;
export const COURSE_LEVEL_NAMES: Record<number, string> = { 1: 'Cơ bản', 2: 'Trung cấp', 3: 'Nâng cao' };

/** The 18 standard courses are M1 … M6. */
export const STANDARD_DOMAINS = 6;
export const MAX_DOMAINS = 12;
export const MAX_COMPETENCIES = 30;
export const MAX_BAC = 12;
export const MAX_OUTCOMES = 30;

const CODE = /^(\d{1,2})\.(\d{1,2})$/;

/** "Thông tư 02/2025/TT-BGDĐT" from "02/2025/TT-BGDĐT". */
export function circularName(documentNumber: string): string {
  const number = documentNumber.trim();
  return /^thông tư/i.test(number) ? number : `Thông tư ${number}`;
}

/** A new framework: the three course levels on the bậc of Circular 02 (1–2, 3–4, 5–6), no domain. */
export function emptyContent(): CircularContent {
  return {
    systemLevels: Object.fromEntries(COURSE_LEVELS.map((l) => [String(l), { name: COURSE_LEVEL_NAMES[l], bac: [l * 2 - 1, l * 2] }])),
    note: null,
    domains: [],
  };
}

/** The bậc of a course level, in order. */
export function levelBacs(content: CircularContent, level: number): number[] {
  return [...new Set(content.systemLevels[String(level)]?.bac ?? [])].sort((a, b) => a - b);
}

/** Every bậc some course level covers: each competency needs requirements there. */
export function mappedBacs(content: CircularContent): number[] {
  return [...new Set(COURSE_LEVELS.flatMap((l) => levelBacs(content, l)))].filter((b) => b >= 1 && b <= MAX_BAC).sort((a, b) => a - b);
}

/** "3–4" for consecutive bậc, "3, 5" otherwise. */
export function bacLabel(bacs: number[]): string {
  if (bacs.length === 0) return '';
  if (bacs.length > 1 && bacs[bacs.length - 1] - bacs[0] === bacs.length - 1) return `${bacs[0]}–${bacs[bacs.length - 1]}`;
  return bacs.join(', ');
}

export function circularCounts(content: CircularContent) {
  const competencies = content.domains.flatMap((d) => d.competencies);
  return {
    domains: content.domains.length,
    competencies: competencies.length,
    outcomes: competencies.reduce((sum, c) => sum + c.levels.reduce((s, l) => s + l.outcomes.filter((o) => o.trim()).length, 0), 0),
  };
}

/** The next free code of a domain: 2.1, 2.2… */
export function nextCompetencyCode(content: CircularContent, domain: number): string {
  const used = content.domains.flatMap((d) => d.competencies).map((c) => CODE.exec(c.code)).filter((m) => m && Number(m[1]) === domain).map((m) => Number(m![2]));
  return `${domain}.${used.length ? Math.max(...used) + 1 : 1}`;
}

/** A competency with a level for every bậc the course levels cover, ready to be filled. */
export function newCompetency(content: CircularContent, domain: number): CircularCompetency {
  return {
    code: nextCompetencyCode(content, domain),
    name: '',
    description: '',
    levels: mappedBacs(content).map((bac) => newLevel(content, bac)),
  };
}

/** A new level, worded like the other competencies of the circular at that bậc. */
export function newLevel(content: CircularContent, bac: number) {
  return { bac, tier: tierOf(content, bac), context: contextOf(content, bac), outcomes: [] as string[] };
}

/** The value most competencies of the circular use at a bậc (their tier, their context sentence). */
function commonAt(content: CircularContent, bac: number, pick: (level: { tier: string; context: string }) => string): string {
  const counts = new Map<string, number>();
  for (const level of content.domains.flatMap((d) => d.competencies.flatMap((c) => c.levels))) {
    const value = level.bac === bac ? pick(level).trim() : '';
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

/** The tier of a bậc: as the circular names it elsewhere, else the course level it belongs to. */
export function tierOf(content: CircularContent, bac: number): string {
  const level = COURSE_LEVELS.find((l) => levelBacs(content, l).includes(bac));
  return commonAt(content, bac, (l) => l.tier) || (level ? COURSE_LEVEL_NAMES[level] : '');
}

/** "Ở trình độ cơ bản và có hướng dẫn, người học có thể:" — the context sentence the circular uses at a bậc. */
export function contextOf(content: CircularContent, bac: number): string {
  return commonAt(content, bac, (l) => l.context);
}

/** What is wrong (ERROR: no save), missing (GAP: no publishing) or worth knowing (WARNING), as the server says it. */
export function circularProblems(content: CircularContent): CircularProblem[] {
  const problems: CircularProblem[] = [];
  const add = (severity: CircularProblem['severity'], message: string, domain?: number, competency?: string, bac?: number) =>
    problems.push({ severity, message, domain: domain ?? null, competency: competency ?? null, bac: bac ?? null });

  for (const key of Object.keys(content.systemLevels)) {
    if (!COURSE_LEVELS.includes(Number(key) as 1 | 2 | 3)) add('ERROR', `Mức khóa học "${key}" không có: chỉ có 1 Cơ bản, 2 Trung cấp, 3 Nâng cao.`);
  }
  for (const level of COURSE_LEVELS) {
    const bacs = content.systemLevels[String(level)]?.bac ?? [];
    for (const bac of bacs.filter((b) => b < 1 || b > MAX_BAC)) add('ERROR', `Mức ${COURSE_LEVEL_NAMES[level]}: bậc ${bac} nằm ngoài 1–${MAX_BAC}.`);
    if (bacs.length === 0) add('GAP', `Mức ${COURSE_LEVEL_NAMES[level]} chưa gắn bậc nào của thông tư.`);
  }
  const mapped = mappedBacs(content);

  if (content.domains.length === 0) add('GAP', 'Thông tư chưa có miền năng lực nào.');
  if (content.domains.length > MAX_DOMAINS) add('ERROR', `Tối đa ${MAX_DOMAINS} miền năng lực.`);
  const numbers = content.domains.map((d) => d.number);
  for (const n of new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i))) add('ERROR', `Có hai miền cùng số ${n}.`, n);
  const codes = content.domains.flatMap((d) => d.competencies.map((c) => c.code.trim())).filter(Boolean);
  for (const code of new Set(codes.filter((c, i) => codes.indexOf(c) !== i))) add('ERROR', `Có hai năng lực cùng mã ${code}.`, undefined, code);

  for (const domain of content.domains) {
    const n = domain.number;
    if (n < 1 || n > MAX_DOMAINS) add('ERROR', `Số miền phải từ 1 đến ${MAX_DOMAINS}.`, n);
    if (!domain.name.trim()) add('GAP', `Miền ${n} chưa có tên.`, n);
    if (domain.competencies.length === 0) add('GAP', `Miền ${n} chưa có năng lực thành phần nào.`, n);
    if (domain.competencies.length > MAX_COMPETENCIES) add('ERROR', `Miền ${n} có quá ${MAX_COMPETENCIES} năng lực.`, n);
    for (const competency of domain.competencies) {
      const code = competency.code.trim();
      const match = CODE.exec(code);
      if (!match) add('ERROR', `Mã năng lực "${code}" phải có dạng ${n}.1, ${n}.2…`, n, code);
      else if (Number(match[1]) !== n) add('ERROR', `Năng lực ${code} nằm trong miền ${n} nên mã phải bắt đầu bằng ${n}.`, n, code);
      if (!competency.name.trim()) add('GAP', `Năng lực ${code} chưa có tên.`, n, code);
      const bacs = competency.levels.map((l) => l.bac);
      for (const bac of new Set(bacs.filter((b, i) => bacs.indexOf(b) !== i))) add('ERROR', `Năng lực ${code} có hai mô tả cho bậc ${bac}.`, n, code, bac);
      for (const level of competency.levels) {
        if (level.bac < 1 || level.bac > MAX_BAC) add('ERROR', `Năng lực ${code}: bậc ${level.bac} nằm ngoài 1–${MAX_BAC}.`, n, code, level.bac);
        if (level.outcomes.filter((o) => o.trim()).length > MAX_OUTCOMES) add('ERROR', `Năng lực ${code}, bậc ${level.bac}: tối đa ${MAX_OUTCOMES} yêu cầu.`, n, code, level.bac);
      }
      for (const bac of mapped) {
        const level = competency.levels.find((l) => l.bac === bac);
        if (!level || !level.outcomes.some((o) => o.trim())) add('GAP', `Năng lực ${code} chưa có yêu cầu cần đạt ở bậc ${bac}.`, n, code, bac);
      }
    }
  }

  const missing = Array.from({ length: STANDARD_DOMAINS }, (_, i) => i + 1).filter((d) => !numbers.includes(d));
  if (content.domains.length > 0 && missing.length > 0) {
    add('WARNING', `Chưa có miền ${missing.join(', ')}: các khóa ${missing.map((d) => `M${d}`).join(', ')} sẽ không gợi ý, kiểm tra được theo thông tư này.`);
  }
  return problems;
}

/** "chưa có yêu cầu cần đạt ở bậc N" — one per bậc, said once for a competency in the editor. */
export const isMissingOutcomes = (p: CircularProblem) => p.severity === 'GAP' && p.bac != null && p.message.includes('chưa có yêu cầu cần đạt');

/** The problems of one competency as the editor lists them: the missing requirements gathered in one line. */
export function competencyNotes(problems: CircularProblem[]): { severity: CircularProblem['severity']; message: string }[] {
  const missing = problems.filter(isMissingOutcomes).map((p) => p.bac!).sort((a, b) => a - b);
  const notes = problems.filter((p) => !isMissingOutcomes(p)).map((p) => ({ severity: p.severity, message: p.message }));
  if (missing.length) notes.push({ severity: 'GAP', message: `Chưa có yêu cầu cần đạt ở bậc ${missing.join(', ')}.` });
  return notes;
}

/** Requirements typed one per line → the list (empty lines dropped). */
export function outcomesFromText(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

// ── JSON file ─────────────────────────────────────────────────────────────────────────────────────

/** "thong-tu-02-2025-tt-bgddt.json" (or .docx, .pdf): no accents, like the server names the Word file. */
export function circularFileName(documentNumber: string, extension = '.json'): string {
  const slug = circularName(documentNumber)
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${slug || 'thong-tu'}${extension}`;
}

/** The file "Tải file JSON" saves: the circular's identity + its framework (read back by {@link parseCircularFile}). */
export function circularFile(circular: Pick<CircularDetail, 'documentNumber' | 'title' | 'issuer' | 'issuedOn' | 'effectiveOn' | 'changeNote' | 'content'>): string {
  return JSON.stringify({
    documentNumber: circular.documentNumber,
    title: circular.title,
    issuer: circular.issuer,
    issuedOn: circular.issuedOn,
    effectiveOn: circular.effectiveOn,
    changeNote: circular.changeNote,
    ...circular.content,
  }, null, 2);
}

export class CircularFileError extends Error {}

/**
 * A JSON file → identity (when the file has it) + framework. Accepts the file written by {@link circularFile} and the
 * file the backend shipped before v3.14 (`source` instead of the identity).
 */
export function parseCircularFile(text: string): { info: Partial<CircularInfo>; content: CircularContent } {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new CircularFileError('File không phải JSON hợp lệ.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new CircularFileError('File JSON phải là một đối tượng { … }.');
  const file = data as Record<string, unknown>;
  if (!Array.isArray(file.domains)) throw new CircularFileError('File chưa có danh sách miền năng lực ("domains").');

  const text_ = (value: unknown) => (typeof value === 'string' ? value : '');
  const content: CircularContent = {
    systemLevels: typeof file.systemLevels === 'object' && file.systemLevels && !Array.isArray(file.systemLevels)
      ? Object.fromEntries(Object.entries(file.systemLevels as Record<string, { name?: unknown; bac?: unknown }>).map(([key, value]) => [
        key,
        { name: text_(value?.name) || COURSE_LEVEL_NAMES[Number(key)] || '', bac: Array.isArray(value?.bac) ? value.bac.map(Number).filter(Number.isFinite) : [] },
      ]))
      : emptyContent().systemLevels,
    note: text_(file.note) || null,
    domains: (file.domains as Record<string, unknown>[]).map((d) => ({
      number: Number(d?.number),
      name: text_(d?.name),
      overview: text_(d?.overview) || null,
      description: text_(d?.description) || null,
      competencies: (Array.isArray(d?.competencies) ? d.competencies as Record<string, unknown>[] : []).map((c) => ({
        code: text_(c?.code),
        name: text_(c?.name),
        description: text_(c?.description),
        levels: (Array.isArray(c?.levels) ? c.levels as Record<string, unknown>[] : []).map((l) => ({
          bac: Number(l?.bac),
          tier: text_(l?.tier),
          context: text_(l?.context),
          outcomes: Array.isArray(l?.outcomes) ? (l.outcomes as unknown[]).map(text_).map((o) => o.trim()).filter(Boolean) : [],
        })),
      })),
    })),
  };

  const info: Partial<CircularInfo> = {};
  if (text_(file.documentNumber)) info.documentNumber = text_(file.documentNumber).trim();
  if (text_(file.title)) info.title = text_(file.title).trim();
  if (text_(file.issuer)) info.issuer = text_(file.issuer).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text_(file.issuedOn))) info.issuedOn = text_(file.issuedOn);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text_(file.effectiveOn))) info.effectiveOn = text_(file.effectiveOn);
  if (text_(file.changeNote)) info.changeNote = text_(file.changeNote).trim();
  // The file shipped before v3.14: "Thông tư 02/2025/TT-BGDĐT ngày … – Khung năng lực số…"
  const source = text_(file.source);
  if (source && !info.documentNumber) {
    const number = /(\d{1,3}\/\d{4}\/[A-ZĐ0-9-]+)/u.exec(source)?.[1];
    if (number) info.documentNumber = number;
    const title = source.split(/\s[–-]\s/)[1]?.replace(/\s*\(.*\)\s*$/, '').trim();
    if (title && !info.title) info.title = title;
  }
  return { info, content };
}
