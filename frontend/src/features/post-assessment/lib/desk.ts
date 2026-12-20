import type { Assignment } from '@/services/assessment-paper.service';
import type { CampaignStatus, TaskDetail, TaskSummary } from '@/services/post-assessment.service';
import { gradeState } from './grading';
import { isPending, vietnamDay } from './paper';
import { addDays, daysBetween, formatDay, todayInVietnam, type Tone } from './post-assessment';
import { nextDue, stageCounts, type DueStep, type Schedule, type Stage } from './relay';
import { flowOf } from './task-flow';

/**
 * "Bàn điều phối" (redesign 2026-12-20): the owner's and the heads' pages read the same three pictures — the campaign's
 * three phases, the people from eligible to published, and one row per department or person with its state in words.
 * Pure rules, no React; `__tests__/desk-lib.test.ts` covers them.
 */

// ----- Phases --------------------------------------------------------------------------------------------------------

export interface PhaseSegment {
  label: 'Giao bài' | 'Làm bài' | 'Chấm';
  /** First and last day of the phase (both included). */
  from: string;
  to: string;
  days: number;
  state: 'done' | 'current' | 'todo';
  /** Share of the phase behind today, 0..1 (today counted at its middle). */
  fill: number;
}

/** The three phases between the campaign's four dates: giving the paper, doing it, grading it. */
export function phaseSegments(s: Schedule, today: string = todayInVietnam()): PhaseSegment[] {
  const spans: [PhaseSegment['label'], string, string][] = [
    ['Giao bài', s.startDate, s.assignDueDate],
    ['Làm bài', addDays(s.assignDueDate, 1), s.submitDueDate],
    ['Chấm', addDays(s.submitDueDate, 1), s.reviewDueDate],
  ];
  return spans.map(([label, from, to]) => {
    const days = Math.max(1, daysBetween(from, to) + 1);
    const state = today > to ? 'done' : today >= from ? 'current' : 'todo';
    const fill = state === 'done' ? 1 : state === 'todo' ? 0 : Math.min(1, Math.max(0, (daysBetween(from, today) + 0.5) / days));
    return { label, from, to, days, state, fill };
  });
}

/** The phase today is in: -1 before the start, 0..2 the phases, 3 once the grading day is over. */
export function phaseNow(s: Schedule, today: string = todayInVietnam()): number {
  if (today < s.startDate) return -1;
  if (today <= s.assignDueDate) return 0;
  if (today <= s.submitDueDate) return 1;
  if (today <= s.reviewDueDate) return 2;
  return 3;
}

/**
 * The date that matters on a task page: the campaign's next deadline, except that once nobody is left to give a paper the
 * assign due date no longer concerns the task — the hand-in date does.
 */
export function taskDue(s: Schedule, stillToAssign: boolean, today: string = todayInVietnam()): DueStep | null {
  const due = nextDue(s, today);
  if (!due || stillToAssign || due.day !== s.assignDueDate) return due;
  const daysLeft = daysBetween(today, s.submitDueDate);
  return { label: 'Hạn nộp bài', day: s.submitDueDate, daysLeft, elapsed: 0, soon: daysLeft <= 2 };
}

// ----- People --------------------------------------------------------------------------------------------------------

type Counted = Pick<TaskSummary, 'status' | 'eligibleCount' | 'assignedCount' | 'submittedCount' | 'gradedCount'>;

/** Where everybody of several tasks is (skipped and cancelled tasks assess nobody). */
export function sumStages(tasks: Counted[]): Record<Stage, number> {
  const total: Record<Stage, number> = { waiting: 0, working: 0, submitted: 0, graded: 0, published: 0 };
  for (const task of tasks) {
    if (task.status === 'SKIPPED' || task.status === 'CANCELLED') continue;
    const counts = stageCounts(task);
    (Object.keys(total) as Stage[]).forEach((key) => { total[key] += counts[key]; });
  }
  return total;
}

export interface Funnel {
  eligible: number;
  assigned: number;
  submitted: number;
  graded: number;
  published: number;
}

/** The same people counted step by step: everybody handed in was handed a paper, everybody graded handed in… */
export function funnelOf(stages: Record<Stage, number>): Funnel {
  const published = stages.published;
  const graded = published + stages.graded;
  const submitted = graded + stages.submitted;
  const assigned = submitted + stages.working;
  return { eligible: assigned + stages.waiting, assigned, submitted, graded, published };
}

export const FUNNEL_STEPS: { key: keyof Funnel; label: string; stage?: Exclude<Stage, 'waiting'> }[] = [
  { key: 'eligible', label: 'Đủ điều kiện' },
  { key: 'assigned', label: 'Đã giao bài', stage: 'working' },
  { key: 'submitted', label: 'Đã nộp', stage: 'submitted' },
  { key: 'graded', label: 'Đã chấm', stage: 'graded' },
  { key: 'published', label: 'Đã công bố', stage: 'published' },
];

/** "40%" of the people eligible; nothing when nobody is. */
export const shareOf = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '');

// ----- A task in words (OW-51 rows, MG-15) ----------------------------------------------------------------------------

export interface TaskState {
  label: string;
  tone: Tone;
  /** A second short line: the due date or a count. */
  detail?: string;
}

/** Nobody to assess and no paper out: the task waits for people to finish their courses, nobody has anything to do. */
export const isEmptyTask = (task: Pick<TaskSummary, 'status' | 'eligibleCount' | 'assignedCount'>) =>
  (task.status === 'OPEN' || task.status === 'WAITING') && task.eligibleCount === 0 && task.assignedCount === 0;

/**
 * What a task is doing, said the way the owner asks it: "Chưa giao bài", "Đang làm bài", "Chờ chấm 2 bài", "Chờ công bố".
 * Warning colours only when they mean something: the assign due date passed, or two days away with nobody given a paper.
 */
export function taskStateOf(
  task: Counted & Pick<TaskSummary, 'flags'>,
  assignDueDate: string,
  today: string = todayInVietnam(),
): TaskState {
  switch (task.status) {
    case 'CANCELLED': return { label: 'Đã thu hồi', tone: 'neutral' };
    case 'SKIPPED': return { label: 'Không giao bài', tone: 'neutral' };
    case 'WAITING': return { label: 'Chờ ngày mở', tone: 'info' };
    case 'PUBLISHED': return { label: 'Đã công bố', tone: 'ok' };
    default: break;
  }
  if (isEmptyTask(task)) return { label: 'Chưa ai đủ điều kiện', tone: 'neutral' };
  const counts = stageCounts(task);
  if (task.status === 'OPEN') {
    if (task.flags.includes('ASSIGN_OVERDUE')) return { label: 'Quá hạn giao bài', tone: 'bad', detail: `Hạn ${formatDay(assignDueDate)}` };
    const left = daysBetween(today, assignDueDate);
    if (left < 0) return { label: 'Đã hết hạn giao bài', tone: 'neutral' };
    // the due date is the same for every task of the campaign: said on the row only when it presses
    if (left > 2) return { label: 'Chưa giao bài', tone: 'neutral' };
    return { label: 'Chưa giao bài', tone: 'warn', detail: left === 0 ? 'Hạn giao bài hôm nay' : `Còn ${left} ngày để giao bài` };
  }
  const assigned = counts.working + counts.submitted + counts.graded;
  if (counts.submitted > 0) return { label: `Chờ chấm ${counts.submitted} bài`, tone: 'info', detail: `${assigned - counts.working}/${assigned} đã nộp` };
  if (counts.working > 0) return { label: 'Đang làm bài', tone: 'neutral', detail: `${assigned - counts.working}/${assigned} đã nộp` };
  if (counts.graded > 0) return { label: 'Chờ công bố', tone: 'ok', detail: `${counts.graded} bài đã chấm` };
  return { label: 'Đã giao bài', tone: 'neutral' };
}

/** The owner's own work on a campaign page: "Các trưởng phòng", or a department taken over. */
export const ownerRuns = (task: Pick<TaskSummary, 'kind' | 'handledByOwner' | 'handler'>) =>
  task.kind === 'MANAGERS' || task.handledByOwner || task.handler.kind === 'OWNER';

export type RowGroup = 'MINE' | 'NO_HEAD' | 'HEAD' | 'EMPTY';

export const ROW_GROUPS: { group: RowGroup; title: string }[] = [
  { group: 'MINE', title: 'Việc của bạn' },
  { group: 'NO_HEAD', title: 'Chưa có người nhận' },
  { group: 'HEAD', title: 'Trưởng phòng phụ trách' },
  { group: 'EMPTY', title: 'Chưa ai đủ điều kiện' },
];

/** Which block of OW-51 a task sits in: the owner's own work, nobody to take it, a head's, or nothing to do yet. */
export function rowGroupOf(task: Pick<TaskSummary, 'kind' | 'handledByOwner' | 'handler' | 'status' | 'eligibleCount' | 'assignedCount'>): RowGroup {
  if (isEmptyTask(task) && task.kind === 'DEPARTMENT' && !task.handledByOwner) return 'EMPTY';
  if (ownerRuns(task)) return 'MINE';
  return task.handler.kind === 'MANAGER' ? 'HEAD' : 'NO_HEAD';
}

export function rowGroups<T extends Parameters<typeof rowGroupOf>[0]>(tasks: T[]): { group: RowGroup; title: string; tasks: T[] }[] {
  return ROW_GROUPS
    .map((g) => ({ ...g, tasks: tasks.filter((t) => rowGroupOf(t) === g.group) }))
    .filter((g) => g.tasks.length > 0);
}

// ----- People of a task (OW-52 / MG-17) ---------------------------------------------------------------------------

/** One person's paper in words, for the people table (its dates sit in their own column): late, reopened, to grade, graded. */
export function paperStateOf(a: Assignment): { label: string; tone: Tone } {
  if (isPending(a.status)) {
    if (a.overdue) return { label: 'Quá hạn nộp', tone: 'bad' };
    if (a.reopened) return { label: 'Đã gia hạn', tone: 'warn' };
    return a.status === 'IN_PROGRESS' ? { label: 'Đang làm', tone: 'info' } : { label: 'Chưa mở bài', tone: 'neutral' };
  }
  if (a.status === 'EXPIRED') return { label: 'Không nộp', tone: 'neutral' };
  if (a.status === 'PASSED') return { label: 'Đạt', tone: 'ok' };
  if (a.status === 'FAILED') return { label: 'Chưa đạt', tone: 'neutral' };
  if (a.status === 'GRADED') return { label: a.verdict === 'PASSED' ? 'Đạt · chưa công bố' : 'Chưa đạt · chưa công bố', tone: a.verdict === 'PASSED' ? 'ok' : 'neutral' };
  if (a.status === 'SUBMITTED' && !a.evaluationStatus && !a.reviewerName) return { label: 'Chờ chấm', tone: 'info' };
  return gradeState(a) ?? { label: 'Đã nộp', tone: 'info' };
}

/** The four steps of a task (OW-52 / MG-17 page, MG-15 cards). */
export const TASK_STEPS = ['Soạn bài', 'Giao bài', 'Theo dõi', 'Chấm & công bố'];

/** The line under each step of a task (OW-52 / MG-17 stepper): what is done and by when. */
export function stepCaptions(detail: Pick<TaskDetail, 'paper' | 'assignments' | 'eligible' | 'campaign'> & { task: Pick<TaskSummary, 'status' | 'publishedAt'> }): string[] {
  const flow = flowOf(detail);
  const { campaign, paper, task } = detail;
  const assigned = flow.working.length + flow.submitted.length + flow.graded.length;
  const submitted = flow.submitted.length + flow.graded.length;
  const graded = flow.graded.length;
  const people = assigned + flow.waiting.length;
  const day = (at: string) => formatDay(vietnamDay(at)).slice(0, 5);
  return [
    !paper ? 'Chưa soạn' : paper.problemCount > 0 ? `Thiếu ${paper.problemCount} mục` : `${paper.sectionKinds.length} khối · đủ để giao`,
    `${assigned}/${people} người có bài · hạn ${day(campaign.assignDueAt)}`,
    // nothing handed out (or in) yet: only the due date, never "0/0"
    assigned > 0 ? `${submitted}/${assigned} đã nộp · hạn ${day(campaign.submitDueAt)}` : `Hạn nộp ${day(campaign.submitDueAt)}`,
    task.status === 'PUBLISHED' && task.publishedAt ? `Công bố ${day(task.publishedAt)}`
      : submitted > 0 ? `${graded}/${submitted} đã chấm · hạn ${day(campaign.reviewDueAt)}` : `Hạn chấm ${day(campaign.reviewDueAt)}`,
  ];
}

export type PhaseTone = 'live' | 'draft' | 'past';

/** How a campaign's phases are drawn: dashed for a draft, filled up to today while it runs, muted once over. */
export const phaseToneOf = (status: CampaignStatus): PhaseTone =>
  status === 'DRAFT' ? 'draft' : status === 'OPEN' || status === 'SCHEDULED' ? 'live' : 'past';
