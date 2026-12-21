import apiClient from './api-client';
import type { ApiResponse } from '../types/api';
import type { PulseAnswer, PulseOption, PulseProctoringSession } from './pulse.service';

/**
 * Dùng thử doanh nghiệp (docs/specs/2026-10-27-enterprise-trial-assessment.md) — khớp
 * DigiTalent.Application/UseCases/TrialProgram: chủ doanh nghiệp (/trial), nhân viên (/me/trial-assessment),
 * quản trị nền tảng (/platform/trials, /platform/mentors) và mentor (/mentor/trials).
 * Mức: 0 = chưa đạt Cơ bản, 1 Cơ bản, 2 Trung cấp, 3 Nâng cao.
 */

export type TrialStage = 'SETUP' | 'REQUESTED' | 'ASSIGNED' | 'REPORTED';
export type TrialParticipantStatus = 'INVITED' | 'INVITE_EXPIRED' | 'ACTIVE' | 'SUBMITTED' | 'REVIEWED';

export interface TrialDomain {
  categoryId: string;
  number: number;
  code: string;
  name: string;
}

export interface TrialParticipant {
  id: string;
  employeeId?: string | null;
  invitationId?: string | null;
  /** Chủ doanh nghiệp tự tham gia làm bài. */
  isOwner?: boolean;
  fullName: string;
  email: string;
  departmentName?: string | null;
  positionName?: string | null;
  status: TrialParticipantStatus;
  assessmentId?: string | null;
  submittedAt?: string | null;
  reviewedAt?: string | null;
  addedAt: string;
  choiceScore?: number;
  choiceTotal?: number;
  suggestedLevels?: number[];
}

export interface TrialReportDomainSummary {
  categoryId: string;
  number: number;
  name: string;
  counts: number[];
  average: number;
  level: number;
  targetLevel?: number;
  targetMetRate?: number;
  averageGap?: number;
  statusText?: string;
  gapSummary?: string;
}

export interface TrialEmployeeDomainDetail {
  categoryId: string;
  number: number;
  name: string;
  level: number;
  targetLevel?: number;
  skillGap?: number;
  usesSystemReference?: boolean;
  /** True when the target is the level the owner set for the person's department (else the position standard). */
  isExpectation?: boolean;
  levelLabel: string;
  statusText: string;
  gapText: string;
  basicCorrect: number;
  basicTotal: number;
  intermediateCorrect: number;
  intermediateTotal: number;
  advancedCorrect: number;
  advancedTotal: number;
  suggestedLevel: number;
  mentorLevel?: number | null;
  recommendedCourse: string;
}

export interface TrialReportEmployee {
  employeeId: string;
  assessmentId?: string | null;
  fullName: string;
  email?: string | null;
  departmentName?: string | null;
  positionName?: string | null;
  levels: number[];
  choiceScore?: number;
  choiceTotal?: number;
  submittedAt?: string | null;
  reviewedAt?: string | null;
  domainDetails?: TrialEmployeeDomainDetail[];
}

export interface TrialReport {
  publishedAt?: string | null;
  assessed: number;
  domains: TrialDomain[];
  summary: TrialReportDomainSummary[];
  employees: TrialReportEmployee[];
}

export interface TrialProgram {
  organizationId: string;
  organizationName: string;
  stage: TrialStage;
  testDeadline?: string | null;
  preferredReviewAt?: string | null;
  requestNote?: string | null;
  requestedAt?: string | null;
  mentorName?: string | null;
  mentorAssignedAt?: string | null;
  reportPublishedAt?: string | null;
  choiceCount: number;
  participants: TrialParticipant[];
  departments: string[];
  positions: string[];
  report?: TrialReport | null;
}

export interface TrialParticipantRow {
  role?: string;
  fullName: string;
  email: string;
  department: string;
  position: string;
}

export interface TrialInviteResult {
  invited: { email: string; fullName: string; debugLink?: string | null }[];
  rejected: { email: string; reason: string }[];
}

export interface TrialRequestInput {
  testDeadline: string;
}

export interface MyTrialAssessment {
  organizationName: string;
  testDeadline?: string | null;
  status: 'NOT_STARTED' | 'SUBMITTED' | 'REVIEWED';
  canStart: boolean;
  closedMessage?: string | null;
  choiceCount: number;
  choiceScore?: number | null;
  choiceTotal?: number | null;
  domains: TrialDomain[];
  submittedAt?: string | null;
  reportPublished: boolean;
  levels?: number[] | null;
  domainDetails?: TrialEmployeeDomainDetail[] | null;
}

export interface TrialExamQuestion {
  questionId: string;
  number: number;
  tier: number;
  domainNumber: number;
  domainName: string;
  content: string;
  options: PulseOption[];
}

export interface TrialExamSession extends Omit<PulseProctoringSession, 'kind' | 'questions'> {
  kind: 'TRIAL_ASSESSMENT';
  questions: TrialExamQuestion[];
}

export interface TrialExamSubmission {
  proctoringSessionId: string;
  answers: PulseAnswer[];
}

export interface PlatformTrialItem {
  organizationId: string;
  organizationName: string;
  ownerName: string;
  ownerEmail: string;
  stage: TrialStage;
  startedAt: string;
  testDeadline?: string | null;
  preferredReviewAt?: string | null;
  requestNote?: string | null;
  requestedAt?: string | null;
  mentorUserId?: string | null;
  mentorName?: string | null;
  reportPublishedAt?: string | null;
  participants: number;
  submitted: number;
  reviewed: number;
  /** The trial was converted to a regular plan: no mentor needed any more. */
  converted?: boolean;
  /** Course finals of its employees waiting for a decision (graded by the assigned mentor while it is a trial). */
  waitingFinals?: number;
  /** Paid courses the organization bought (once for every employee). */
  coursesPurchased?: number;
  /** Employees with at least one enrollment. */
  learners?: number;
}

export interface AutoAssignMentorsResult {
  assigned: { organizationId: string; organizationName: string; mentorUserId: string; mentorName: string }[];
  /** Organizations left without a mentor because every mentor is full. */
  remaining: number;
}

export interface MentorItem {
  userId: string;
  fullName: string;
  email: string;
  status: string;
  /** Trial organizations assigned to the mentor that are not converted yet. */
  activeTrials: number;
  /** Course finals waiting for a decision in those organizations. */
  waitingFinals?: number;
  createdAt: string;
}

export const trialProgramService = {
  // Chủ doanh nghiệp
  get: () => apiClient.get<ApiResponse<TrialProgram>>('/trial'),
  invite: (rows: TrialParticipantRow[], testDeadline?: string) => apiClient.post<ApiResponse<TrialInviteResult>>('/trial/participants', { rows, testDeadline }),
  submitRequest: (input: TrialRequestInput) => apiClient.put<ApiResponse<unknown>>('/trial/request', input),
  /** Chủ doanh nghiệp tự tham gia làm bài và học thử (thêm hồ sơ nhân viên + role Nhân viên). */
  joinAsParticipant: (input: { department: string; position: string }) =>
    apiClient.post<ApiResponse<{ employeeId: string }>>('/trial/me/join', input),

  // Nhân viên
  getMine: () => apiClient.get<ApiResponse<MyTrialAssessment>>('/me/trial-assessment'),
  startExam: (consentVersion: string) =>
    apiClient.post<ApiResponse<TrialExamSession>>('/me/trial-assessment/proctoring', { consentVersion }),
  submitExam: (input: TrialExamSubmission) =>
    apiClient.post<ApiResponse<{ assessmentId: string; submittedAt: string; durationMs: number }>>('/me/trial-assessment', input),

  // Quản trị nền tảng
  platformTrials: () => apiClient.get<ApiResponse<{ items: PlatformTrialItem[] }>>('/platform/trials'),
  assignMentor: (organizationId: string, mentorUserId: string) =>
    apiClient.put<ApiResponse<unknown>>(`/platform/trials/${organizationId}/mentor`, { mentorUserId }),
  /** Gives a mentor to every trial organization that has none (when a mentor still has room). */
  autoAssignMentors: () => apiClient.post<ApiResponse<AutoAssignMentorsResult>>('/platform/trials/auto-assign'),
  mentors: () => apiClient.get<ApiResponse<{ items: MentorItem[] }>>('/platform/mentors'),
  createMentor: (input: { fullName: string; email: string; password: string }) =>
    apiClient.post<ApiResponse<{ mentor: MentorItem }>>('/platform/mentors', input),
};
