import type {
  PostAssessmentReport,
  ReportCriterion,
  ReportDomain,
  ReportFilter,
  ReportOption,
  ReportPerson,
  ReportProgressRow,
  ReportReason,
  ReportStage,
} from '@/services/assessment-grading.service';
import { domainShort } from '@/features/pulse-employee/components/domain-identity';
import { levelName } from './grading';
import type { Tone } from './post-assessment';

/*
 * Pure rules of the campaign report (spec §14, OW-51 tab "Báo cáo" / MG-17): what each chart draws and who is behind a
 * mark. The server computes every figure; these helpers only lay them out and pick the people a click opens, so the
 * page and the printout always say the same thing. Nothing here invents a value: a figure the server left out stays out.
 */

// ----- Labels --------------------------------------------------------------------------------

export const STAGE: Record<ReportStage, { label: string; tone: Tone }> = {
  ASSIGNED: { label: 'Chưa nộp', tone: 'neutral' },
  SUBMITTED: { label: 'Đã nộp', tone: 'info' },
  GRADED: { label: 'Đã chấm, chưa công bố', tone: 'info' },
  PASSED: { label: 'Đạt', tone: 'ok' },
  FAILED: { label: 'Chưa đạt', tone: 'bad' },
  NOT_SUBMITTED: { label: 'Không nộp', tone: 'bad' },
};

export const REASON: Record<ReportReason, { label: string; tone: Tone }> = {
  FAILED: { label: 'Chưa đạt', tone: 'bad' },
  BELOW_LEVEL: { label: 'Thiếu mức', tone: 'warn' },
  NOT_SUBMITTED: { label: 'Không nộp', tone: 'bad' },
  OVERDUE: { label: 'Quá hạn', tone: 'warn' },
};

/** The level scale of C2 / C6 (0 = not yet Basic … 3 = Advanced), short enough for an axis. */
export const LEVEL_TICKS = [
  { value: 0, label: 'Chưa đạt' },
  { value: 1, label: 'Cơ bản' },
  { value: 2, label: 'Trung cấp' },
  { value: 3, label: 'Nâng cao' },
] as const;
export const LEVEL_MAX = 3;

const number1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** An average level ("1,7") or a dash when nobody counted. */
export const formatAverage = (value: number | null | undefined) => (value == null ? '—' : number1.format(value));

/** A change in levels with its sign: "+0,4", "−0,3", "0". */
export function formatChange(value: number | null | undefined): string {
  if (value == null) return '—';
  const rounded = Math.round(value * 10) / 10;
  if (rounded === 0) return '0';
  return `${rounded > 0 ? '+' : '−'}${number1.format(Math.abs(rounded))}`;
}

/** "62%" (one decimal at most) or a dash. */
export const formatShare = (value: number | null | undefined) => (value == null ? '—' : `${number1.format(value)}%`);

/** Where a level sits on the 0–3 axis, in percent of its width. */
export const levelPosition = (level: number) => (Math.min(Math.max(level, 0), LEVEL_MAX) / LEVEL_MAX) * 100;

/** "TT02-3.2" → "3.2": the circular's prefix is the same on every criterion. */
export const shortCode = (code: string) => code.replace(/^TT\d+-/i, '');

// ----- C1: progress per task -------------------------------------------------------------------

/** The four nested steps of C1, each a share of "đã giao". */
export type ProgressStep = 'ASSIGNED' | 'SUBMITTED' | 'GRADED' | 'PASSED';

export const PROGRESS_STEPS: { key: ProgressStep; label: string }[] = [
  { key: 'ASSIGNED', label: 'Đã giao' },
  { key: 'SUBMITTED', label: 'Đã nộp' },
  { key: 'GRADED', label: 'Đã chấm' },
  { key: 'PASSED', label: 'Đạt' },
];

const REACHED: Record<ProgressStep, (stage: ReportStage) => boolean> = {
  ASSIGNED: () => true,
  SUBMITTED: (stage) => stage !== 'ASSIGNED' && stage !== 'NOT_SUBMITTED',
  GRADED: (stage) => stage === 'GRADED' || stage === 'PASSED' || stage === 'FAILED',
  PASSED: (stage) => stage === 'PASSED',
};

const STEP_COUNT: Record<ProgressStep, (row: ReportProgressRow) => number> = {
  ASSIGNED: (row) => row.assigned,
  SUBMITTED: (row) => row.submitted,
  GRADED: (row) => row.graded,
  PASSED: (row) => row.passed,
};

export interface ProgressBar {
  row: ReportProgressRow;
  /** Largest first: each step is drawn over the one before, from the same baseline. */
  steps: { key: ProgressStep; label: string; count: number; share: number }[];
}

/** C1: one bar per task, its nested steps as shares of the papers handed out ("Các trưởng phòng" first, as on OW-51). */
export function progressBars(report: PostAssessmentReport): ProgressBar[] {
  const rows = [...report.progress].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'MANAGERS' ? -1 : 1));
  return rows.map((row) => ({
    row,
    steps: PROGRESS_STEPS.map((step) => {
      const count = STEP_COUNT[step.key](row);
      return { ...step, count, share: row.assigned > 0 ? Math.min(count / row.assigned, 1) * 100 : 0 };
    }),
  }));
}

// ----- C2 / C6: levels per domain ---------------------------------------------------------------

/** The domains that have at least one person with a result after the assessment. */
export const domainsWithResults = (report: PostAssessmentReport) => report.domainLevels.filter((d) => d.people > 0);

/** C6: the people of a domain compared (after the course and after the assessment both known). */
export const comparedCount = (domain: ReportDomain) => domain.higher + domain.same + domain.lower;

export type LevelChange = 'HIGHER' | 'SAME' | 'LOWER';

export const CHANGE: Record<LevelChange, { label: string; field: 'higher' | 'same' | 'lower' }> = {
  HIGHER: { label: 'Cao hơn', field: 'higher' },
  SAME: { label: 'Bằng', field: 'same' },
  LOWER: { label: 'Thấp hơn', field: 'lower' },
};

/** C6 segments of a domain: shares of the people compared, in the order higher → same → lower. */
export function changeSegments(domain: ReportDomain) {
  const total = comparedCount(domain);
  return (Object.keys(CHANGE) as LevelChange[]).map((key) => {
    const count = domain[CHANGE[key].field];
    return { key, label: CHANGE[key].label, count, share: total > 0 ? (count / total) * 100 : 0 };
  });
}

// ----- C3: scores --------------------------------------------------------------------------------

/** A clean count axis for the histogram: 0 to a round top in ≤ 5 steps. */
export function countTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((f) => f * magnitude).find((s) => s >= raw) ?? 10 * magnitude);
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= top; value += step) ticks.push(value);
  return ticks;
}

/** 0–9 → 0, …, 90–100 → 9 (as the server's `BucketOf`). */
export const bucketOf = (score: number) => Math.min(Math.max(Math.floor(score / 10), 0), 9);

// ----- C4: criteria ------------------------------------------------------------------------------

/** C4 in the server's order (lowest average first); a criterion nobody was graded on comes last. */
export const criteriaRows = (report: PostAssessmentReport): ReportCriterion[] =>
  [...report.criteria].sort((a, b) => (a.graded > 0 ? 0 : 1) - (b.graded > 0 ? 0 : 1));

// ----- C5: people who need help --------------------------------------------------------------------

/** C5 in the server's order: most missing criteria first, then the lowest score. */
export function needsHelpPeople(report: PostAssessmentReport): ReportPerson[] {
  const byId = new Map(report.people.map((p) => [p.assignmentId, p]));
  return report.needsHelp.map((id) => byId.get(id)).filter((p): p is ReportPerson => Boolean(p));
}

/** "Dữ liệu 1.2: Cơ bản → cần Trung cấp" for each criterion a person is below. */
export function missingLines(person: ReportPerson, criteria: ReportCriterion[]): { text: string; title: string }[] {
  const byId = new Map(criteria.map((c) => [c.competencyId, c]));
  return person.criteria
    .filter((c) => c.achievedLevel != null && c.achievedLevel < c.targetLevel)
    .map((c) => {
      const criterion = byId.get(c.competencyId);
      const where = criterion ? `${domainShort(criterion.domainNumber, criterion.domainName)} ${shortCode(criterion.code)}` : 'Tiêu chí';
      return {
        text: `${where}: ${levelName(c.achievedLevel!)} → cần ${levelName(c.targetLevel)}`,
        title: criterion ? `${criterion.code} ${criterion.name}` : '',
      };
    });
}

// ----- Drill-down: who is behind a mark ----------------------------------------------------------

export type Drill =
  | { kind: 'step'; taskId: string; step: ProgressStep }
  | { kind: 'overdue'; taskId?: string }
  | { kind: 'domain'; categoryId: string }
  | { kind: 'change'; categoryId: string; change: LevelChange }
  | { kind: 'bucket'; index: number }
  | { kind: 'criterion'; competencyId: string }
  | { kind: 'person'; assignmentId: string };

const domainOf = (person: ReportPerson, categoryId: string) => person.domains.find((d) => d.categoryId === categoryId);

/** The people a mark stands for, as the chart counted them. */
export function drillPeople(report: PostAssessmentReport, drill: Drill): ReportPerson[] {
  const people = report.people;
  switch (drill.kind) {
    case 'step':
      return people.filter((p) => p.taskId === drill.taskId && REACHED[drill.step](p.stage));
    case 'overdue':
      return people.filter((p) => p.overdue && (!drill.taskId || p.taskId === drill.taskId));
    case 'domain':
      return people.filter((p) => p.hasResult && domainOf(p, drill.categoryId)?.afterAssessment != null);
    case 'change':
      return people.filter((p) => {
        const d = p.hasResult ? domainOf(p, drill.categoryId) : undefined;
        if (d?.afterAssessment == null || d.afterCourse == null) return false;
        const diff = d.afterAssessment - d.afterCourse;
        return drill.change === 'HIGHER' ? diff > 0 : drill.change === 'LOWER' ? diff < 0 : diff === 0;
      });
    case 'bucket':
      return people.filter((p) => p.hasResult && p.score != null && bucketOf(p.score) === drill.index);
    case 'criterion':
      return people.filter((p) => {
        const c = p.hasResult ? p.criteria.find((x) => x.competencyId === drill.competencyId) : undefined;
        return c?.achievedLevel != null && c.achievedLevel < c.targetLevel;
      });
    case 'person':
      return people.filter((p) => p.assignmentId === drill.assignmentId);
  }
}

/** The dialog title of a drill-down. */
export function drillTitle(report: PostAssessmentReport, drill: Drill): string {
  switch (drill.kind) {
    case 'step': {
      const task = report.progress.find((t) => t.taskId === drill.taskId);
      const step = PROGRESS_STEPS.find((s) => s.key === drill.step)!;
      return `${task?.title ?? 'Nhiệm vụ'} · ${step.label}`;
    }
    case 'overdue': {
      const task = drill.taskId ? report.progress.find((t) => t.taskId === drill.taskId) : undefined;
      return task ? `${task.title} · Quá hạn chưa nộp` : 'Quá hạn chưa nộp';
    }
    case 'domain':
      return `${domainName(report, drill.categoryId)} · Mức theo từng người`;
    case 'change':
      return `${domainName(report, drill.categoryId)} · Sau đánh giá ${CHANGE[drill.change].label.toLowerCase()} sau khóa`;
    case 'bucket': {
      const bucket = report.scores[drill.index];
      return `Điểm ${bucket ? `${bucket.from}–${bucket.to}` : ''}%`;
    }
    case 'criterion': {
      const c = report.criteria.find((x) => x.competencyId === drill.competencyId);
      return c ? `${shortCode(c.code)} ${c.name} · Chưa đạt mức` : 'Chưa đạt mức';
    }
    case 'person':
      return report.people.find((p) => p.assignmentId === drill.assignmentId)?.fullName ?? 'Người làm bài';
  }
}

function domainName(report: PostAssessmentReport, categoryId: string): string {
  const d = report.domainLevels.find((x) => x.categoryId === categoryId) ?? report.domains.find((x) => x.id === categoryId);
  if (!d) return 'Lĩnh vực';
  const number = 'number' in d ? d.number ?? 0 : 0;
  return domainShort(number, d.name);
}

// ----- Filters ----------------------------------------------------------------------------------

/** Options seen so far, so a filter keeps its choices once another filter narrows the report. */
export function mergeOptions(previous: ReportOption[], next: ReportOption[]): ReportOption[] {
  const byId = new Map(previous.map((o) => [o.id, o]));
  for (const option of next) byId.set(option.id, option);
  return [...byId.values()].sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || a.name.localeCompare(b.name, 'vi'));
}

export const hasFilter = (filter: ReportFilter) =>
  Boolean(filter.departmentId || filter.positionId || filter.categoryId || filter.includeUnpublished);

/** "Bộ phận Sale · Vị trí Kế toán · Gồm kết quả chưa công bố", or "Không lọc" (printout, screen readers). */
export function filterSummary(report: PostAssessmentReport): string {
  const name = (options: ReportOption[], id?: string | null) => (id ? options.find((o) => o.id === id)?.name : undefined);
  const parts = [
    name(report.departments, report.departmentId) && `Bộ phận ${name(report.departments, report.departmentId)}`,
    name(report.positions, report.positionId) && `Vị trí ${name(report.positions, report.positionId)}`,
    name(report.domains, report.categoryId) && `Lĩnh vực ${name(report.domains, report.categoryId)}`,
    report.includeUnpublished && 'Gồm kết quả chưa công bố',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Không lọc';
}

/** "19/12/2026 10:32" in Vietnam time. */
export function formatStamp(instant: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

/** Share of the people with a result who passed, or null before anyone has one. */
export const passShare = (report: PostAssessmentReport) =>
  report.withResult > 0 ? (report.passed / report.withResult) * 100 : null;
