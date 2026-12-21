import apiClient from './api-client';
import type { ApiResponse } from '@/types/api';
import type { TaskDetail } from './post-assessment.service';
import type { Assignment, EvaluationStatus, PaperSection, SubmissionAnswer, Verdict } from './assessment-paper.service';

/**
 * Đánh giá sau học G4–G6: chấm và công bố (`/post-assessments/grading`, `/tasks/{id}/publish|skip|reviewer`), yêu cầu hỗ trợ
 * tới R&D / mentor (`/post-assessments/support-requests`, `/platform/assessment-support`) và báo cáo của đợt
 * (`/post-assessments/campaigns/{id}/report[.xlsx]`).
 */

// ----- Grading (G4) ----------------------------------------------------------------------------

export interface GradingPerson {
  assignmentId: string;
  employeeId: string;
  fullName: string;
  employeeCode: string;
  departmentName: string;
  positionName?: string | null;
  status: string;
  dueAt: string;
  submittedAt?: string | null;
}

/** A grade (spec §22): Đạt / Chưa đạt and a comment for the employee — no score, no criterion, no level. */
export interface GradingEvaluation {
  id: string;
  status: EvaluationStatus;
  revision: number;
  verdict?: Verdict | null;
  feedback?: string | null;
  returnNote?: string | null;
  graderName?: string | null;
  gradedByOutside: boolean;
  approvedByName?: string | null;
  approvedAt?: string | null;
  evaluatedAt: string;
  publishedAt?: string | null;
}

/** The AI's reading of the whole paper: a suggestion only, the grader decides. */
export interface GradingAiReview {
  verdict: Verdict;
  comment: string;
  reasons: string[];
  model?: string | null;
  reviewedAt?: string | null;
}

export interface GradingSheet {
  person: GradingPerson;
  taskId: string;
  taskTitle: string;
  campaignId: string;
  campaignName: string;
  campaignObjective: string;
  reviewDueAt: string;
  paperTitle: string;
  sections: PaperSection[];
  answers: SubmissionAnswer[];
  evaluation?: GradingEvaluation | null;
  aiReview?: GradingAiReview | null;
  /** The paper has an answer written in words: the AI may read it (files and recordings are never sent). */
  aiAvailable: boolean;
  aiConfigured: boolean;
  canGrade: boolean;
  canApprove: boolean;
  /** The caller runs the task. */
  isHandler: boolean;
  /** R&D or the mentor grading this paper for the person who runs the task. */
  externalReviewerName?: string | null;
  previousId?: string | null;
  nextId?: string | null;
}

export interface EvaluationInput {
  revision?: number | null;
  verdict?: Verdict | null;
  feedback?: string | null;
}

export type GradingBucket = 'TO_GRADE' | 'TO_APPROVE' | 'WITH_REVIEWER' | 'AWAITING' | 'GRADED' | 'PUBLISHED';

export interface GradingQueueItem {
  assignmentId: string;
  taskId: string;
  campaignId: string;
  campaignName: string;
  taskTitle: string;
  organizationName: string;
  fullName: string;
  departmentName: string;
  paperTitle: string;
  bucket: GradingBucket;
  evaluationStatus?: EvaluationStatus | null;
  verdict?: Verdict | null;
  reviewerName?: string | null;
  submittedAt?: string | null;
  reviewDueAt: string;
  reviewOverdue: boolean;
}

export interface GradingQueue {
  items: GradingQueueItem[];
  toGrade: number;
  toApprove: number;
  withReviewer: number;
  awaiting: number;
  graded: number;
  published: number;
}

export interface PublishResult {
  passed: number;
  failed: number;
  expired: number;
  campaignClosed: boolean;
}

// ----- Support requests (G5) -------------------------------------------------------------------

export type SupportTarget = 'RND' | 'MENTOR';
export type SupportStatus = 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'DONE' | 'DECLINED' | 'CANCELLED';
export type SupportActionCode = 'CANCEL' | 'ACCEPT' | 'COMPLETE' | 'RETURN' | 'DECLINE' | 'ASSIGN_MENTOR';

export interface SupportRequest {
  id: string;
  campaignId: string;
  campaignName: string;
  taskId: string;
  taskTitle: string;
  organizationName: string;
  target: SupportTarget;
  wantsCompose: boolean;
  wantsGrading: boolean;
  message: string;
  status: SupportStatus;
  requestedByName?: string | null;
  handlerUserId?: string | null;
  handlerName?: string | null;
  createdAt: string;
  assignedAt?: string | null;
  acceptedAt?: string | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
  submitDueAt: string;
  reviewDueAt: string;
  papersToGrade: number;
  papersLeft: number;
  actions: SupportActionCode[];
}

export interface NewSupportRequest {
  taskId: string;
  target: SupportTarget;
  wantsCompose: boolean;
  wantsGrading: boolean;
  message: string;
}

export interface PlatformSupportBoard {
  items: SupportRequest[];
  mentors: { userId: string; name: string; openRequests: number }[];
}

// ----- Report (G6) -----------------------------------------------------------------------------

export interface ReportFilter {
  departmentId?: string | null;
  positionId?: string | null;
  includeUnpublished?: boolean;
}

export interface ReportOption { id: string; name: string; number?: number | null }

export interface ReportProgressRow {
  taskId: string;
  title: string;
  kind: 'DEPARTMENT' | 'MANAGERS';
  handlerName?: string | null;
  status: string;
  eligible: number;
  assigned: number;
  submitted: number;
  graded: number;
  passed: number;
  failed: number;
  notSubmitted: number;
  overdue: number;
  publishedAt?: string | null;
}

export type ReportStage = 'ASSIGNED' | 'SUBMITTED' | 'GRADED' | 'PASSED' | 'FAILED' | 'NOT_SUBMITTED';
export type ReportReason = 'FAILED' | 'NOT_SUBMITTED' | 'OVERDUE';

export interface ReportPerson {
  assignmentId: string;
  employeeId: string;
  employeeCode: string;
  fullName: string;
  departmentId?: string | null;
  departmentName: string;
  positionId?: string | null;
  positionName?: string | null;
  taskId: string;
  taskTitle: string;
  stage: ReportStage;
  overdue: boolean;
  dueAt: string;
  reopenedUntil?: string | null;
  submittedAt?: string | null;
  hasResult: boolean;
  published: boolean;
  publishedAt?: string | null;
  verdict?: Verdict | null;
  /** The grader's comment, only with a counted result. */
  feedback?: string | null;
  paperTitle: string;
  assignedByName?: string | null;
  gradedByName?: string | null;
  approvedByName?: string | null;
  needsHelp: ReportReason[];
}

export interface PostAssessmentReport {
  campaignId: string;
  campaignName: string;
  campaignStatus: string;
  objective: string;
  scope: string;
  includeUnpublished: boolean;
  departmentId?: string | null;
  positionId?: string | null;
  departments: ReportOption[];
  positions: ReportOption[];
  eligible: number;
  assigned: number;
  submitted: number;
  withResult: number;
  passed: number;
  failed: number;
  notSubmitted: number;
  overdue: number;
  progress: ReportProgressRow[];
  /** "Người cần hỗ trợ": not passed first, then not handed in, then overdue. */
  needsHelp: string[];
  people: ReportPerson[];
  generatedAt: string;
}

// ----- Calls -----------------------------------------------------------------------------------

const BASE = '/post-assessments';

async function unwrap<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  return (await request).data.data as T;
}

/** Query string of a report filter: empty values left out. */
export function reportParams(filter: ReportFilter): Record<string, string> {
  const params: Record<string, string> = {};
  if (filter.departmentId) params.departmentId = filter.departmentId;
  if (filter.positionId) params.positionId = filter.positionId;
  if (filter.includeUnpublished) params.includeUnpublished = 'true';
  return params;
}

/** The file name the server put in Content-Disposition (RFC 5987 `filename*` first). */
export function fileNameOf(disposition: string | undefined, fallback: string): string {
  if (!disposition) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      return fallback;
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  return plain ? plain[1].trim() : fallback;
}

export const gradingService = {
  queue: (bucket?: GradingBucket, taskId?: string) =>
    unwrap<GradingQueue>(apiClient.get(`${BASE}/grading/queue`, { params: { bucket, taskId } })),
  sheet: (assignmentId: string) => unwrap<GradingSheet>(apiClient.get(`${BASE}/grading/${assignmentId}`)),
  save: (assignmentId: string, input: EvaluationInput) =>
    unwrap<GradingSheet>(apiClient.put(`${BASE}/grading/${assignmentId}/evaluation`, input)),
  complete: (assignmentId: string, input: EvaluationInput) =>
    unwrap<GradingSheet>(apiClient.post(`${BASE}/grading/${assignmentId}/evaluation/complete`, input)),
  approve: (assignmentId: string, revision?: number) =>
    unwrap<GradingSheet>(apiClient.post(`${BASE}/grading/${assignmentId}/evaluation/approve`, { revision })),
  sendBack: (assignmentId: string, note: string, revision?: number) =>
    unwrap<GradingSheet>(apiClient.post(`${BASE}/grading/${assignmentId}/evaluation/return`, { note, revision })),
  aiReview: (assignmentId: string) =>
    unwrap<GradingAiReview>(apiClient.post(`${BASE}/grading/${assignmentId}/ai-review`, undefined, { timeout: 150_000 })),

  publish: (taskId: string) => unwrap<PublishResult>(apiClient.post(`${BASE}/tasks/${taskId}/publish`)),
  skip: (taskId: string, reason: string) => unwrap<TaskDetail>(apiClient.post(`${BASE}/tasks/${taskId}/skip`, { reason })),
  setReviewer: (taskId: string, reviewerUserId: string | null, assignmentIds: string[] = []) =>
    unwrap<Assignment[]>(apiClient.put(`${BASE}/tasks/${taskId}/reviewer`, { reviewerUserId, assignmentIds })),
};

export const supportService = {
  list: (taskId?: string) => unwrap<SupportRequest[]>(apiClient.get(`${BASE}/support-requests`, { params: { taskId } })),
  create: (input: NewSupportRequest) => unwrap<SupportRequest>(apiClient.post(`${BASE}/support-requests`, input)),
  act: (id: string, action: 'cancel' | 'accept' | 'complete' | 'return' | 'decline', note?: string) =>
    unwrap<SupportRequest>(apiClient.post(`${BASE}/support-requests/${id}/${action}`, action === 'accept' ? undefined : { note })),
};

export const platformSupportService = {
  board: (status?: SupportStatus) =>
    unwrap<PlatformSupportBoard>(apiClient.get('/platform/assessment-support', { params: { status } })),
  assignMentor: (id: string, mentorUserId: string) =>
    unwrap<SupportRequest>(apiClient.put(`/platform/assessment-support/${id}/mentor`, { mentorUserId })),
  decline: (id: string, note: string) => unwrap<SupportRequest>(apiClient.post(`/platform/assessment-support/${id}/decline`, { note })),
};

export const reportService = {
  get: (campaignId: string, filter: ReportFilter) =>
    unwrap<PostAssessmentReport>(apiClient.get(`${BASE}/campaigns/${campaignId}/report`, { params: reportParams(filter) })),
  excel: async (campaignId: string, filter: ReportFilter): Promise<{ blob: Blob; fileName: string }> => {
    try {
      const response = await apiClient.get<Blob>(`${BASE}/campaigns/${campaignId}/report.xlsx`, {
        params: reportParams(filter),
        responseType: 'blob',
        timeout: 120_000,
      });
      const header = (response.headers as Record<string, string | undefined>)['content-disposition'];
      return { blob: response.data, fileName: fileNameOf(header, 'danh-gia-sau-hoc.xlsx') };
    } catch (error) {
      await readBlobError(error);
      throw error;
    }
  },
};

/** A refused file download carries its ApiResponse as a Blob: read it back so the page can show the server's reason. */
async function readBlobError(error: unknown): Promise<void> {
  const response = (error as { response?: { data?: unknown } })?.response;
  if (!response || typeof Blob === 'undefined' || !(response.data instanceof Blob)) return;
  try {
    response.data = JSON.parse(await response.data.text());
  } catch {
    // Not JSON (a proxy page): the caller falls back to its own message.
  }
}
