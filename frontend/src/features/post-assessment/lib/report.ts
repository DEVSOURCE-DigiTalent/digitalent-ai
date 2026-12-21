import type {
  PostAssessmentReport,
  ReportFilter,
  ReportOption,
  ReportPerson,
  ReportProgressRow,
  ReportReason,
  ReportStage,
} from '@/services/assessment-grading.service';
import type { Tone } from './post-assessment';

/*
 * Pure rules of the campaign report (spec §14 + §22, OW-51 tab "Báo cáo" / MG-17): what each chart draws and who is behind a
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
  NOT_SUBMITTED: { label: 'Không nộp', tone: 'bad' },
  OVERDUE: { label: 'Quá hạn', tone: 'warn' },
};

const number1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

/** "62%" (one decimal at most) or a dash. */
export const formatShare = (value: number | null | undefined) => (value == null ? '—' : `${number1.format(value)}%`);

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

// ----- C5: people who need help --------------------------------------------------------------------

/** C5 in the server's order: not passed first, then not handed in, then late. */
export function needsHelpPeople(report: PostAssessmentReport): ReportPerson[] {
  const byId = new Map(report.people.map((p) => [p.assignmentId, p]));
  return report.needsHelp.map((id) => byId.get(id)).filter((p): p is ReportPerson => Boolean(p));
}

// ----- Drill-down: who is behind a mark ----------------------------------------------------------

export type Drill =
  | { kind: 'step'; taskId: string; step: ProgressStep }
  | { kind: 'overdue'; taskId?: string }
  | { kind: 'person'; assignmentId: string };

/** The people a mark stands for, as the chart counted them. */
export function drillPeople(report: PostAssessmentReport, drill: Drill): ReportPerson[] {
  const people = report.people;
  switch (drill.kind) {
    case 'step':
      return people.filter((p) => p.taskId === drill.taskId && REACHED[drill.step](p.stage));
    case 'overdue':
      return people.filter((p) => p.overdue && (!drill.taskId || p.taskId === drill.taskId));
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
    case 'person':
      return report.people.find((p) => p.assignmentId === drill.assignmentId)?.fullName ?? 'Người làm bài';
  }
}

// ----- Filters ----------------------------------------------------------------------------------

/** Options seen so far, so a filter keeps its choices once another filter narrows the report. */
export function mergeOptions(previous: ReportOption[], next: ReportOption[]): ReportOption[] {
  const byId = new Map(previous.map((o) => [o.id, o]));
  for (const option of next) byId.set(option.id, option);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

export const hasFilter = (filter: ReportFilter) =>
  Boolean(filter.departmentId || filter.positionId || filter.includeUnpublished);

/** "Bộ phận Sale · Vị trí Kế toán · Gồm kết quả chưa công bố", or "Không lọc" (printout, screen readers). */
export function filterSummary(report: PostAssessmentReport): string {
  const name = (options: ReportOption[], id?: string | null) => (id ? options.find((o) => o.id === id)?.name : undefined);
  const parts = [
    name(report.departments, report.departmentId) && `Bộ phận ${name(report.departments, report.departmentId)}`,
    name(report.positions, report.positionId) && `Vị trí ${name(report.positions, report.positionId)}`,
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
