import type {
  CampaignCourse,
  CampaignDepartment,
  CampaignDetail,
  CampaignForm,
  CampaignListItem,
  CampaignStatus,
  EligiblePerson,
  TaskFlag,
  TaskKind,
  TaskStatus,
  TaskSummary,
} from '../../post-assessment.service';
import { CATEGORIES, COURSES } from './catalog';
import type { OrgData } from './types';
import type { MockAssignment, MockPaper } from './assessment-paper-logic';

/**
 * Đánh giá sau học in mock mode: the same rules as the backend (PostAssessmentEligibility, PostAssessmentCampaignForm,
 * PostAssessmentTasks), on the demo organization's data. Pure functions over OrgData.
 */

export interface MockPostAssessmentTask {
  id: string;
  kind: TaskKind;
  departmentId?: string;
  handledByOwner: boolean;
  status: TaskStatus;
  openedAt?: string;
  /** The paper being written or handed out (G2). */
  paper?: MockPaper | null;
  assignments?: MockAssignment[];
  /** Results published (G4), or the task skipped with its reason. */
  publishedAt?: string | null;
  skipReason?: string | null;
}

export interface MockPostAssessmentCampaign {
  id: string;
  name: string;
  objective: string;
  status: CampaignStatus;
  /** Left by a campaign saved before v3.23; never read. */
  completedFrom?: string | null;
  startDate: string;
  assignDueDate: string;
  submitDueDate: string;
  reviewDueDate: string;
  /** Left by a campaign saved before v3.23; never read. */
  courseCodes?: string[];
  departmentIds: string[];
  /** Requests to R&D or a DigiTalent mentor (G5). */
  supportRequests?: import('./assessment-grading-logic').MockSupportRequest[];
  tasks: MockPostAssessmentTask[];
  openedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  createdAt: string;
  updatedAt: string;
}

export class PostAssessmentRuleError extends Error {
  readonly status: 400 | 409;
  readonly code: string;
  readonly field: string;

  constructor(status: 400 | 409, message: string, code: string, field: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

export const MANAGERS_TASK_TITLE = 'Các trưởng phòng';

/** Course codes are shown canonical (M…); the demo catalog still uses the historical A… codes. */
export const canonicalCode = (code: string) => (/^[AM]\d-[FIA]$/i.test(code) ? `M${code.slice(1).toUpperCase()}` : code);

/** Instants in Vietnam time: the start at 00:00, a due date at 23:59:59 of its day. */
export const startOf = (day: string) => new Date(`${day}T00:00:00+07:00`).toISOString();
export const endOf = (day: string) => new Date(`${day}T23:59:59+07:00`).toISOString();
/** The Vietnam calendar day of an instant (UTC+7, no daylight saving). */
export const vietnamDay = (now: Date) => new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

/**
 * A campaign starts today or later (backend EnsureStartNotPast): checked on the day the owner picks; a draft kept while
 * its start went by is saved as it is and refused at "Mở đợt" (`passed`).
 */
export function ensureStartNotPast(startDate: string, now: Date, passed = false) {
  if (startDate < vietnamDay(now)) {
    throw new PostAssessmentRuleError(400, passed
      ? 'Ngày bắt đầu đã qua. Chọn ngày bắt đầu từ hôm nay rồi mở đợt.'
      : 'Ngày bắt đầu không được trước hôm nay.', 'CAMPAIGN_START_IN_PAST', 'startDate');
  }
}

const domainOf = (categoryId: string) => CATEGORIES.find((c) => c.id === categoryId);

export function catalogCourses(data: OrgData): CampaignCourse[] {
  return COURSES.filter((c) => c.status === 'PUBLISHED').map((c) => {
    const domain = domainOf(c.categoryId);
    return {
      code: canonicalCode(c.code),
      title: c.title,
      categoryId: c.categoryId,
      domainNumber: domain?.sortOrder ?? 0,
      domainName: domain?.name ?? '',
      tier: c.level,
      owned: c.level === 1 || Boolean(data.courseOrders?.includes(c.id)),
    };
  });
}

const ownerEmployeeIds = (data: OrgData) =>
  new Set(data.seedMembers.filter((m) => m.roles.includes('OWNER') && m.employeeId).map((m) => m.employeeId!));

const activeHeadIds = (data: OrgData) =>
  new Set(data.departments.filter((d) => d.status !== 'ARCHIVED' && d.managerEmployeeId).map((d) => d.managerEmployeeId!));

/**
 * Employee id → the courses they finished, for the people who finished every course they must learn (v3.23: backend
 * PostAssessmentEligibility, every course of the position). The mock has no position levels, so "must learn" = the
 * courses assigned to the person, as the mock course progress counts them. Any completion counts, even one cancelled later.
 */
function finishedPaths(data: OrgData) {
  const required = new Map<string, Set<string>>();
  const finished = new Map<string, Map<string, string>>();
  for (const assignment of data.assignments) {
    const course = COURSES.find((c) => c.id === assignment.courseId);
    if (!course) continue;
    const code = canonicalCode(course.code);
    required.set(assignment.employeeId, (required.get(assignment.employeeId) ?? new Set<string>()).add(code));
    const at = assignment.completedAt;
    if (!at) continue;
    const mine = finished.get(assignment.employeeId) ?? new Map<string, string>();
    if (!mine.has(code) || mine.get(code)! < at) mine.set(code, at);
    finished.set(assignment.employeeId, mine);
  }
  const done = new Map<string, Map<string, string>>();
  for (const [employeeId, codes] of required) {
    const mine = finished.get(employeeId);
    if (mine && [...codes].every((code) => mine.has(code))) done.set(employeeId, mine);
  }
  return done;
}

export interface Pools {
  departments: Map<string, CampaignDepartment & { eligible: EligiblePerson[] }>;
  managers: EligiblePerson[];
  managersNotCompleted: number;
}

/** Who a campaign may assess (backend PostAssessmentEligibility): every course they must learn finished, owners out, heads apart. */
export function eligibility(data: OrgData, departmentIds: string[]): Pools {
  const done = finishedPaths(data);
  const owners = ownerEmployeeIds(data);
  const heads = activeHeadIds(data);
  const titles = new Map(catalogCourses(data).map((c) => [c.code, c.title]));
  const candidates = data.employees.filter((e) => e.status === 'ACTIVE' && !owners.has(e.id));
  const person = (id: string): EligiblePerson => {
    const e = data.employees.find((x) => x.id === id)!;
    return {
      employeeId: e.id,
      hasPaper: false,
      fullName: e.fullName,
      employeeCode: e.employeeCode,
      departmentName: data.departments.find((d) => d.id === e.departmentId)?.name ?? '',
      positionName: data.positions.find((p) => p.id === e.jobPositionId)?.name ?? null,
      completed: [...(done.get(e.id) ?? new Map()).entries()].map(([code, completedAt]) => ({ code, title: titles.get(code) ?? code, completedAt })),
    };
  };
  const byName = (a: EligiblePerson, b: EligiblePerson) => a.fullName.localeCompare(b.fullName, 'vi');

  const departments = new Map<string, CampaignDepartment & { eligible: EligiblePerson[] }>();
  for (const id of departmentIds) {
    const department = data.departments.find((d) => d.id === id);
    if (!department) continue;
    const members = candidates.filter((e) => e.departmentId === id);
    const regular = members.filter((e) => !heads.has(e.id));
    const head = data.employees.find((e) => e.id === department.managerEmployeeId);
    const eligible = regular.filter((e) => done.has(e.id)).map((e) => person(e.id)).sort(byName);
    departments.set(id, {
      departmentId: id,
      name: department.name,
      archived: department.status === 'ARCHIVED',
      headEmployeeId: department.managerEmployeeId ?? null,
      headName: head?.fullName ?? null,
      hasActiveHead: Boolean(head && head.status === 'ACTIVE' && department.status !== 'ARCHIVED'),
      eligibleCount: eligible.length,
      notCompletedCount: regular.length - eligible.length,
      headsElsewhereCount: members.filter((e) => heads.has(e.id)).length,
      eligible,
    });
  }

  const participating = new Set(departmentIds);
  const headPeople = candidates.filter((e) => heads.has(e.id) && (participating.has(e.departmentId)
    || data.departments.some((d) => d.managerEmployeeId === e.id && d.status !== 'ARCHIVED' && participating.has(d.id))));
  return {
    departments,
    managers: headPeople.filter((e) => done.has(e.id)).map((e) => person(e.id)).sort(byName),
    managersNotCompleted: headPeople.filter((e) => !done.has(e.id)).length,
  };
}

/** Server rules of the form (backend PostAssessmentCampaignForm.CheckAsync). */
export function checkForm(data: OrgData, form: CampaignForm, keptDepartmentIds: string[] = []): CampaignForm {
  const { startDate, assignDueDate, submitDueDate, reviewDueDate } = form;
  if (!(startDate < assignDueDate && assignDueDate < submitDueDate && submitDueDate < reviewDueDate)) {
    throw new PostAssessmentRuleError(400, 'Các mốc phải theo thứ tự: ngày bắt đầu < hạn giao bài < hạn nộp < hạn chấm.', 'CAMPAIGN_DATES_INVALID', 'dates');
  }
  const departmentIds = [...new Set(form.departmentIds)];
  for (const id of departmentIds) {
    const department = data.departments.find((d) => d.id === id);
    if (!department || (department.status === 'ARCHIVED' && !keptDepartmentIds.includes(id))) {
      throw new PostAssessmentRuleError(400, 'Có bộ phận không thuộc doanh nghiệp hoặc đã lưu trữ.', 'DEPARTMENT_INVALID', 'departmentIds');
    }
  }
  return {
    ...form,
    name: form.name.trim(),
    objective: (form.objective ?? '').trim(),
    departmentIds,
  };
}

const REAL_DAY = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (day: unknown) => typeof day === 'string' && REAL_DAY.test(day) && day >= '2000-01-01' && day <= '2100-12-31';
export const hasWords = (text: string | null | undefined) => /[\p{L}\p{Nd}]/u.test(text ?? '');

/** What the backend's validators refuse before any rule (PostAssessmentCampaignFormValidator): the reason, or undefined. */
export function invalidForm(form: CampaignForm): { field: string; message: string } | undefined {
  if (!hasWords(form.name)) return { field: 'name', message: 'Nhập tên đợt.' };
  if (form.name.length > 200) return { field: 'name', message: 'Tên đợt tối đa 200 ký tự.' };
  if ((form.objective ?? '').length > 4000) return { field: 'objective', message: 'Mục tiêu tối đa 4000 ký tự.' };
  if (![form.startDate, form.assignDueDate, form.submitDueDate, form.reviewDueDate].every(realDay)) return { field: 'dates', message: 'Ngày không hợp lệ.' };
  return undefined;
}

const nameKey = (name: string) => name.normalize('NFC').trim().split(/\s+/).join(' ').toLocaleUpperCase('vi');

/** Two campaigns still in use never share a name (backend EnsureNameIsFreeAsync). */
export function ensureNameIsFree(data: OrgData, name: string, campaign?: MockPostAssessmentCampaign) {
  const taken = (data.postAssessments ?? []).some((c) => c.id !== campaign?.id && nameKey(c.name) === nameKey(name)
    && (c.status === 'DRAFT' || c.status === 'SCHEDULED' || c.status === 'OPEN'));
  if (taken) {
    throw new PostAssessmentRuleError(409, `Đã có đợt tên “${name.trim()}”. Đặt tên khác để trưởng phòng phân biệt được.`, 'CAMPAIGN_NAME_TAKEN', 'name');
  }
}

export const sameName = (a: string, b: string) => nameKey(a) === nameKey(b);

/** "Mở đợt" checks the draft's departments again: one may have been archived since (backend CheckReferencesAsync). */
export function checkReferences(data: OrgData, campaign: MockPostAssessmentCampaign) {
  const archived = data.departments.filter((d) => campaign.departmentIds.includes(d.id) && d.status === 'ARCHIVED').map((d) => d.name);
  if (archived.length > 0) {
    throw new PostAssessmentRuleError(400, `Bộ phận đã lưu trữ: ${archived.join(', ')}. Bỏ khỏi đợt rồi mở.`, 'DEPARTMENT_INVALID', 'departmentIds');
  }
}

/** A department with a live task of a running campaign is not archived (backend ArchiveDepartmentUseCase). */
export function inRunningAssessment(data: OrgData, departmentId: string): boolean {
  return (data.postAssessments ?? []).some((c) => c.tasks.some((t) => t.departmentId === departmentId
    && (t.status === 'WAITING' || t.status === 'OPEN' || t.status === 'ASSIGNED')));
}

/**
 * An opened campaign: name, objective, departments, later deadlines only; it keeps an objective and a department, and a
 * department joins only while the assign due date is ahead (backend ApplyOpened).
 */
export function applyOpened(campaign: MockPostAssessmentCampaign, form: CampaignForm, now: Date) {
  if (campaign.startDate !== form.startDate) {
    throw new PostAssessmentRuleError(409, 'Đợt đã mở: không đổi được ngày bắt đầu.', 'CAMPAIGN_FIELD_LOCKED', 'campaign');
  }
  if (form.assignDueDate < campaign.assignDueDate || form.submitDueDate < campaign.submitDueDate || form.reviewDueDate < campaign.reviewDueDate) {
    throw new PostAssessmentRuleError(400, 'Đợt đã mở: các hạn chỉ được lùi về sau.', 'CAMPAIGN_DATES_INVALID', 'dates');
  }
  if (!hasWords(form.objective)) throw new PostAssessmentRuleError(400, 'Đợt đã mở cần có mục tiêu.', 'CAMPAIGN_INCOMPLETE', 'objective');
  if (form.departmentIds.length === 0) {
    throw new PostAssessmentRuleError(400, 'Đợt đã mở cần ít nhất một bộ phận tham gia.', 'CAMPAIGN_INCOMPLETE', 'departmentIds');
  }
  if (form.departmentIds.some((id) => !campaign.departmentIds.includes(id)) && new Date(endOf(form.assignDueDate)).getTime() <= now.getTime()) {
    throw new PostAssessmentRuleError(400, 'Hạn giao bài đã qua: lùi hạn giao bài trước khi thêm bộ phận, để trưởng phòng còn thời gian giao bài.',
      'CAMPAIGN_DATES_INVALID', 'departmentIds');
  }
  campaign.name = form.name;
  campaign.objective = form.objective;
  campaign.assignDueDate = form.assignDueDate;
  campaign.submitDueDate = form.submitDueDate;
  campaign.reviewDueDate = form.reviewDueDate;
  campaign.departmentIds = form.departmentIds;
}

/** One task per department + the MANAGERS task (backend PostAssessmentTasks.Sync). Returns the tasks that just opened. */
export function syncTasks(campaign: MockPostAssessmentCampaign, now: string, newId: () => string): MockPostAssessmentTask[] {
  const active: TaskStatus = campaign.status === 'OPEN' ? 'OPEN' : 'WAITING';
  const opened: MockPostAssessmentTask[] = [];
  const activate = (task: MockPostAssessmentTask) => {
    task.status = active;
    task.openedAt = active === 'OPEN' ? now : undefined;
    if (active === 'OPEN') opened.push(task);
  };
  for (const task of campaign.tasks.filter((t) => t.kind === 'DEPARTMENT')) {
    const keep = Boolean(task.departmentId && campaign.departmentIds.includes(task.departmentId));
    if (!keep && task.status !== 'CANCELLED') {
      if (task.status === 'ASSIGNED' || task.status === 'PUBLISHED') {
        throw new PostAssessmentRuleError(409, 'Bộ phận này đã được giao bài trong đợt, không bỏ ra được.', 'DEPARTMENT_IN_USE', 'departmentIds');
      }
      task.status = 'CANCELLED';
    } else if (keep && task.status === 'CANCELLED') {
      task.handledByOwner = false; // it starts over with the department's head
      activate(task);
    }
  }
  for (const departmentId of campaign.departmentIds.filter((id) => !campaign.tasks.some((t) => t.departmentId === id))) {
    const task: MockPostAssessmentTask = { id: newId(), kind: 'DEPARTMENT', departmentId, handledByOwner: false, status: active };
    activate(task);
    campaign.tasks.push(task);
  }
  if (!campaign.tasks.some((t) => t.kind === 'MANAGERS')) {
    const task: MockPostAssessmentTask = { id: newId(), kind: 'MANAGERS', handledByOwner: false, status: active };
    activate(task);
    campaign.tasks.push(task);
  }
  return opened;
}

export function flagsOf(data: OrgData, campaign: MockPostAssessmentCampaign, task: MockPostAssessmentTask, now: Date): TaskFlag[] {
  const live = (campaign.status === 'SCHEDULED' || campaign.status === 'OPEN')
    && (task.status === 'WAITING' || task.status === 'OPEN' || task.status === 'ASSIGNED');
  if (!live) return [];
  const late = now.getTime() > new Date(endOf(campaign.assignDueDate)).getTime();
  if (late && task.status !== 'ASSIGNED') {
    // nobody to assess once the assign due date is behind: nothing is left to hand out
    const pools = eligibility(data, campaign.departmentIds);
    const people = task.kind === 'MANAGERS' ? pools.managers.length : pools.departments.get(task.departmentId ?? '')?.eligibleCount ?? 0;
    if (people === 0) return [];
  }
  const flags: TaskFlag[] = [];
  if (task.kind === 'DEPARTMENT' && !task.handledByOwner && !headOf(data, task.departmentId)?.active) flags.push('NO_MANAGER');
  if (task.status === 'OPEN' && late) flags.push('ASSIGN_OVERDUE');
  return flags;
}

export function headOf(data: OrgData, departmentId: string | undefined) {
  const department = data.departments.find((d) => d.id === departmentId);
  const head = data.employees.find((e) => e.id === department?.managerEmployeeId);
  if (!department) return undefined;
  return {
    departmentName: department.name,
    employeeId: head?.id,
    name: head?.fullName,
    active: Boolean(head && head.status === 'ACTIVE' && department.status !== 'ARCHIVED'),
  };
}

export function taskSummary(data: OrgData, campaign: MockPostAssessmentCampaign, task: MockPostAssessmentTask, pools: Pools, now: Date): TaskSummary {
  const head = headOf(data, task.departmentId);
  const handler: TaskSummary['handler'] = task.kind === 'MANAGERS' || task.handledByOwner
    ? { kind: 'OWNER' }
    : head?.active
      ? { kind: 'MANAGER', employeeId: head.employeeId, name: head.name }
      : { kind: 'NONE', employeeId: head?.employeeId ?? null, name: head?.name ?? null };
  return {
    id: task.id,
    campaignId: campaign.id,
    kind: task.kind,
    departmentId: task.departmentId ?? null,
    title: task.kind === 'MANAGERS' ? MANAGERS_TASK_TITLE : head?.departmentName ?? '',
    status: task.status,
    handledByOwner: task.handledByOwner,
    handler,
    eligibleCount: task.kind === 'MANAGERS' ? pools.managers.length : pools.departments.get(task.departmentId ?? '')?.eligibleCount ?? 0,
    openedAt: task.openedAt ?? null,
    flags: flagsOf(data, campaign, task, now),
    assignedCount: (task.assignments ?? []).filter((a) => a.status !== 'CANCELLED').length,
    submittedCount: (task.assignments ?? []).filter((a) => ['SUBMITTED', 'GRADED', 'PASSED', 'FAILED'].includes(a.status)).length,
    gradedCount: (task.assignments ?? []).filter((a) => ['GRADED', 'PASSED', 'FAILED'].includes(a.status)).length,
    publishedAt: task.publishedAt ?? null,
    skipReason: task.skipReason ?? null,
  };
}

/** Courses some of these people finished (backend PostAssessmentCampaignReader.CoursesOfAsync), domain then level. */
export function coursesOf(data: OrgData, people: EligiblePerson[]): CampaignCourse[] {
  const codes = new Set(people.flatMap((p) => p.completed.map((c) => c.code)));
  return catalogCourses(data)
    .filter((c) => codes.has(c.code))
    .sort((a, b) => a.domainNumber - b.domainNumber || a.tier - b.tier);
}

/** Courses the people of one task finished (backend PostAssessmentCampaignReader.TaskCoursesAsync). */
export function taskCourses(data: OrgData, campaign: MockPostAssessmentCampaign, task: MockPostAssessmentTask): CampaignCourse[] {
  const pools = eligibility(data, task.departmentId ? [task.departmentId] : campaign.departmentIds);
  const people = task.kind === 'MANAGERS' ? pools.managers : pools.departments.get(task.departmentId ?? '')?.eligible ?? [];
  return coursesOf(data, people);
}

export function campaignDetail(data: OrgData, campaign: MockPostAssessmentCampaign, owner: boolean, visibleTaskIds: Set<string> | null, now: Date): CampaignDetail {
  const pools = eligibility(data,
    [...new Set([...campaign.departmentIds, ...campaign.tasks.flatMap((t) => (t.departmentId ? [t.departmentId] : []))])]);
  const editable = campaign.status === 'DRAFT' || campaign.status === 'SCHEDULED' || campaign.status === 'OPEN';
  return {
    id: campaign.id,
    name: campaign.name,
    objective: campaign.objective,
    status: campaign.status,
    startDate: campaign.startDate,
    assignDueDate: campaign.assignDueDate,
    submitDueDate: campaign.submitDueDate,
    reviewDueDate: campaign.reviewDueDate,
    startsAt: startOf(campaign.startDate),
    assignDueAt: endOf(campaign.assignDueDate),
    submitDueAt: endOf(campaign.submitDueDate),
    reviewDueAt: endOf(campaign.reviewDueDate),
    openedAt: campaign.openedAt ?? null,
    closedAt: null,
    cancelledAt: campaign.cancelledAt ?? null,
    cancelReason: campaign.cancelReason ?? null,
    createdAt: campaign.createdAt,
    updatedAt: campaign.updatedAt,
    departments: owner
      ? campaign.departmentIds.map((id) => pools.departments.get(id)).filter((d): d is NonNullable<typeof d> => Boolean(d))
        .map(({ eligible: _eligible, ...department }) => department)
        .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      : [],
    tasks: campaign.tasks
      .filter((t) => t.status !== 'CANCELLED' && (visibleTaskIds === null || visibleTaskIds.has(t.id)))
      .map((t) => taskSummary(data, campaign, t, pools, now))
      .sort((a, b) => (a.kind === 'MANAGERS' ? 1 : 0) - (b.kind === 'MANAGERS' ? 1 : 0) || a.title.localeCompare(b.title, 'vi')),
    managersEligibleCount: owner ? pools.managers.length : 0,
    managersNotCompletedCount: owner ? pools.managersNotCompleted : 0,
    canManage: owner,
    fieldsLocked: campaign.status !== 'DRAFT',
    canEdit: owner && editable,
    canOpen: owner && campaign.status === 'DRAFT',
    canCancel: owner && (campaign.status === 'SCHEDULED' || campaign.status === 'OPEN'),
    canArchive: owner && (campaign.status === 'DRAFT' || campaign.status === 'CLOSED' || campaign.status === 'CANCELLED'),
  };
}

export function listItem(data: OrgData, campaign: MockPostAssessmentCampaign, visibleTaskIds: Set<string> | null, owner: boolean, now: Date): CampaignListItem {
  const tasks = campaign.tasks.filter((t) => t.status !== 'CANCELLED' && (visibleTaskIds === null || visibleTaskIds.has(t.id)));
  const count = (status: TaskStatus) => tasks.filter((t) => t.status === status).length;
  return {
    id: campaign.id,
    name: campaign.name,
    status: campaign.status,
    startsAt: startOf(campaign.startDate),
    assignDueAt: endOf(campaign.assignDueDate),
    submitDueAt: endOf(campaign.submitDueDate),
    reviewDueAt: endOf(campaign.reviewDueDate),
    departmentCount: campaign.departmentIds.length,
    departmentNames: data.departments.filter((d) => campaign.departmentIds.includes(d.id)).map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, 'vi')),
    tasks: { total: tasks.length, waiting: count('WAITING'), open: count('OPEN'), assigned: count('ASSIGNED'), skipped: count('SKIPPED'), published: count('PUBLISHED') },
    attentionCount: owner ? tasks.filter((t) => flagsOf(data, campaign, t, now).length > 0).length : 0,
    openedAt: campaign.openedAt ?? null,
    createdAt: campaign.createdAt,
    updatedAt: campaign.updatedAt,
  };
}
