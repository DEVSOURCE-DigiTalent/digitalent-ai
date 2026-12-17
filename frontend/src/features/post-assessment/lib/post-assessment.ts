import type {
  CampaignDetail,
  CampaignForm,
  CampaignListItem,
  CampaignStatus,
  CampaignStatusCounts,
  CriterionInput,
  FormOptions,
  Rubric,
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

export const LIMITS = { name: 200, objective: 4000, courses: 18, criteria: 24, rubricText: 2000 } as const;
export const DEFAULT_PASS_PERCENT = 70;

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
      return { title: `${formatDay(c.startsAt)} – ${formatDay(c.reviewDueAt)}`, tone: 'muted', reached: null };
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
    courseCodes: [],
    completedFrom: null,
    departmentIds: [],
    startDate: today,
    assignDueDate: addDays(today, 7),
    submitDueDate: addDays(today, 21),
    reviewDueDate: addDays(today, 30),
    passPercent: DEFAULT_PASS_PERCENT,
    criteria: [],
  };
}

/** The form of a saved campaign, sent back unchanged where an opened campaign locks it. */
export function formFromDetail(detail: CampaignDetail): CampaignForm {
  return {
    name: detail.name,
    objective: detail.objective,
    courseCodes: detail.courses.map((c) => c.code),
    completedFrom: detail.completedFrom ?? null,
    // an archived department already in the campaign may stay (the server keeps it), it cannot be added again
    departmentIds: detail.departments.map((d) => d.departmentId),
    startDate: detail.startDate,
    assignDueDate: detail.assignDueDate,
    submitDueDate: detail.submitDueDate,
    reviewDueDate: detail.reviewDueDate,
    passPercent: detail.passPercent,
    criteria: detail.criteria.map((c) => ({ competencyId: c.competencyId, targetLevel: c.targetLevel, rubric: c.rubric })),
  };
}

export function emptyRubric(): Rubric {
  return { levels: LEVELS.map((l) => ({ level: l.value, description: '' })), guidance: '' };
}

/** What the server stores: trimmed, levels without text dropped, sorted by level. */
export function normalizeRubric(rubric: Rubric | undefined | null): Rubric {
  const levels = (rubric?.levels ?? [])
    .map((l) => ({ level: l.level, description: l.description.trim() }))
    .filter((l) => l.description.length > 0)
    .sort((a, b) => a.level - b.level);
  const guidance = rubric?.guidance?.trim();
  return { levels, guidance: guidance ? guidance : null };
}

/** Each of the 3 levels, with an empty text where the rubric has none (for the editor). */
export function rubricForEditing(rubric: Rubric | undefined | null): Rubric {
  return {
    levels: LEVELS.map((l) => ({ level: l.value, description: rubric?.levels.find((x) => x.level === l.value)?.description ?? '' })),
    guidance: rubric?.guidance ?? '',
  };
}

export type WizardStep = 'info' | 'scope' | 'schedule' | 'review';

export const WIZARD_STEPS: { id: WizardStep; label: string }[] = [
  { id: 'info', label: 'Thông tin' },
  { id: 'scope', label: 'Khóa & đối tượng' },
  { id: 'schedule', label: 'Thời gian & tiêu chí' },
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

/** Problems that stop a save (the server refuses the same). `opened` = the saved values once the campaign is opened. */
export function formProblems(form: CampaignForm, opened?: SavedCampaign, today: string = todayInVietnam()): FormProblem[] {
  const problems: FormProblem[] = [];
  const add = (step: WizardStep, field: string, message: string) => problems.push({ step, field, message });
  if (!hasWords(form.name)) add('info', 'name', 'Nhập tên đợt.');
  if (form.name.trim().length > LIMITS.name) add('info', 'name', `Tên đợt tối đa ${LIMITS.name} ký tự.`);
  if (form.objective.trim().length > LIMITS.objective) add('info', 'objective', `Mục tiêu tối đa ${LIMITS.objective} ký tự.`);
  if (form.courseCodes.length > LIMITS.courses) add('scope', 'courseCodes', `Tối đa ${LIMITS.courses} khóa học.`);
  if (form.completedFrom && form.completedFrom > form.startDate) {
    add('scope', 'completedFrom', 'Ngày học xong khóa không được sau ngày bắt đầu đợt.');
  }
  const days = [form.startDate, form.assignDueDate, form.submitDueDate, form.reviewDueDate];
  if (!days.every(isRealDay)) add('schedule', 'dates', 'Có mốc không phải là ngày hợp lệ.');
  if (form.completedFrom && !isRealDay(form.completedFrom)) add('scope', 'completedFrom', 'Ngày học xong khóa không hợp lệ.');
  const datesInOrder = form.startDate < form.assignDueDate && form.assignDueDate < form.submitDueDate
    && form.submitDueDate < form.reviewDueDate;
  if (!datesInOrder) add('schedule', 'dates', 'Các mốc phải theo thứ tự: bắt đầu < hạn giao bài < hạn nộp < hạn chấm.');
  if (!Number.isInteger(form.passPercent) || form.passPercent < 1 || form.passPercent > 100) {
    add('schedule', 'passPercent', 'Ngưỡng đạt từ 1 đến 100%.');
  }
  if (form.criteria.length > LIMITS.criteria) add('schedule', 'criteria', `Tối đa ${LIMITS.criteria} tiêu chí.`);
  const seen = new Set<string>();
  form.criteria.forEach((c, index) => {
    if (!c.competencyId) add('schedule', `criteria.${index}`, `Tiêu chí ${index + 1}: chọn năng lực.`);
    else if (seen.has(c.competencyId)) add('schedule', `criteria.${index}`, `Tiêu chí ${index + 1}: năng lực này đã có ở tiêu chí khác.`);
    seen.add(c.competencyId);
    const tooLong = c.rubric.levels.some((l) => l.description.length > LIMITS.rubricText)
      || (c.rubric.guidance ?? '').length > LIMITS.rubricText;
    if (tooLong) add('schedule', `criteria.${index}`, `Tiêu chí ${index + 1}: mỗi mô tả tối đa ${LIMITS.rubricText} ký tự.`);
  });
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

export type WizardStepState = 'done' | 'todo' | 'problem';

/**
 * What the wizard's stepper shows for a step: "problem" once the owner tried to save and the step holds one; "done" when
 * nothing in it stops the save or the opening (`missing` = {@link missingItems} of a draft, [] once opened); else "todo".
 * The review is done when every other step is.
 */
export function wizardStepState(step: WizardStep, problems: FormProblem[], missing: MissingItem[], showProblems: boolean): WizardStepState {
  if (showProblems && problems.some((p) => p.step === step)) return 'problem';
  const left = [...problems, ...missing].filter((item) => step === 'review' || item.step === step);
  return left.length === 0 ? 'done' : 'todo';
}

/**
 * What a draft still points at but the company no longer uses (a department archived, a competency gone from the framework
 * since it was saved). The draft may keep them; opening refuses them (server: CheckReferencesAsync).
 */
export interface StaleReferences {
  /** Names of the archived departments. */
  departments: string[];
  criteria: number;
}

export function staleReferences(form: Pick<CampaignForm, 'departmentIds' | 'criteria'>, options: Pick<FormOptions, 'domains'>,
  saved?: Pick<CampaignDetail, 'departments'>): StaleReferences {
  const known = new Set(options.domains.flatMap((d) => d.competencies.map((c) => c.id)));
  return {
    departments: (saved?.departments ?? []).filter((d) => d.archived && form.departmentIds.includes(d.departmentId)).map((d) => d.name),
    criteria: form.criteria.filter((c) => c.competencyId && !known.has(c.competencyId)).length,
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
  if (form.courseCodes.length === 0) missing.push({ label: 'Ít nhất một khóa học', short: 'Khóa học', step: 'scope' });
  if (form.departmentIds.length === 0) missing.push({ label: 'Ít nhất một bộ phận', short: 'Bộ phận', step: 'scope' });
  if (stale && stale.departments.length > 0) {
    missing.push({ label: `Bỏ bộ phận đã lưu trữ (${stale.departments.join(', ')})`, short: 'Bộ phận đã lưu trữ', step: 'scope' });
  }
  if (form.criteria.length === 0) missing.push({ label: 'Ít nhất một tiêu chí', short: 'Tiêu chí', step: 'schedule' });
  if (stale && stale.criteria > 0) {
    missing.push({ label: `Bỏ ${stale.criteria} tiêu chí không còn trong Khung năng lực số`, short: 'Tiêu chí không còn dùng', step: 'schedule' });
  }
  if (form.assignDueDate < today) missing.push({ label: 'Hạn giao bài chưa qua', short: 'Hạn giao bài', step: 'schedule' });
  return missing;
}

/** The form the server receives: trimmed text, normalized rubrics. */
export function formForSave(form: CampaignForm): CampaignForm {
  return {
    ...form,
    name: form.name.trim(),
    objective: form.objective.trim(),
    completedFrom: form.completedFrom || null,
    criteria: form.criteria.map((c): CriterionInput => ({ ...c, rubric: normalizeRubric(c.rubric) })),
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

/** "TT02-1.1" → "1.1" (the framework is the same everywhere on these screens). */
export const shortCompetencyCode = (code: string) => code.replace(/^TT02-/, '');

/** Criteria in the framework's order (domain, then competency), whatever order they were ticked in. */
export function orderCriteria<T extends { competencyId: string }>(criteria: T[], domains: { number: number; competencies: { id: string }[] }[]): T[] {
  const rank = new Map<string, number>();
  [...domains].sort((a, b) => a.number - b.number)
    .forEach((d, di) => d.competencies.forEach((c, ci) => rank.set(c.id, di * 1000 + ci)));
  return [...criteria].sort((a, b) => (rank.get(a.competencyId) ?? 1e9) - (rank.get(b.competencyId) ?? 1e9));
}

export const hasRubricText = (rubric: Rubric | undefined | null) =>
  Boolean(rubric?.levels.some((l) => l.description.trim()) || rubric?.guidance?.trim());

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

/** Courses grouped domain × level for the picker; a domain row has at most one course per level. */
export interface CourseCell {
  code: string;
  title: string;
  tier: number;
  owned: boolean;
}

export interface CourseRow {
  categoryId: string;
  domainNumber: number;
  domainName: string;
  cells: (CourseCell | null)[];
}

export function courseGrid(courses: { code: string; title: string; categoryId: string; domainNumber: number; domainName: string; tier: number; owned: boolean }[]): CourseRow[] {
  const rows = new Map<string, CourseRow>();
  for (const course of courses) {
    const row = rows.get(course.categoryId) ?? {
      categoryId: course.categoryId,
      domainNumber: course.domainNumber,
      domainName: course.domainName,
      cells: [null, null, null],
    };
    if (course.tier >= 1 && course.tier <= 3) {
      row.cells[course.tier - 1] = { code: course.code, title: course.title, tier: course.tier, owned: course.owned };
    }
    rows.set(course.categoryId, row);
  }
  return [...rows.values()].sort((a, b) => a.domainNumber - b.domainNumber);
}

const ownedAt = (rows: CourseRow[], tier: number) =>
  rows.map((r) => r.cells[tier - 1]).filter((c): c is CourseCell => Boolean(c?.owned)).map((c) => c.code);

/** "Chọn cả mức X": toggles every owned course of a level (adds them all unless every one is already chosen). */
export function toggleLevel(selected: string[], rows: CourseRow[], tier: number): string[] {
  const owned = ownedAt(rows, tier);
  const all = owned.length > 0 && owned.every((code) => selected.includes(code));
  return all ? selected.filter((code) => !owned.includes(code)) : [...new Set([...selected, ...owned])];
}

/** The level's "select all" box: nothing bought at that level, or none / some / all of its owned courses chosen. */
export function levelState(selected: string[], rows: CourseRow[], tier: number): 'none-owned' | 'none' | 'some' | 'all' {
  const owned = ownedAt(rows, tier);
  if (owned.length === 0) return 'none-owned';
  const picked = owned.filter((code) => selected.includes(code)).length;
  return picked === 0 ? 'none' : picked === owned.length ? 'all' : 'some';
}

/** What a page warns about before "Mở đợt": opening works, but somebody will have nothing or nobody to do it. */
export function openWarnings(departments: { name: string; hasActiveHead: boolean; headName?: string | null; archived?: boolean; eligibleCount: number }[],
  managersEligible: number): string[] {
  const names = (list: { name: string }[]) => list.map((d) => d.name).join(', ');
  const warnings: string[] = [];
  const empty = departments.filter((d) => d.eligibleCount === 0);
  if (empty.length === departments.length && managersEligible === 0) {
    warnings.push('Chưa ai học xong các khóa đã chọn. Người học xong sau khi mở vẫn được tính vào đợt.');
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
