import type {
  CampaignDetail,
  CampaignForm,
  CampaignListItem,
  CampaignStatus,
  CampaignStatusCounts,
  TaskFlag,
  TaskStatus,
  TaskSummary,
} from '@/services/post-assessment.service';

/** Pure rules and labels of Đánh giá sau học (no React). Mirrors the server's checks so the wizard says why before saving. */

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'bad';

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Bản nháp', tone: 'neutral' },
  SCHEDULED: { label: 'Chờ đến ngày mở', tone: 'info' },
  OPEN: { label: 'Đang chạy', tone: 'ok' },
  CLOSED: { label: 'Đã đóng', tone: 'neutral' },
  CANCELLED: { label: 'Đã hủy', tone: 'bad' },
  ARCHIVED: { label: 'Đã lưu trữ', tone: 'neutral' },
};

export const TASK_STATUS: Record<TaskStatus, { label: string; tone: Tone }> = {
  WAITING: { label: 'Chờ đến ngày mở', tone: 'info' },
  OPEN: { label: 'Chưa giao bài', tone: 'warn' },
  ASSIGNED: { label: 'Đã giao bài', tone: 'ok' },
  SKIPPED: { label: 'Không giao', tone: 'neutral' },
  PUBLISHED: { label: 'Đã công bố', tone: 'ok' },
  CANCELLED: { label: 'Đã hủy', tone: 'bad' },
};

export const FLAG_LABEL: Record<TaskFlag, string> = {
  NO_MANAGER: 'Chưa có trưởng phòng',
  ASSIGN_OVERDUE: 'Quá hạn giao bài',
};

/**
 * OW-48 "Cần xử lý" sorts its items into what the owner has to do: choose a head, step in for a locked head, or chase a
 * task still not handed out after its due date. A NO_MANAGER item naming a head is a locked account, not a missing one.
 */
export type AttentionKind = 'NO_MANAGER' | 'LOCKED_HEAD' | 'ASSIGN_OVERDUE';

export const ATTENTION_KIND_LABEL: Record<AttentionKind, string> = {
  NO_MANAGER: 'Chưa có trưởng phòng',
  LOCKED_HEAD: 'Trưởng phòng bị khóa',
  ASSIGN_OVERDUE: 'Quá hạn giao bài',
};

const ATTENTION_KIND_ORDER: AttentionKind[] = ['NO_MANAGER', 'LOCKED_HEAD', 'ASSIGN_OVERDUE'];

export function attentionKindOf(item: { reason: TaskFlag; blockedHeadName?: string | null }): AttentionKind {
  return item.reason === 'NO_MANAGER' && item.blockedHeadName ? 'LOCKED_HEAD' : item.reason;
}

/** The kinds present, in a fixed order, with how many items each has. */
export function attentionKinds(items: { reason: TaskFlag; blockedHeadName?: string | null }[]): { kind: AttentionKind; count: number }[] {
  const counts = new Map<AttentionKind, number>();
  for (const item of items) {
    const kind = attentionKindOf(item);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return ATTENTION_KIND_ORDER.filter((kind) => counts.has(kind)).map((kind) => ({ kind, count: counts.get(kind)! }));
}

export const LEVELS = [
  { value: 1, label: 'Cơ bản' },
  { value: 2, label: 'Trung cấp' },
  { value: 3, label: 'Nâng cao' },
] as const;

export const levelLabel = (level: number) => LEVELS.find((l) => l.value === level)?.label ?? `Mức ${level}`;

/** Holds a letter or a digit: blanks, invisible characters or "..." say nothing (server: PostAssessmentText.HasWords). */
export const hasWords = (text: string | null | undefined) => /[\p{L}\p{Nd}]/u.test(text ?? '');

/** A cancel reason the heads can read (server: CancelPostAssessmentCampaignUseCaseValidator). */
export const REASON_MIN = 10;
export const reasonReady = (reason: string) => reason.trim().length >= REASON_MIN && hasWords(reason);

export const LIMITS = { name: 200, objective: 4000 } as const;

/** Today as a Vietnam calendar day (yyyy-MM-dd), whatever the browser's time zone. */
export function todayInVietnam(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** dd/MM/yyyy of a Vietnam day (yyyy-MM-dd) or of an instant (read in Vietnam time). */
export function formatDay(value?: string | null): string {
  if (!value) return '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayInVietnam(new Date(value));
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** "Thứ Bảy" of a Vietnam day (yyyy-MM-dd); empty for anything else. */
export function weekdayOf(day?: string | null): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const index = new Date(`${day}T00:00:00Z`).getUTCDay();
  return Number.isNaN(index) ? '' : WEEKDAYS[index]!;
}

/** Whole days from today (Vietnam) to the given instant's day; negative once past. */
export function daysUntil(instant: string, now: Date = new Date()): number {
  const target = Date.parse(`${todayInVietnam(new Date(instant))}T00:00:00Z`);
  const today = Date.parse(`${todayInVietnam(now)}T00:00:00Z`);
  return Math.round((target - today) / 86_400_000);
}

export function dueLabel(instant: string, now: Date = new Date()): string {
  const days = daysUntil(instant, now);
  if (days < 0) return `quá ${-days} ngày`;
  if (days === 0) return 'hạn hôm nay';
  return `còn ${days} ngày`;
}

/**
 * OW-51 groups the tasks by who has to act: the owner (the managers' task and the departments taken over), departments
 * nobody can take (no head with an account), and departments their head handles. Lanes keep the server's order.
 */
export type TaskLane = 'MINE' | 'NO_HEAD' | 'HEAD';

export const TASK_LANES: { lane: TaskLane; title: string }[] = [
  { lane: 'MINE', title: 'Việc của bạn' },
  { lane: 'NO_HEAD', title: 'Chưa có trưởng phòng' },
  { lane: 'HEAD', title: 'Trưởng phòng phụ trách' },
];

export function taskLane(task: Pick<TaskSummary, 'kind' | 'handledByOwner' | 'handler'>): TaskLane {
  if (task.kind === 'MANAGERS' || task.handledByOwner || task.handler.kind === 'OWNER') return 'MINE';
  return task.handler.kind === 'MANAGER' ? 'HEAD' : 'NO_HEAD';
}

/**
 * A department keeps its head while the head's account is locked: nobody takes the task, and no other head can be chosen,
 * so the pages name the reason and only offer "Tôi làm thay".
 */
export function headBlocked(head: { hasActiveHead: boolean; headName?: string | null; archived?: boolean }): boolean {
  return !head.hasActiveHead && Boolean(head.headName) && !head.archived;
}

/** What a department without a usable head shows in place of the head. */
export function noHeadLabel(head: Parameters<typeof headBlocked>[0]): string {
  if (head.archived) return 'Cần bỏ khỏi đợt'; // nobody can be chosen to head it any more
  return headBlocked(head) ? `${head.headName} · tài khoản bị khóa` : 'Chưa có trưởng phòng';
}

export function taskLanes<T extends Pick<TaskSummary, 'kind' | 'handledByOwner' | 'handler'>>(tasks: T[]): { lane: TaskLane; title: string; tasks: T[] }[] {
  return TASK_LANES
    .map((l) => ({ ...l, tasks: tasks.filter((t) => taskLane(t) === l.lane) }))
    .filter((l) => l.tasks.length > 0);
}

/** "Đã giao bài x/y": tasks that assigned (or published) over the tasks still expected to — skipped and cancelled ones are not. */
export function assignProgress(tasks: Pick<TaskSummary, 'status'>[]): { done: number; total: number } {
  const expected = tasks.filter((t) => t.status !== 'SKIPPED' && t.status !== 'CANCELLED');
  return { done: expected.filter((t) => t.status === 'ASSIGNED' || t.status === 'PUBLISHED').length, total: expected.length };
}

/** OW-48 status chips, in the order they are shown; `count` reads the server's per-status counts. */
export const STATUS_FILTERS: { value: CampaignStatus | ''; label: string; count: keyof CampaignStatusCounts }[] = [
  { value: '', label: 'Tất cả', count: 'all' },
  { value: 'OPEN', label: 'Đang chạy', count: 'open' },
  { value: 'SCHEDULED', label: 'Chờ mở', count: 'scheduled' },
  { value: 'DRAFT', label: 'Bản nháp', count: 'draft' },
  { value: 'CLOSED', label: 'Đã đóng', count: 'closed' },
  { value: 'CANCELLED', label: 'Đã hủy', count: 'cancelled' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ', count: 'archived' },
];

/** The address is typed or shared by hand: a status that does not exist or a page that is not a number reads as none. */
export const statusFromAddress = (value: string | null): CampaignStatus | '' =>
  STATUS_FILTERS.find((f) => f.value === value)?.value ?? '';
export const MAX_PAGE = 100_000;
export function pageFromAddress(value: string | null): number {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1;
}

/** The chips worth showing: "Tất cả", the one picked, and every status that has a campaign (all of them without counts). */
export function visibleStatusFilters(counts: CampaignStatusCounts | undefined, picked: CampaignStatus | '') {
  return STATUS_FILTERS.filter((f) => !counts || f.value === '' || f.value === picked || counts[f.count] > 0);
}

export interface Milestone {
  title: string;
  detail?: string;
  tone: 'neutral' | 'warn' | 'muted';
  /** Dates already reached out of the 4 (start, assign, submit, review), for a campaign that runs; null otherwise. */
  reached: number | null;
}

/**
 * What a campaign waits for next, for the list: a draft whose assign due date passed cannot be opened (`missingToOpen`),
 * a running one shows its next due date, a cancelled or archived one only its period.
 */
export function nextMilestone(c: Pick<CampaignListItem, 'status' | 'startsAt' | 'assignDueAt' | 'submitDueAt' | 'reviewDueAt'>, now: Date = new Date()): Milestone {
  const dates = [c.startsAt, c.assignDueAt, c.submitDueAt, c.reviewDueAt];
  const reached = dates.filter((at) => Date.parse(at) <= now.getTime()).length;
  switch (c.status) {
    case 'DRAFT': {
      if (daysUntil(c.assignDueAt, now) < 0) return { title: 'Hạn giao bài đã qua', detail: 'Sửa ngày rồi mới mở được', tone: 'warn', reached: null };
      const toStart = daysUntil(c.startsAt, now);
      if (toStart > 0) return { title: `Bắt đầu ${formatDay(c.startsAt)}`, detail: `còn ${toStart} ngày`, tone: 'neutral', reached: null };
      return { title: 'Bắt đầu khi mở đợt', detail: `Hạn giao bài ${formatDay(c.assignDueAt)}`, tone: 'neutral', reached: null };
    }
    case 'SCHEDULED': {
      const toStart = daysUntil(c.startsAt, now);
      return { title: `Mở ${formatDay(c.startsAt)}`, detail: toStart > 0 ? `còn ${toStart} ngày` : 'mở hôm nay', tone: 'neutral', reached: 0 };
    }
    case 'OPEN': {
      const due = [
        { label: 'Hạn giao bài', at: c.assignDueAt },
        { label: 'Hạn nộp bài', at: c.submitDueAt },
        { label: 'Hạn chấm', at: c.reviewDueAt },
      ].find((d) => daysUntil(d.at, now) >= 0);
      if (!due) return { title: 'Đã qua hạn chấm', detail: formatDay(c.reviewDueAt), tone: 'neutral', reached: 4 };
      const days = daysUntil(due.at, now);
      return { title: `${due.label} ${formatDay(due.at)}`, detail: dueLabel(due.at, now), tone: days <= 2 ? 'warn' : 'neutral', reached };
    }
    case 'CLOSED':
      return { title: 'Đã kết thúc', detail: `Hạn chấm ${formatDay(c.reviewDueAt)}`, tone: 'muted', reached: 4 };
    default:
      return { title: `${formatDay(c.startsAt)} đến ${formatDay(c.reviewDueAt)}`, tone: 'muted', reached: null };
  }
}

/**
 * Page buttons around the current page: first, last, the current one and its neighbours, a gap where two pages or more
 * are left out (a single page left out is shown instead of the gap).
 */
export function pageWindow(page: number, totalPages: number): (number | 'gap')[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set([1, totalPages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= totalPages));
  if (page <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (page >= totalPages - 2) [totalPages - 3, totalPages - 2, totalPages - 1].forEach((p) => pages.add(p));
  const sorted = [...pages].sort((a, b) => a - b);
  return sorted.flatMap((p, i) => {
    const gap = i > 0 ? p - sorted[i - 1]! : 1;
    if (gap === 2) return [p - 1, p];
    return gap > 2 ? ['gap' as const, p] : [p];
  });
}

/** A fresh form: starts today, 7 days to assign, 3 weeks to submit, 30 days to review. */
export function emptyForm(today: string = todayInVietnam()): CampaignForm {
  return {
    name: '',
    objective: '',
    departmentIds: [],
    startDate: today,
    assignDueDate: addDays(today, 7),
    submitDueDate: addDays(today, 21),
    reviewDueDate: addDays(today, 30),
  };
}

/** The form of a saved campaign, sent back unchanged where an opened campaign locks it. */
export function formFromDetail(detail: CampaignDetail): CampaignForm {
  return {
    name: detail.name,
    objective: detail.objective,
    // an archived department already in the campaign may stay (the server keeps it), it cannot be added again
    departmentIds: detail.departments.map((d) => d.departmentId),
    startDate: detail.startDate,
    assignDueDate: detail.assignDueDate,
    submitDueDate: detail.submitDueDate,
    reviewDueDate: detail.reviewDueDate,
  };
}

export type WizardStep = 'info' | 'scope' | 'schedule' | 'review';

export const WIZARD_STEPS: { id: WizardStep; label: string }[] = [
  { id: 'info', label: 'Thông tin' },
  { id: 'scope', label: 'Đối tượng' },
  { id: 'schedule', label: 'Thời gian' },
  { id: 'review', label: 'Xem lại' },
];

export interface FormProblem {
  step: WizardStep;
  field: string;
  message: string;
}

/** A day the server takes (a year half typed in the date box reads as 0002 or 20255). */
export const isRealDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= '2000-01-01' && day <= '2100-12-31';

/** An opened campaign as it is saved now: its deadlines only move later and its departments are the ones in place. */
export type SavedCampaign = Pick<CampaignForm, 'departmentIds' | 'assignDueDate' | 'submitDueDate' | 'reviewDueDate'>;

export const START_IN_PAST_MESSAGE = 'Ngày bắt đầu không được trước hôm nay.';

/** A campaign not opened yet whose start day is before today (Vietnam): it cannot open like that. */
export const startInPast = (form: Pick<CampaignForm, 'startDate'>, today: string = todayInVietnam()) =>
  isRealDay(form.startDate) && form.startDate < today;

/**
 * Problems that stop a save (the server refuses the same). `opened` = the saved values once the campaign is opened.
 * `draftStart` = the start day of a saved draft: kept as it is, it may have gone by (opening asks for a new one, see
 * {@link missingItems}); a start day picked now is today or later.
 */
export function formProblems(form: CampaignForm, opened?: SavedCampaign, today: string = todayInVietnam(), draftStart?: string): FormProblem[] {
  const problems: FormProblem[] = [];
  const add = (step: WizardStep, field: string, message: string) => problems.push({ step, field, message });
  if (!hasWords(form.name)) add('info', 'name', 'Nhập tên đợt.');
  if (form.name.trim().length > LIMITS.name) add('info', 'name', `Tên đợt tối đa ${LIMITS.name} ký tự.`);
  if (form.objective.trim().length > LIMITS.objective) add('info', 'objective', `Mục tiêu tối đa ${LIMITS.objective} ký tự.`);
  const days = [form.startDate, form.assignDueDate, form.submitDueDate, form.reviewDueDate];
  if (!days.every(isRealDay)) add('schedule', 'dates', 'Có mốc không phải là ngày hợp lệ.');
  const datesInOrder = form.startDate < form.assignDueDate && form.assignDueDate < form.submitDueDate
    && form.submitDueDate < form.reviewDueDate;
  if (!datesInOrder) add('schedule', 'dates', 'Các mốc phải theo thứ tự: bắt đầu < hạn giao bài < hạn nộp < hạn chấm.');
  if (!opened && form.startDate !== draftStart && startInPast(form, today)) add('schedule', 'startDate', START_IN_PAST_MESSAGE);
  if (opened) {
    if (!hasWords(form.objective)) add('info', 'objective', 'Đợt đã mở cần có mục tiêu.');
    if (form.departmentIds.length === 0) add('scope', 'departmentIds', 'Đợt đã mở cần ít nhất một bộ phận tham gia.');
    if (form.assignDueDate < today && form.departmentIds.some((id) => !opened.departmentIds.includes(id))) {
      add('scope', 'departmentIds', 'Hạn giao bài đã qua: lùi hạn giao bài trước khi thêm bộ phận.');
    }
    const earlier = form.assignDueDate < opened.assignDueDate || form.submitDueDate < opened.submitDueDate
      || form.reviewDueDate < opened.reviewDueDate;
    if (earlier && datesInOrder) add('schedule', 'dates', 'Đợt đã mở: các hạn chỉ được lùi về sau.');
  }
  return problems;
}

/**
 * What a step still needs before the wizard goes past it ("Tiếp", or a later step in the stepper): what stops a save on
 * that step, and the content it must have — a name and an objective, at least one department. Opening conditions that are
 * not content (an archived department still in a draft, a saved start day or assign due date already behind) are left to
 * the review step.
 */
export function stepGaps(step: WizardStep, form: CampaignForm, problems: FormProblem[]): FormProblem[] {
  const gaps = problems.filter((p) => p.step === step);
  const need = (field: string, message: string) => {
    if (!gaps.some((g) => g.field === field)) gaps.push({ step, field, message });
  };
  if (step === 'info') {
    if (!hasWords(form.name)) need('name', 'Nhập tên đợt.');
    if (!hasWords(form.objective)) need('objective', 'Nhập mục tiêu của đợt.');
  }
  if (step === 'scope' && form.departmentIds.length === 0) need('departmentIds', 'Chọn ít nhất một bộ phận tham gia.');
  return gaps;
}

/** Going from `from` to a later step `to`: the first step on the way that still has a gap, or null when the way is clear. */
export function blockedStep(from: WizardStep, to: WizardStep, form: CampaignForm, problems: FormProblem[]): WizardStep | null {
  const start = WIZARD_STEPS.findIndex((s) => s.id === from);
  const end = WIZARD_STEPS.findIndex((s) => s.id === to);
  for (let i = start; i < end; i += 1) {
    const id = WIZARD_STEPS[i]!.id;
    if (stepGaps(id, form, problems).length > 0) return id;
  }
  return null;
}

export type WizardStepState = 'done' | 'todo' | 'problem';

/**
 * What the wizard's stepper shows for a step: "problem" once the owner tried to save and the step holds one; "done" when
 * the owner has gone past it and nothing in it stops the save or the opening (`missing` = {@link missingItems} of a draft,
 * [] once opened); else "todo". `reached` = the furthest step opened so far (a saved campaign starts on the last one): a
 * step not reached yet is never done, even when its defaults would pass, and the review is never "done" by itself.
 */
export function wizardStepState(
  step: WizardStep, problems: FormProblem[], missing: MissingItem[], showProblems: boolean, reached: WizardStep = 'review',
): WizardStepState {
  if (showProblems && problems.some((p) => p.step === step)) return 'problem';
  const index = WIZARD_STEPS.findIndex((s) => s.id === step);
  const passed = step === 'review' ? false : index < WIZARD_STEPS.findIndex((s) => s.id === reached);
  if (!passed) return 'todo';
  return [...problems, ...missing].some((item) => item.step === step) ? 'todo' : 'done';
}

/**
 * Columns for `count` tiles when `maxColumns` fit side by side: one column fewer when that leaves the last row fuller
 * (6 tiles where 4 fit → 3 + 3, not 4 + 2), so the grid reads as a block. A list shorter than one row keeps every column
 * (its tiles stay their usual width, left-aligned); a tie keeps the wider grid.
 */
export function balancedColumns(count: number, maxColumns: number): number {
  const max = Math.max(1, Math.floor(maxColumns));
  if (max <= 2 || count < max - 1) return max;
  const empty = (columns: number) => (columns - (count % columns)) % columns;
  return empty(max - 1) < empty(max) ? max - 1 : max;
}

/**
 * What a draft still points at but the company no longer uses (a department archived since it was saved). The draft may
 * keep it; opening refuses it (server: CheckReferencesAsync).
 */
export interface StaleReferences {
  /** Names of the archived departments. */
  departments: string[];
}

export function staleReferences(form: Pick<CampaignForm, 'departmentIds'>, saved?: Pick<CampaignDetail, 'departments'>): StaleReferences {
  return {
    departments: (saved?.departments ?? []).filter((d) => d.archived && form.departmentIds.includes(d.departmentId)).map((d) => d.name),
  };
}

/** What a saved draft still needs before "Mở đợt" (the server answers CAMPAIGN_INCOMPLETE otherwise). */
export function missingToOpen(form: CampaignForm, today: string = todayInVietnam(), stale?: StaleReferences): string[] {
  return missingItems(form, today, stale).map((item) => item.label);
}

/** Something opening still needs, with the wizard step where it is fixed and a short name for a button. */
export interface MissingItem {
  label: string;
  short: string;
  step: WizardStep;
}

export function missingItems(form: CampaignForm, today: string = todayInVietnam(), stale?: StaleReferences): MissingItem[] {
  const missing: MissingItem[] = [];
  if (!hasWords(form.objective)) missing.push({ label: 'Mục tiêu của đợt', short: 'Mục tiêu', step: 'info' });
  if (form.departmentIds.length === 0) missing.push({ label: 'Ít nhất một bộ phận', short: 'Bộ phận', step: 'scope' });
  if (stale && stale.departments.length > 0) {
    missing.push({ label: `Bỏ bộ phận đã lưu trữ (${stale.departments.join(', ')})`, short: 'Bộ phận đã lưu trữ', step: 'scope' });
  }
  // a new start day moves the deadlines with it, so one item says both
  if (startInPast(form, today)) missing.push({ label: 'Ngày bắt đầu từ hôm nay trở đi', short: 'Ngày bắt đầu', step: 'schedule' });
  else if (form.assignDueDate < today) missing.push({ label: 'Hạn giao bài chưa qua', short: 'Hạn giao bài', step: 'schedule' });
  return missing;
}

/** The form the server receives: trimmed text. */
export function formForSave(form: CampaignForm): CampaignForm {
  return {
    ...form,
    name: form.name.trim(),
    objective: form.objective.trim(),
  };
}

/** Whole days between two Vietnam days (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** A new start day moves the three deadlines by the same number of days, so the phases keep their length. */
export function moveStart(form: CampaignForm, startDate: string): Pick<CampaignForm, 'startDate' | 'assignDueDate' | 'submitDueDate' | 'reviewDueDate'> {
  const shift = daysBetween(form.startDate, startDate);
  return {
    startDate,
    assignDueDate: addDays(form.assignDueDate, shift),
    submitDueDate: addDays(form.submitDueDate, shift),
    reviewDueDate: addDays(form.reviewDueDate, shift),
  };
}

/** Length of the three phases in days: heads assign, employees work, reviewers grade. */
export function phases(form: Pick<CampaignForm, 'startDate' | 'assignDueDate' | 'submitDueDate' | 'reviewDueDate'>) {
  return [
    { key: 'assign', label: 'Giao bài', days: daysBetween(form.startDate, form.assignDueDate) },
    { key: 'submit', label: 'Làm bài', days: daysBetween(form.assignDueDate, form.submitDueDate) },
    { key: 'review', label: 'Chấm', days: daysBetween(form.submitDueDate, form.reviewDueDate) },
  ];
}

/** One-click schedules, in days after the start: assign, submit, review (1 tháng = the default of a new campaign). */
export const SCHEDULE_PRESETS = [
  { id: '2w', label: '2 tuần', assign: 3, submit: 10, review: 14 },
  { id: '1m', label: '1 tháng', assign: 7, submit: 21, review: 30 },
  { id: '6w', label: '6 tuần', assign: 7, submit: 28, review: 42 },
] as const;

export type SchedulePreset = (typeof SCHEDULE_PRESETS)[number];
type Schedule = Pick<CampaignForm, 'startDate' | 'assignDueDate' | 'submitDueDate' | 'reviewDueDate'>;

export function applySchedulePreset(startDate: string, preset: SchedulePreset): Schedule {
  return {
    startDate,
    assignDueDate: addDays(startDate, preset.assign),
    submitDueDate: addDays(startDate, preset.submit),
    reviewDueDate: addDays(startDate, preset.review),
  };
}

/** The preset the dates follow, if any. */
export function schedulePresetOf(form: Schedule): SchedulePreset | undefined {
  return SCHEDULE_PRESETS.find((p) => {
    const dates = applySchedulePreset(form.startDate, p);
    return dates.assignDueDate === form.assignDueDate && dates.submitDueDate === form.submitDueDate && dates.reviewDueDate === form.reviewDueDate;
  });
}

/** Opened campaigns: only the name, objective, departments and later deadlines change (server rule). */
export function lockedOnceOpened(field: keyof CampaignForm): boolean {
  return !['name', 'objective', 'departmentIds', 'assignDueDate', 'submitDueDate', 'reviewDueDate'].includes(field);
}

/** What a page warns about before "Mở đợt": opening works, but somebody will have nothing or nobody to do it. */
export function openWarnings(departments: { name: string; hasActiveHead: boolean; headName?: string | null; archived?: boolean; eligibleCount: number }[],
  managersEligible: number): string[] {
  const names = (list: { name: string }[]) => list.map((d) => d.name).join(', ');
  const warnings: string[] = [];
  const empty = departments.filter((d) => d.eligibleCount === 0);
  if (empty.length === departments.length && managersEligible === 0) {
    warnings.push('Chưa ai học xong đủ khóa của vị trí mình. Ai học xong sau khi mở vẫn vào đợt.');
  } else if (empty.length > 0) {
    warnings.push(`Chưa có người để đánh giá: ${names(empty)}.`);
  }
  const headless = departments.filter((d) => !d.hasActiveHead && !headBlocked(d));
  if (headless.length > 0) warnings.push(`Chưa có trưởng phòng: ${names(headless)}. Sau khi mở, bạn chọn trưởng phòng hoặc làm thay.`);
  const blocked = departments.filter(headBlocked);
  if (blocked.length > 0) warnings.push(`Tài khoản trưởng phòng đang bị khóa: ${names(blocked)}. Sau khi mở, bạn cần làm thay.`);
  return warnings;
}

/** The server's reason. A refused form carries its reasons in `errors` under a general English message: they are shown. */
export function errorText(error: unknown, fallback = 'Có lỗi xảy ra. Vui lòng thử lại.'): string {
  const data = (error as { response?: { data?: { message?: string; errors?: { message?: string }[] } } })?.response?.data;
  if (data?.message === 'Validation failed.' && Array.isArray(data.errors)) {
    const reasons = [...new Set(data.errors.map((e) => e.message).filter(Boolean))];
    return reasons.length > 0 ? reasons.join(' ') : fallback;
  }
  return data?.message || fallback;
}

/** The machine code the server put in errors[0].message (e.g. CAMPAIGN_FIELD_LOCKED). */
export function errorCode(error: unknown): string | undefined {
  const data = (error as { response?: { data?: { errors?: { message?: string }[] } } })?.response?.data;
  const code = data?.errors?.[0]?.message;
  return code && /^[A-Z_]+$/.test(code) ? code : undefined;
}
