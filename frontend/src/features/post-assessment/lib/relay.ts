import type { AttentionItem, CampaignForm, CampaignListItem, TaskSummary } from '@/services/post-assessment.service';
import { addDays, daysBetween, formatDay, todayInVietnam } from './post-assessment';

/**
 * "Đường tiếp sức" (redesign plan §3): the 4 dates of a campaign drawn on one road, the same names and order on every
 * screen. Pure rules, no React: where a date sits on an axis, the axis shared by the campaigns of a list, a date dragged
 * on the road and stopped by its neighbours, and the people of a task split by stage.
 */

export const MILESTONES = [
  { key: 'startDate', label: 'Bắt đầu' },
  { key: 'assignDueDate', label: 'Hạn giao bài' },
  { key: 'submitDueDate', label: 'Hạn nộp bài' },
  { key: 'reviewDueDate', label: 'Hạn chấm' },
] as const;

export type MilestoneKey = (typeof MILESTONES)[number]['key'];
export type Schedule = Pick<CampaignForm, MilestoneKey>;

/** The three phases between the dates, named as people do the work. */
export const PHASES = ['Giao bài', 'Làm bài', 'Chấm'] as const;

type Dated = Pick<CampaignListItem, 'startsAt' | 'assignDueAt' | 'submitDueAt' | 'reviewDueAt'>;

/** The 4 Vietnam days of a campaign (start at 00:00, deadlines at 23:59:59 of their day). */
export function scheduleOf(c: Dated): Schedule {
  const day = (at: string) => todayInVietnam(new Date(at));
  return { startDate: day(c.startsAt), assignDueDate: day(c.assignDueAt), submitDueDate: day(c.submitDueAt), reviewDueDate: day(c.reviewDueAt) };
}

/** A span of days on screen: `from` included, `to` excluded (the day after the last one drawn). */
export interface Axis {
  from: string;
  to: string;
  days: number;
}

const MIN_AXIS_DAYS = 14;
/** Today joins the axis only when it is near the campaigns shown, else old campaigns would shrink to a dot. */
const TODAY_REACH = 0.35;

const isoWeekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0

export function axisOf(from: string, to: string): Axis {
  return { from, to, days: Math.max(1, daysBetween(from, to)) };
}

/**
 * The axis shared by a list of campaigns: from the first start to the day after the last review, widened to whole weeks
 * (Monday to Monday) so the week ticks fall on its edges, and to today when today is close enough to matter.
 */
export function sharedAxis(schedules: Schedule[], today: string = todayInVietnam()): Axis | null {
  if (schedules.length === 0) return null;
  let from = schedules.map((s) => s.startDate).sort()[0]!;
  let to = addDays(schedules.map((s) => s.reviewDueDate).sort().at(-1)!, 1);
  const span = daysBetween(from, to);
  const reach = Math.ceil(span * TODAY_REACH);
  if (today < from && daysBetween(today, from) <= reach) from = today;
  if (today >= to && daysBetween(to, today) < reach) to = addDays(today, 1);
  from = addDays(from, -isoWeekday(from));
  const tail = isoWeekday(to);
  if (tail !== 0) to = addDays(to, 7 - tail);
  if (daysBetween(from, to) < MIN_AXIS_DAYS) to = addDays(from, MIN_AXIS_DAYS);
  return axisOf(from, to);
}

/** A campaign drawn on its own (a phone, the campaign page): exactly its days. */
export function ownAxis(s: Schedule): Axis {
  return axisOf(s.startDate, addDays(s.reviewDueDate, 1));
}

/** Where the start of a day sits on the axis, 0..1 (outside days are held at the edges). */
export function placeOf(axis: Axis, day: string): number {
  return Math.min(1, Math.max(0, daysBetween(axis.from, day) / axis.days));
}

/** Where today is on the axis, or null when it is not on it. Today is drawn at the middle of its day. */
export function todayOn(axis: Axis, today: string = todayInVietnam()): number | null {
  if (today < axis.from || today >= axis.to) return null;
  return (daysBetween(axis.from, today) + 0.5) / axis.days;
}

export interface Tick {
  day: string;
  at: number;
  label: string;
}

/** Week ticks on Mondays, every few weeks so at most `max` labels fit. */
export function weekTicks(axis: Axis, max = 8): Tick[] {
  const first = addDays(axis.from, (7 - isoWeekday(axis.from)) % 7);
  const weeks = Math.floor(daysBetween(first, axis.to) / 7) + 1;
  const step = Math.max(1, Math.ceil(weeks / max));
  const ticks: Tick[] = [];
  for (let day = first; day < axis.to; day = addDays(day, 7 * step)) {
    ticks.push({ day, at: placeOf(axis, day), label: formatDay(day).slice(0, 5) });
  }
  return ticks;
}

export interface RoadGeometry {
  /** Start and width of the road on the axis, 0..1. */
  left: number;
  width: number;
  /** Ends of the first two phases inside the road, 0..1 of the road. */
  cuts: [number, number];
  /** Share of the road already behind today, 0..1. */
  passed: number;
}

/** The road of one campaign on an axis: from its start to the end of its review day. */
export function roadOf(s: Schedule, axis: Axis, today: string = todayInVietnam()): RoadGeometry {
  const start = placeOf(axis, s.startDate);
  const end = placeOf(axis, addDays(s.reviewDueDate, 1));
  const width = Math.max(end - start, 0.0001);
  const inside = (day: string) => Math.min(1, Math.max(0, (placeOf(axis, day) - start) / width));
  const length = daysBetween(s.startDate, addDays(s.reviewDueDate, 1));
  const passed = length > 0 ? Math.min(1, Math.max(0, daysBetween(s.startDate, today) / length)) : 0;
  return { left: start, width, cuts: [inside(addDays(s.assignDueDate, 1)), inside(addDays(s.submitDueDate, 1))], passed };
}

export interface DueStep {
  label: string;
  day: string;
  /** Whole days left (0 = due today). */
  daysLeft: number;
  /** Share of the current phase already gone, 0..1. */
  elapsed: number;
  /** Two days or less: drawn in the warning colour. */
  soon: boolean;
}

/** The next deadline of a running campaign and how much of its phase has gone; null once the review date passed. */
export function nextDue(s: Schedule, today: string = todayInVietnam()): DueStep | null {
  const index = [s.assignDueDate, s.submitDueDate, s.reviewDueDate].findIndex((day) => day >= today);
  if (index < 0) return null;
  const from = [s.startDate, s.assignDueDate, s.submitDueDate][index]!;
  const day = [s.assignDueDate, s.submitDueDate, s.reviewDueDate][index]!;
  const daysLeft = daysBetween(today, day);
  const length = Math.max(1, daysBetween(from, addDays(day, 1)));
  const elapsed = Math.min(1, Math.max(0, daysBetween(from, today) / length));
  return { label: MILESTONES[index + 1]!.label, day, daysLeft, elapsed, soon: daysLeft <= 2 };
}

export interface MoveLimits {
  /** An opened campaign: the start stays and deadlines only move later than these. */
  startLocked?: boolean;
  min?: Partial<Schedule>;
  /** A campaign not opened yet starts today or later: the start handle stops here (it wins over the road's end). */
  earliestStart?: string;
  /** The road's ends: no date leaves them. */
  first?: string;
  last?: string;
}

export interface MoveResult {
  schedule: Schedule;
  /** The date wanted was past a neighbour or a limit and stopped there (the page shakes the handle). */
  blocked: boolean;
}

/**
 * A date moved on the road (drag, arrow keys). The start carries every deadline with it, as the start field does; a
 * deadline stays at least one day after the date before it and one day before the date after it, and an opened campaign
 * keeps its start and never moves a deadline earlier than saved.
 */
export function moveMilestone(s: Schedule, key: MilestoneKey, wanted: string, limits: MoveLimits = {}): MoveResult {
  if (key === 'startDate') {
    if (limits.startLocked) return { schedule: s, blocked: wanted !== s.startDate };
    let day = wanted;
    if (limits.first && day < limits.first) day = limits.first;
    const shift = daysBetween(s.startDate, day);
    if (limits.last && addDays(s.reviewDueDate, shift) > limits.last) day = addDays(s.startDate, daysBetween(s.reviewDueDate, limits.last));
    if (limits.earliestStart && day < limits.earliestStart) day = limits.earliestStart;
    const moved = daysBetween(s.startDate, day);
    return {
      schedule: {
        startDate: day,
        assignDueDate: addDays(s.assignDueDate, moved),
        submitDueDate: addDays(s.submitDueDate, moved),
        reviewDueDate: addDays(s.reviewDueDate, moved),
      },
      blocked: day !== wanted,
    };
  }
  const index = MILESTONES.findIndex((m) => m.key === key);
  const before = s[MILESTONES[index - 1]!.key];
  const after = index < MILESTONES.length - 1 ? s[MILESTONES[index + 1]!.key] : undefined;
  const lows = [addDays(before, 1), limits.min?.[key]].filter((d): d is string => Boolean(d));
  const low = lows.sort().at(-1)!;
  const high = [after ? addDays(after, -1) : undefined, limits.last].filter((d): d is string => Boolean(d)).sort()[0];
  let day = wanted;
  if (day < low) day = low;
  if (high && day > high) day = high;
  return { schedule: { ...s, [key]: day }, blocked: day !== wanted };
}

/** Where a task's people are (OW-51 stage strip): eligible without a paper, working, handed in, graded or published. */
export type Stage = 'waiting' | 'working' | 'submitted' | 'graded' | 'published';

export const STAGE_LABEL: Record<Stage, string> = {
  waiting: 'Chưa có bài',
  working: 'Đang làm',
  submitted: 'Đã nộp',
  graded: 'Đã chấm',
  published: 'Đã công bố',
};

export const STAGE_ORDER: Stage[] = ['waiting', 'working', 'submitted', 'graded', 'published'];

export function stageCounts(task: Pick<TaskSummary, 'status' | 'eligibleCount' | 'assignedCount' | 'submittedCount' | 'gradedCount'>): Record<Stage, number> {
  const assigned = Math.max(0, task.assignedCount);
  const submitted = Math.min(assigned, Math.max(0, task.submittedCount));
  const graded = Math.min(submitted, Math.max(0, task.gradedCount ?? 0));
  const published = task.status === 'PUBLISHED';
  return {
    // nobody waits for a paper once the task is closed
    waiting: ['OPEN', 'ASSIGNED', 'WAITING'].includes(task.status) ? Math.max(0, task.eligibleCount - assigned) : 0,
    working: assigned - submitted,
    submitted: submitted - graded,
    graded: published ? 0 : graded,
    published: published ? graded : 0,
  };
}

/** Up to this many people a strip draws one cell each; more are drawn as shares with numbers. */
export const STRIP_CELLS = 40;

export interface LaneState {
  /** The task needs the owner's eye: no head, the head's account locked, assign due date passed or two days away. */
  tone: 'neutral' | 'warn';
  /** "Tôi làm thay" stands out (else it waits in the lane's menu). */
  takeOverInFront: boolean;
  /** A short reason for the warning, when there is one. */
  reason?: string;
}

/** OW-51 lane: warning colours only when they mean something (plan §5.3: not a row of orange pills a week ahead). */
export function laneState(
  task: Pick<TaskSummary, 'status' | 'flags' | 'eligibleCount'>,
  assignDueDate: string,
  head: { hasActiveHead: boolean; headBlocked: boolean },
  today: string = todayInVietnam(),
): LaneState {
  const overdue = task.flags.includes('ASSIGN_OVERDUE');
  const noHead = !head.hasActiveHead;
  const stillToAssign = task.status === 'OPEN' && task.eligibleCount > 0;
  const close = stillToAssign && daysBetween(today, assignDueDate) <= 2;
  let reason: string | undefined;
  if (overdue) reason = 'Quá hạn giao bài';
  else if (head.headBlocked) reason = 'Tài khoản trưởng phòng bị khóa';
  else if (noHead) reason = 'Chưa có trưởng phòng';
  else if (close) reason = daysBetween(today, assignDueDate) <= 0 ? 'Hạn giao bài hôm nay' : `Còn ${daysBetween(today, assignDueDate)} ngày để giao bài`;
  return { tone: reason ? 'warn' : 'neutral', takeOverInFront: overdue || noHead, reason };
}

/** OW-48 headline: the one thing the owner should know first, or null when nothing stands out. */
export function listHeadline(attention: AttentionItem[], campaigns: CampaignListItem[], today: string = todayInVietnam()): string | null {
  const overdue = attention.filter((a) => a.reason === 'ASSIGN_OVERDUE');
  const where = (items: AttentionItem[]) => {
    const names = [...new Set(items.map((a) => a.campaignName))];
    return names.length === 1 ? `đợt ${names[0]}` : `${names.length} đợt`;
  };
  if (overdue.length > 0) return `${overdue.length} bộ phận quá hạn giao bài ở ${where(overdue)}.`;
  const headless = attention.filter((a) => a.reason === 'NO_MANAGER');
  if (headless.length > 0) return `${headless.length} bộ phận chưa có người nhận nhiệm vụ ở ${where(headless)}.`;
  const next = campaigns
    .filter((c) => c.status === 'OPEN')
    .map((c) => ({ c, due: nextDue(scheduleOf(c), today) }))
    .filter((x): x is { c: CampaignListItem; due: DueStep } => x.due !== null)
    .sort((a, b) => a.due.day.localeCompare(b.due.day))[0];
  if (!next) return null;
  const when = next.due.daysLeft === 0 ? 'hôm nay' : `${formatDay(next.due.day)}, còn ${next.due.daysLeft} ngày`;
  return `${next.due.label} gần nhất: đợt ${next.c.name}, ${when}.`;
}

/** "3 đang làm, 2 đã nộp": the stages somebody is at, in order. */
export function stageSentence(counts: Record<Stage, number>): string {
  return STAGE_ORDER.filter((s) => counts[s] > 0).map((s) => `${counts[s]} ${STAGE_LABEL[s].toLowerCase()}`).join(', ');
}

export interface RoadStop {
  key: MilestoneKey;
  label: string;
  day: string;
  /** The day is behind (a start on its day; a deadline once its day is over). */
  reached: boolean;
  /** The next deadline still ahead. */
  next: boolean;
  /** Share of the phase after this stop already gone, 0..1; none after the last stop. */
  fill: number | null;
}

/** The four dates down a line for a narrow column (OW-52 / MG-17 side, plan §5.4), with how far each phase has gone. */
export function roadStops(s: Schedule, today: string = todayInVietnam()): RoadStop[] {
  const days = MILESTONES.map((m) => s[m.key]);
  const nextIndex = days.findIndex((day, i) => i > 0 && day >= today);
  return MILESTONES.map((m, i) => {
    const day = days[i]!;
    const following = days[i + 1];
    const length = following ? Math.max(1, daysBetween(i === 0 ? day : addDays(day, 1), addDays(following, 1))) : 0;
    const gone = following ? daysBetween(i === 0 ? day : addDays(day, 1), today) : 0;
    return {
      key: m.key,
      label: m.label,
      day,
      reached: i === 0 ? day <= today : day < today,
      next: i === nextIndex,
      fill: following ? Math.min(1, Math.max(0, gone / length)) : null,
    };
  });
}
