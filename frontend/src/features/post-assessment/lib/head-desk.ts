import type { MyTask, TaskDetail } from '@/services/post-assessment.service';
import { paperStateOf } from './desk';
import { isPending } from './paper';
import { daysBetween, todayInVietnam, type Tone } from './post-assessment';
import { scheduleOf, stageCounts } from './relay';
import { deskActionOf, flowOf, nextStepOf, taskStepOf, type DeskTask } from './task-flow';

/**
 * MG-15 "Bàn làm việc" (2026-12-20): the head's tasks on the left — the running ones with their four steps, the people
 * and one button — and on the right the deadlines ahead and who is where. Running and ended tasks are two lists, ten per
 * page. Pure rules, no React; `__tests__/head-desk.test.ts` covers them.
 */

export const DESK_PAGE_SIZE = 10;

/** A task the head still works on: its campaign runs and the results are not out yet. */
export const isLiveTask = (item: Pick<MyTask, 'campaignStatus' | 'task'>) =>
  item.campaignStatus === 'OPEN' && (item.task.status === 'OPEN' || item.task.status === 'ASSIGNED');

export type DeskView = 'live' | 'ended';

export interface DeskPage {
  view: DeskView;
  live: number;
  ended: number;
  /** Tasks of the view matching the search. */
  total: number;
  page: number;
  totalPages: number;
  items: DeskTask[];
}

const fold = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLocaleLowerCase('vi').trim();

/**
 * One page of the head's tasks. Without a view picked: the running tasks, or the ended ones when nothing runs. Running
 * tasks keep `deskTasks`' order (nearest deadline first); ended ones come latest first. The search reads the campaign
 * and the department, accents ignored.
 */
export function deskPage(tasks: DeskTask[], wanted: DeskView | null, search: string, page: number, size = DESK_PAGE_SIZE): DeskPage {
  const live = tasks.filter((t) => isLiveTask(t.item));
  const ended = tasks
    .filter((t) => !isLiveTask(t.item))
    .sort((a, b) => (b.item.task.publishedAt ?? b.item.reviewDueAt).localeCompare(a.item.task.publishedAt ?? a.item.reviewDueAt));
  const view: DeskView = wanted ?? (live.length > 0 || ended.length === 0 ? 'live' : 'ended');
  const words = fold(search).split(/\s+/).filter(Boolean);
  const pool = (view === 'live' ? live : ended)
    .filter((t) => words.every((w) => fold(`${t.item.campaignName} ${t.item.task.title}`).includes(w)));
  const totalPages = Math.max(1, Math.ceil(pool.length / size));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
  return {
    view,
    live: live.length,
    ended: ended.length,
    total: pool.length,
    page: current,
    totalPages,
    items: pool.slice((current - 1) * size, current * size),
  };
}

// ----- Lịch hạn ------------------------------------------------------------------------------------------------------

export interface AgendaItem {
  key: string;
  day: string;
  label: 'Giao bài' | 'Nộp bài' | 'Chấm';
  campaignName: string;
  taskId: string;
  daysLeft: number;
  /** Two days or less. */
  soon: boolean;
  /** "Giao bài" with everybody already given a paper: nothing left for the head on that day. */
  done: boolean;
}

/**
 * The deadlines ahead of the running tasks, the nearest first. A campaign's date is said once even when the head runs
 * two of its departments; its "Giao bài" counts as done only when every one of them has nobody left to give a paper.
 */
export function deskAgenda(items: MyTask[], today: string = todayInVietnam(), max = 6): AgendaItem[] {
  const byKey = new Map<string, AgendaItem>();
  for (const item of items.filter(isLiveTask)) {
    const s = scheduleOf(item);
    const counts = stageCounts(item.task);
    const assigned = counts.working + counts.submitted + counts.graded;
    const steps = [
      ['Giao bài', s.assignDueDate, counts.waiting === 0 && assigned > 0],
      ['Nộp bài', s.submitDueDate, false],
      ['Chấm', s.reviewDueDate, false],
    ] as const;
    for (const [label, day, done] of steps) {
      if (day < today) continue;
      const key = `${item.task.campaignId}:${label}`;
      const known = byKey.get(key);
      if (known) {
        known.done = known.done && done;
        continue;
      }
      const daysLeft = daysBetween(today, day);
      byKey.set(key, { key, day, label, campaignName: item.campaignName, taskId: item.task.id, daysLeft, soon: daysLeft <= 2, done });
    }
  }
  return [...byKey.values()]
    .sort((a, b) => a.day.localeCompare(b.day) || a.campaignName.localeCompare(b.campaignName, 'vi'))
    .slice(0, max);
}

// ----- A task card ---------------------------------------------------------------------------------------------------

export interface DeskGo {
  /** Where the button leads: the paper builder, the task page or the grading page of one paper. */
  kind: 'PAPER' | 'TASK' | 'GRADE';
  label: string;
  primary: boolean;
  assignmentId?: string;
}

/**
 * The one button of a task card. With the task's detail it is the real next step (write the paper, hand it out, grade,
 * approve, publish); before the detail loads, or on an ended task, the summary's guess (`deskActionOf`).
 */
export function deskGo(item: MyTask, detail?: TaskDetail | null, today: string = todayInVietnam()): DeskGo {
  if (detail && isLiveTask(item)) {
    const next = nextStepOf(detail, today);
    switch (next?.action) {
      case 'COMPOSE': return { kind: 'PAPER', label: next.label ?? 'Soạn bài', primary: true };
      case 'ASSIGN': return { kind: 'TASK', label: 'Giao bài', primary: true };
      case 'APPROVE': return { kind: 'GRADE', label: 'Duyệt bài', primary: true, assignmentId: next.assignmentId };
      case 'GRADE': return { kind: 'GRADE', label: 'Chấm bài', primary: true, assignmentId: next.assignmentId };
      case 'PUBLISH': return { kind: 'TASK', label: 'Công bố', primary: true };
      default: return { kind: 'TASK', label: 'Xem', primary: false };
    }
  }
  const action = deskActionOf(item, today);
  if (action === 'ASSIGN') return { kind: 'TASK', label: 'Giao bài', primary: true };
  if (action === 'GRADE') return { kind: 'TASK', label: 'Chấm bài', primary: true };
  return { kind: 'TASK', label: 'Xem', primary: false };
}

// ----- Tiến độ of a card: four bars, each filled by its own share (no dates: "Lịch hạn" says them) ----------------

export interface ProgressSegment {
  label: 'Soạn bài' | 'Giao bài' | 'Nộp bài' | 'Chấm & công bố';
  /** 0..1 */
  ratio: number;
  caption: string;
  /** The step the task is at (`taskStepOf`). */
  current: boolean;
}

/**
 * The four steps of a running task as four bars: the paper written (a paper with problems counts half), people given a
 * paper out of everyone eligible, papers handed in out of those given, papers graded out of those handed in (full once
 * published). Counts only, never a date.
 */
export function taskProgress(detail: Pick<TaskDetail, 'paper' | 'assignments' | 'eligible'> & { task: Pick<TaskDetail['task'], 'status'> }): ProgressSegment[] {
  const flow = flowOf(detail);
  const assigned = flow.working.length + flow.submitted.length + flow.graded.length;
  const people = assigned + flow.waiting.length;
  const submitted = flow.submitted.length + flow.graded.length;
  const graded = flow.graded.length;
  const published = detail.task.status === 'PUBLISHED';
  const step = taskStepOf(detail);
  const paper = detail.paper;
  const share = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : 0);
  const segments: Omit<ProgressSegment, 'current'>[] = [
    paper && (paper.problemCount === 0 || assigned > 0)
      ? { label: 'Soạn bài', ratio: 1, caption: 'Đã soạn' }
      : paper
        ? { label: 'Soạn bài', ratio: 0.5, caption: `Thiếu ${paper.problemCount} mục` }
        : { label: 'Soạn bài', ratio: 0, caption: 'Chưa soạn' },
    people > 0
      ? { label: 'Giao bài', ratio: share(assigned, people), caption: `${assigned}/${people} người có bài` }
      : { label: 'Giao bài', ratio: 0, caption: 'Chưa ai đủ điều kiện' },
    assigned > 0
      ? { label: 'Nộp bài', ratio: share(submitted, assigned), caption: `${submitted}/${assigned} đã nộp` }
      : { label: 'Nộp bài', ratio: 0, caption: 'Chưa giao bài' },
    published
      ? { label: 'Chấm & công bố', ratio: 1, caption: 'Đã công bố' }
      : submitted > 0
        ? { label: 'Chấm & công bố', ratio: share(graded, submitted), caption: `${graded}/${submitted} đã chấm` }
        : { label: 'Chấm & công bố', ratio: 0, caption: 'Chưa có bài nộp' },
  ];
  return segments.map((s, index) => ({ ...s, current: index === step }));
}

/**
 * The sentence beside the card's button: what to do next in counts, never a date (`nextStepOf` says the due date, which
 * the card leaves to "Lịch hạn"). Null when there is nothing to say.
 */
export function deskNextLine(detail: TaskDetail, today: string = todayInVietnam()): { text: string; go: boolean } | null {
  if (detail.task.status === 'PUBLISHED') return null;
  const next = nextStepOf(detail, today);
  if (!next) return null;
  const flow = flowOf(detail);
  switch (next.action) {
    case 'COMPOSE':
      return { go: true, text: detail.paper ? `Bài còn thiếu ${detail.paper.problemCount} mục.` : `Soạn bài để giao cho ${flow.waiting.length} người.` };
    case 'ASSIGN':
      return { go: true, text: `${flow.waiting.length} người chưa có bài.` };
    case 'APPROVE':
    case 'GRADE':
    case 'PUBLISH':
      return { go: true, text: next.text };
    default: {
      if (detail.eligible.length === 0) return { go: false, text: 'Chưa ai học xong đủ khóa của vị trí mình.' };
      const working = flow.working.filter((a) => isPending(a.status) && !a.overdue).length;
      if (working > 0) return { go: false, text: `${working} người đang làm bài.` };
      const withHelper = flow.submitted.filter((a) => a.reviewerUserId).length;
      if (withHelper > 0) return { go: false, text: `${withHelper} bài đang có người khác chấm.` };
      return { go: false, text: 'Đã hết hạn giao bài.' };
    }
  }
}

// ----- Người làm bài -------------------------------------------------------------------------------------------------

export interface DeskPerson {
  id: string;
  name: string;
  position?: string | null;
  state: { label: string; tone: Tone };
  /** A paper handed in: the row opens it. */
  assignmentId?: string;
}

/**
 * The people of a task, what the head acts on first: papers to grade, people still without a paper, people working
 * (late first), then the graded ones.
 */
export function deskPeople(detail: Pick<TaskDetail, 'eligible' | 'assignments'>): DeskPerson[] {
  const flow = flowOf(detail);
  const paper = (a: (typeof flow.working)[number], open: boolean): DeskPerson => ({
    id: a.id,
    name: a.fullName,
    position: a.positionName,
    state: paperStateOf(a),
    assignmentId: open && !a.isSelf ? a.id : undefined,
  });
  return [
    ...flow.submitted.map((a) => paper(a, true)),
    ...flow.waiting.map((p) => ({ id: p.employeeId, name: p.fullName, position: p.positionName, state: { label: 'Chưa có bài', tone: 'neutral' as Tone } })),
    ...flow.working.map((a) => paper(a, false)),
    ...flow.graded.map((a) => paper(a, true)),
  ];
}
