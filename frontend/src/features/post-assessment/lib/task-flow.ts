import type { Assignment } from '@/services/assessment-paper.service';
import type { EligiblePerson, MyTask, TaskDetail } from '@/services/post-assessment.service';
import { isGraded, isPending, isSubmitted, vietnamDay } from './paper';
import { formatDay, todayInVietnam } from './post-assessment';
import { nextDue, scheduleOf, stageCounts, type DueStep } from './relay';

/**
 * Pure rules of OW-52 / MG-17 (plan §5.4): the people of a task in four columns, the step the task is really at, and the
 * one thing to do next. No React here; `__tests__/task-flow.test.ts` covers it.
 */

export type FlowColumn = 'WAITING' | 'WORKING' | 'SUBMITTED' | 'GRADED';

export const FLOW_COLUMNS: { key: FlowColumn; label: string; done: string }[] = [
  { key: 'WAITING', label: 'Chưa có bài', done: 'Chưa có bài' },
  { key: 'WORKING', label: 'Đang làm', done: 'Không nộp' },
  { key: 'SUBMITTED', label: 'Đã nộp', done: 'Đã nộp' },
  { key: 'GRADED', label: 'Đã chấm', done: 'Kết quả' },
];

export interface Flow {
  waiting: EligiblePerson[];
  working: Assignment[];
  submitted: Assignment[];
  graded: Assignment[];
  /** Taken back: shown apart, folded. */
  cancelled: Assignment[];
}

const byName = (a: { fullName: string }, b: { fullName: string }) => a.fullName.localeCompare(b.fullName, 'vi');

/**
 * Who is where. "Đang làm" holds the papers still to hand in, late first, and after the publication the people who did not
 * hand in (EXPIRED); "Đã nộp" the papers waiting for a grade, the oldest first, so the first one is the next to grade.
 */
export function flowOf(detail: Pick<TaskDetail, 'eligible' | 'assignments'>): Flow {
  const live = detail.assignments.filter((a) => a.status !== 'CANCELLED');
  const late = (a: Assignment) => (a.overdue && isPending(a.status) ? 0 : 1);
  return {
    waiting: detail.eligible.filter((p) => !p.hasPaper).sort(byName),
    working: live.filter((a) => isPending(a.status) || a.status === 'EXPIRED')
      .sort((a, b) => late(a) - late(b) || a.dueAt.localeCompare(b.dueAt) || byName(a, b)),
    submitted: live.filter((a) => a.status === 'SUBMITTED')
      .sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? '') || byName(a, b)),
    graded: live.filter((a) => isGraded(a.status)).sort(byName),
    cancelled: detail.assignments.filter((a) => a.status === 'CANCELLED'),
  };
}

/** Somebody may still hand in: a paper not handed in whose due date (or reopening) is not over. */
export const stillWorking = (list: Assignment[]) => list.some((a) => isPending(a.status) && !a.overdue);

/**
 * The step a task is at, 0..4 (Soạn bài, Giao bài, Theo dõi, Chấm & công bố, done). "Theo dõi" is done only when nobody
 * can still hand in, a reopening included; the previous rule ticked it at the first paper handed in.
 */
export function taskStepOf(detail: Pick<TaskDetail, 'paper' | 'assignments'> & { task: { status: string } }): number {
  if (detail.task.status === 'PUBLISHED') return 4;
  const live = detail.assignments.filter((a) => a.status !== 'CANCELLED');
  if (live.length > 0) return stillWorking(live) ? 2 : 3;
  return detail.paper && detail.paper.problemCount === 0 ? 1 : 0;
}

export type NextAction = 'COMPOSE' | 'ASSIGN' | 'APPROVE' | 'GRADE' | 'PUBLISH' | 'NONE';

export interface NextStep {
  text: string;
  action: NextAction;
  /** The button's words; none for NONE. */
  label?: string;
  /** The paper to open for GRADE / APPROVE. */
  assignmentId?: string;
  tone: 'go' | 'wait' | 'done';
}

/** "2 đạt · 1 chưa đạt · 3 không nộp" once published. */
export function publishTally(list: Assignment[]): string {
  const count = (status: Assignment['status']) => list.filter((a) => a.status === status).length;
  return [
    `${count('PASSED')} đạt`,
    `${count('FAILED')} chưa đạt`,
    count('EXPIRED') > 0 ? `${count('EXPIRED')} không nộp` : null,
  ].filter(Boolean).join(' · ');
}

/**
 * One sentence and one button for whoever runs the task (plan §5.4), in the order the deadlines come: write the paper,
 * hand it out, approve, grade, publish, then wait. Null for someone who only reads the task.
 */
export function nextStepOf(detail: TaskDetail, today: string = todayInVietnam()): NextStep | null {
  const { task, campaign, paper } = detail;
  if (!detail.canManage) return null;
  const flow = flowOf(detail);
  if (task.status === 'PUBLISHED') {
    return { tone: 'done', action: 'NONE', text: `Đã công bố ngày ${formatDay(task.publishedAt)}: ${publishTally(detail.assignments)}.` };
  }
  if (task.status === 'SKIPPED' || task.status === 'CANCELLED' || task.status === 'WAITING') return null;

  const assignDue = vietnamDay(campaign.assignDueAt);
  const windowOpen = campaign.status === 'OPEN' && today <= assignDue;
  const handedOut = flow.working.length + flow.submitted.length + flow.graded.length > 0;
  if (detail.eligible.length === 0) {
    return { tone: 'wait', action: 'NONE', text: 'Chưa ai học xong đủ khóa của vị trí mình. Ai học xong sẽ tự hiện ở đây.' };
  }
  if (windowOpen && flow.waiting.length > 0 && detail.canAssign) {
    if (!paper) return { tone: 'go', action: 'COMPOSE', label: 'Soạn bài', text: `Soạn bài rồi giao trước ${formatDay(assignDue)}.` };
    if (paper.problemCount > 0) {
      return { tone: 'go', action: 'COMPOSE', label: 'Soạn tiếp', text: `Bài còn thiếu ${paper.problemCount} mục. Soạn xong để giao trước ${formatDay(assignDue)}.` };
    }
    return {
      tone: 'go',
      action: 'ASSIGN',
      label: 'Chọn người',
      text: handedOut
        ? `${flow.waiting.length} người chưa có bài. Giao thêm trước ${formatDay(assignDue)}.`
        : `Bài đã soạn xong. Chọn người và giao trước ${formatDay(assignDue)}.`,
    };
  }
  const toApprove = flow.submitted.filter((a) => a.evaluationStatus === 'AWAITING_APPROVAL' && !a.isSelf);
  if (toApprove.length > 0) {
    return { tone: 'go', action: 'APPROVE', label: 'Duyệt phiếu đầu tiên', assignmentId: toApprove[0].id, text: `${toApprove.length} phiếu chấm chờ bạn duyệt.` };
  }
  const toGrade = flow.submitted.filter((a) => a.evaluationStatus !== 'AWAITING_APPROVAL' && !a.reviewerUserId && !a.isSelf);
  if (toGrade.length > 0) {
    return { tone: 'go', action: 'GRADE', label: 'Chấm bài đầu tiên', assignmentId: toGrade[0].id, text: `${toGrade.length} bài đã nộp đang chờ chấm.` };
  }
  if (detail.canPublish) {
    return { tone: 'go', action: 'PUBLISH', label: 'Công bố kết quả', text: `Đã chấm ${flow.graded.length}/${flow.graded.length + flow.submitted.length}. Công bố để nhân viên xem kết quả.` };
  }
  const working = flow.working.filter((a) => isPending(a.status) && !a.overdue).length;
  if (working > 0) {
    return { tone: 'wait', action: 'NONE', text: `${working} người đang làm, hạn nộp ${formatDay(vietnamDay(campaign.submitDueAt))}.` };
  }
  const withHelper = flow.submitted.filter((a) => a.reviewerUserId).length;
  if (withHelper > 0) return { tone: 'wait', action: 'NONE', text: `${withHelper} bài đang có người khác chấm.` };
  if (!handedOut && !windowOpen) {
    return { tone: 'wait', action: 'NONE', text: `Đã hết hạn giao bài (${formatDay(assignDue)}). Chủ doanh nghiệp dời hạn thì mới giao được.` };
  }
  return null;
}

/** Submitted papers are counted as handed in whatever their grade. */
export const handedIn = (list: Assignment[]) => list.filter((a) => isSubmitted(a.status)).length;

// ----- MG-15 -------------------------------------------------------------------------------------------------------

export type DeskAction = 'ASSIGN' | 'GRADE' | 'VIEW';

export interface DeskTask {
  item: MyTask;
  due: DueStep | null;
  action: DeskAction;
}

/** One button per task on MG-15: hand the paper out while people wait for it, grade what is handed in, else look. */
export function deskActionOf(item: MyTask, today: string = todayInVietnam()): DeskAction {
  const counts = stageCounts(item.task);
  const live = item.campaignStatus === 'OPEN' && item.task.status !== 'PUBLISHED';
  if (live && counts.waiting > 0 && today <= vietnamDay(item.assignDueAt)) return 'ASSIGN';
  if (live && counts.submitted > 0) return 'GRADE';
  return 'VIEW';
}

/** MG-15's tasks, the nearest deadline first; tasks with nothing ahead (ended, published) last. */
export function deskTasks(items: MyTask[], today: string = todayInVietnam()): DeskTask[] {
  return items
    .map((item) => ({
      item,
      due: item.campaignStatus === 'OPEN' && item.task.status !== 'PUBLISHED' ? nextDue(scheduleOf(item), today) : null,
      action: deskActionOf(item, today),
    }))
    .sort((a, b) => (a.due ? 0 : 1) - (b.due ? 0 : 1) || (a.due?.day ?? '').localeCompare(b.due?.day ?? '') || a.item.campaignName.localeCompare(b.item.campaignName, 'vi'));
}

/** The one sentence under MG-15's title: what waits for the head now, else the next deadline. */
export function deskHeadline(tasks: DeskTask[], toGrade: number): string {
  const toAssign = tasks.filter((t) => t.action === 'ASSIGN').length;
  const parts = [toAssign > 0 ? `${toAssign} nhiệm vụ chờ bạn giao bài` : null, toGrade > 0 ? `${toGrade} bài chờ bạn chấm` : null].filter(Boolean);
  if (parts.length > 0) return `${parts.join(', ')}.`;
  const next = tasks.find((t) => t.due);
  if (next?.due) return `Không có việc gấp. ${next.due.label} gần nhất ${formatDay(next.due.day)}.`;
  return 'Không có việc gấp.';
}
