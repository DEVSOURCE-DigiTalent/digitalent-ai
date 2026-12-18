import apiClient from './api-client';
import type { ApiResponse, PagedList } from '@/types/api';
import type { Assignment, PaperSummary } from './assessment-paper.service';

/**
 * Đánh giá sau học (`/post-assessments`, spec docs/specs/2026-12-07-post-learning-assessment.md).
 * The owner's campaigns (draft → opened → tasks per department) and the department heads' tasks; the papers are in
 * `assessment-paper.service.ts`.
 */
export type CampaignStatus = 'DRAFT' | 'SCHEDULED' | 'OPEN' | 'CLOSED' | 'CANCELLED' | 'ARCHIVED';
export type TaskStatus = 'WAITING' | 'OPEN' | 'ASSIGNED' | 'SKIPPED' | 'PUBLISHED' | 'CANCELLED';
export type TaskKind = 'DEPARTMENT' | 'MANAGERS';
export type HandlerKind = 'MANAGER' | 'OWNER' | 'NONE';
/** Computed on read: NO_MANAGER = nobody can take the department's task; ASSIGN_OVERDUE = still open after the assign due date. */
export type TaskFlag = 'NO_MANAGER' | 'ASSIGN_OVERDUE';

export interface RubricLevel {
  /** 1 Cơ bản, 2 Trung cấp, 3 Nâng cao. */
  level: number;
  description: string;
}

export interface Rubric {
  levels: RubricLevel[];
  guidance?: string | null;
}

export interface CampaignCourse {
  code: string;
  title: string;
  categoryId: string;
  domainNumber: number;
  domainName: string;
  tier: number;
  owned: boolean;
}

export interface CampaignCriterion {
  id: string;
  competencyId: string;
  competencyCode: string;
  competencyName: string;
  categoryId: string;
  domainNumber: number;
  domainName: string;
  targetLevel: number;
  rubric: Rubric;
}

export interface TaskHandler {
  kind: HandlerKind;
  userId?: string | null;
  employeeId?: string | null;
  name?: string | null;
}

export interface CampaignDepartment {
  departmentId: string;
  name: string;
  archived: boolean;
  headEmployeeId?: string | null;
  headName?: string | null;
  hasActiveHead: boolean;
  eligibleCount: number;
  notCompletedCount: number;
  headsElsewhereCount: number;
}

export interface TaskSummary {
  id: string;
  campaignId: string;
  kind: TaskKind;
  departmentId?: string | null;
  /** Department name, or "Các trưởng phòng". */
  title: string;
  status: TaskStatus;
  handledByOwner: boolean;
  handler: TaskHandler;
  eligibleCount: number;
  /** People with a paper of this task, and how many handed it in. */
  assignedCount: number;
  submittedCount: number;
  /** Papers with a final grade (published or not). */
  gradedCount?: number;
  openedAt?: string | null;
  publishedAt?: string | null;
  skipReason?: string | null;
  flags: TaskFlag[];
}

export interface TaskCounts {
  total: number;
  waiting: number;
  open: number;
  assigned: number;
  skipped: number;
  published: number;
}

export interface CampaignListItem {
  id: string;
  name: string;
  status: CampaignStatus;
  startsAt: string;
  assignDueAt: string;
  submitDueAt: string;
  reviewDueAt: string;
  courseCount: number;
  departmentCount: number;
  criteriaCount: number;
  domainNames: string[];
  tasks: TaskCounts;
  attentionCount: number;
  openedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttentionItem {
  campaignId: string;
  campaignName: string;
  taskId: string;
  departmentId?: string | null;
  departmentName: string;
  reason: TaskFlag;
  /** NO_MANAGER because the head's account is locked: no other head can be chosen, the owner can only step in. */
  blockedHeadName?: string | null;
  assignDueAt: string;
}

/** Campaigns per status for the OW-48 chips: search applied, the status picked not; `all` leaves ARCHIVED out. */
export interface CampaignStatusCounts {
  all: number;
  draft: number;
  scheduled: number;
  open: number;
  closed: number;
  cancelled: number;
  archived: number;
}

export interface CampaignList {
  campaigns: PagedList<CampaignListItem>;
  /** Absent from an older server: the chips then show no counts. */
  statusCounts?: CampaignStatusCounts;
  needsAttention: AttentionItem[];
}

export interface CampaignDetail {
  id: string;
  name: string;
  objective: string;
  status: CampaignStatus;
  completedFrom?: string | null;
  /** Vietnam calendar days, yyyy-MM-dd. */
  startDate: string;
  assignDueDate: string;
  submitDueDate: string;
  reviewDueDate: string;
  startsAt: string;
  assignDueAt: string;
  submitDueAt: string;
  reviewDueAt: string;
  passPercent: number;
  openedAt?: string | null;
  closedAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  createdAt: string;
  updatedAt: string;
  courses: CampaignCourse[];
  departments: CampaignDepartment[];
  criteria: CampaignCriterion[];
  tasks: TaskSummary[];
  managersEligibleCount: number;
  managersNotCompletedCount: number;
  canManage: boolean;
  fieldsLocked: boolean;
  canEdit: boolean;
  canOpen: boolean;
  canCancel: boolean;
  canArchive: boolean;
}

export interface CriterionInput {
  competencyId: string;
  targetLevel: number;
  rubric: Rubric;
}

/** What OW-49 / OW-50 send. Dates are yyyy-MM-dd (Vietnam days). */
export interface CampaignForm {
  name: string;
  objective: string;
  courseCodes: string[];
  completedFrom?: string | null;
  departmentIds: string[];
  startDate: string;
  assignDueDate: string;
  submitDueDate: string;
  reviewDueDate: string;
  passPercent: number;
  criteria: CriterionInput[];
}

export interface DepartmentOption {
  id: string;
  name: string;
  headName?: string | null;
  hasActiveHead: boolean;
}

export interface CompetencyOption {
  id: string;
  code: string;
  name: string;
}

export interface DomainOption {
  categoryId: string;
  number: number;
  name: string;
  competencies: CompetencyOption[];
}

export interface FormOptions {
  courses: CampaignCourse[];
  departments: DepartmentOption[];
  domains: DomainOption[];
}

export interface EligibilityPreview {
  departments: CampaignDepartment[];
  managersEligibleCount: number;
  managersNotCompletedCount: number;
  totalEligible: number;
}

export interface MyTask {
  task: TaskSummary;
  campaignName: string;
  campaignStatus: CampaignStatus;
  startsAt: string;
  assignDueAt: string;
  submitDueAt: string;
  reviewDueAt: string;
  domainNames: string[];
}

export interface Completion {
  code: string;
  title: string;
  completedAt: string;
}

export interface EligiblePerson {
  employeeId: string;
  fullName: string;
  employeeCode: string;
  departmentName: string;
  positionName?: string | null;
  completed: Completion[];
  /** Already has a paper in this campaign. */
  hasPaper: boolean;
}

export interface TaskCampaign {
  id: string;
  name: string;
  objective: string;
  status: CampaignStatus;
  completedFrom?: string | null;
  startsAt: string;
  assignDueAt: string;
  submitDueAt: string;
  reviewDueAt: string;
  passPercent: number;
  courses: CampaignCourse[];
  criteria: CampaignCriterion[];
}

export interface TaskDetail {
  task: TaskSummary;
  campaign: TaskCampaign;
  eligible: EligiblePerson[];
  notCompletedCount: number;
  headsElsewhereCount: number;
  /** Null = not started yet. */
  paper?: PaperSummary | null;
  assignments: Assignment[];
  canManage: boolean;
  /** The paper can be written and handed out now (it may still be incomplete). */
  canAssign: boolean;
  /** "Công bố kết quả" may be pressed (R20). */
  canPublish?: boolean;
  /** What still stops the publication; null when nothing was handed out or it is published. */
  publishBlockers?: PublishBlockers | null;
  /** The task can be closed without handing out any paper. */
  canSkip?: boolean;
  /** The company has R&D in charge, so "Nhờ R&D" can be sent. */
  researchAvailable?: boolean;
}

export interface PublishBlockers {
  /** Handed in, not graded yet. */
  ungraded: number;
  /** Graded by R&D or a mentor, waiting for approval. */
  awaitingApproval: number;
  /** Still to hand in, their due date not passed. */
  stillOpen: number;
  any: boolean;
}

export interface CampaignListQuery {
  pageIndex?: number;
  pageSize?: number;
  search?: string;
  status?: CampaignStatus | '';
}

async function unwrap<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  const response = await request;
  return response.data.data as T;
}

const BASE = '/post-assessments';

export const postAssessmentService = {
  list: (query: CampaignListQuery = {}) =>
    unwrap<CampaignList>(apiClient.get(`${BASE}/campaigns`, { params: { ...query, status: query.status || undefined } })),
  get: (id: string) => unwrap<CampaignDetail>(apiClient.get(`${BASE}/campaigns/${id}`)),
  formOptions: () => unwrap<FormOptions>(apiClient.get(`${BASE}/campaigns/form-options`)),
  previewEligibility: (body: { courseCodes: string[]; completedFrom?: string | null; departmentIds: string[] }) =>
    unwrap<EligibilityPreview>(apiClient.post(`${BASE}/campaigns/eligibility-preview`, body)),
  create: (form: CampaignForm) => unwrap<CampaignDetail>(apiClient.post(`${BASE}/campaigns`, form)),
  /** `expectedUpdatedAt` = the campaign's `updatedAt` when the form was filled: saved elsewhere since → 409 CAMPAIGN_CHANGED. */
  update: (id: string, form: CampaignForm, expectedUpdatedAt?: string) =>
    unwrap<CampaignDetail>(apiClient.put(`${BASE}/campaigns/${id}`, { ...form, expectedUpdatedAt })),
  open: (id: string) => unwrap<CampaignDetail>(apiClient.post(`${BASE}/campaigns/${id}/open`)),
  cancel: (id: string, reason: string) => unwrap<CampaignDetail>(apiClient.post(`${BASE}/campaigns/${id}/cancel`, { reason })),
  archive: (id: string) => unwrap<boolean>(apiClient.post(`${BASE}/campaigns/${id}/archive`)),
  setHandler: (id: string, taskId: string, byOwner: boolean) =>
    unwrap<CampaignDetail>(apiClient.put(`${BASE}/campaigns/${id}/tasks/${taskId}/handler`, { byOwner })),
  myTasks: () => unwrap<MyTask[]>(apiClient.get(`${BASE}/tasks/mine`)),
  task: (taskId: string) => unwrap<TaskDetail>(apiClient.get(`${BASE}/tasks/${taskId}`)),
};
