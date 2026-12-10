import type {
  CampaignDetail,
  CampaignForm,
  CampaignStatus,
  CriterionInput,
  Rubric,
  TaskFlag,
  TaskStatus,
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

/** Problems that stop a save (the server refuses the same). */
export function formProblems(form: CampaignForm): FormProblem[] {
  const problems: FormProblem[] = [];
  const add = (step: WizardStep, field: string, message: string) => problems.push({ step, field, message });
  if (!form.name.trim()) add('info', 'name', 'Nhập tên đợt.');
  if (form.name.trim().length > LIMITS.name) add('info', 'name', `Tên đợt tối đa ${LIMITS.name} ký tự.`);
  if (form.objective.trim().length > LIMITS.objective) add('info', 'objective', `Mục tiêu tối đa ${LIMITS.objective} ký tự.`);
  if (form.courseCodes.length > LIMITS.courses) add('scope', 'courseCodes', `Tối đa ${LIMITS.courses} khóa học.`);
  if (form.completedFrom && form.completedFrom > form.startDate) {
    add('scope', 'completedFrom', 'Ngày hoàn thành khóa phải trước ngày bắt đầu đợt.');
  }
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
  return problems;
}

/** What a saved draft still needs before "Mở đợt" (the server answers CAMPAIGN_INCOMPLETE otherwise). */
export function missingToOpen(form: CampaignForm, today: string = todayInVietnam()): string[] {
  const missing: string[] = [];
  if (!form.objective.trim()) missing.push('Mục tiêu của đợt');
  if (form.courseCodes.length === 0) missing.push('Ít nhất một khóa học');
  if (form.departmentIds.length === 0) missing.push('Ít nhất một bộ phận');
  if (form.criteria.length === 0) missing.push('Ít nhất một tiêu chí');
  if (form.assignDueDate < today) missing.push('Hạn giao bài chưa qua');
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

/** Which wizard steps hold what opening needs (a tick in the stepper). The review step is done when the rest are. */
export function stepsDone(form: CampaignForm): Record<WizardStep, boolean> {
  const problems = formProblems(form);
  const clean = (step: WizardStep) => !problems.some((p) => p.step === step);
  const info = Boolean(form.name.trim() && form.objective.trim()) && clean('info');
  const scope = form.courseCodes.length > 0 && form.departmentIds.length > 0 && clean('scope');
  const schedule = form.criteria.length > 0 && clean('schedule');
  return { info, scope, schedule, review: info && scope && schedule };
}

export interface CriterionSuggestion {
  competencyId: string;
  code: string;
  name: string;
  domainNumber: number;
  /** The highest level of the chosen courses in the competency's domain. */
  targetLevel: number;
}

/**
 * Criteria worth adding: the competencies of the domains the chosen courses teach (a course of domain x covers its
 * competencies x.k), at the level of the highest chosen course of that domain, minus those already used.
 */
export function suggestCriteria(
  domains: { categoryId: string; number: number; competencies: { id: string; code: string; name: string }[] }[],
  courseLevels: Map<string, number>,
  used: string[],
): CriterionSuggestion[] {
  return domains
    .filter((d) => courseLevels.has(d.categoryId))
    .sort((a, b) => a.number - b.number)
    .flatMap((d) => d.competencies
      .filter((c) => !used.includes(c.id))
      .map((c) => ({ competencyId: c.id, code: c.code, name: c.name, domainNumber: d.number, targetLevel: courseLevels.get(d.categoryId)! })));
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

/** "Chọn cả mức X": toggles every owned course of a level (adds them all unless every one is already chosen). */
export function toggleLevel(selected: string[], rows: CourseRow[], tier: number): string[] {
  const owned = rows.map((r) => r.cells[tier - 1]).filter((c): c is CourseCell => Boolean(c?.owned)).map((c) => c.code);
  const all = owned.length > 0 && owned.every((code) => selected.includes(code));
  return all ? selected.filter((code) => !owned.includes(code)) : [...new Set([...selected, ...owned])];
}

export function errorText(error: unknown, fallback = 'Có lỗi xảy ra. Vui lòng thử lại.'): string {
  const data = (error as { response?: { data?: { message?: string; errors?: { message?: string }[] } } })?.response?.data;
  return data?.message || fallback;
}

/** The machine code the server put in errors[0].message (e.g. CAMPAIGN_FIELD_LOCKED). */
export function errorCode(error: unknown): string | undefined {
  const data = (error as { response?: { data?: { errors?: { message?: string }[] } } })?.response?.data;
  const code = data?.errors?.[0]?.message;
  return code && /^[A-Z_]+$/.test(code) ? code : undefined;
}
