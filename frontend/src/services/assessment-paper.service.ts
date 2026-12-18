import apiClient from './api-client';
import type { ApiResponse } from '@/types/api';
import type { CampaignCourse, CampaignCriterion } from './post-assessment.service';

/**
 * Bài đánh giá của một nhiệm vụ (schema v3.18): a paper made of blocks, who it is handed to, and what they handed in.
 * `/post-assessments/tasks/{taskId}/paper|assignments` for whoever runs the task, `/me/post-assessments` for the employee.
 */
export type SectionKind =
  | 'MULTIPLE_CHOICE'
  | 'ESSAY'
  | 'FILE_UPLOAD'
  | 'VIDEO_PRESENTATION'
  | 'AUDIO_SCENARIO'
  | 'VIDEO_SCENARIO';
export type AnswerMode = 'CHOICE' | 'TEXT' | 'FILE' | 'AUDIO' | 'VIDEO';
export type DocumentType = 'WORD' | 'PDF' | 'EXCEL' | 'POWERPOINT' | 'IMAGE';
export type RecordingSource = 'CAMERA' | 'SCREEN' | 'BOTH';
export type AnswerFileKind = 'FILE' | 'CAMERA' | 'SCREEN' | 'AUDIO';
export type AssignmentStatus = 'ASSIGNED' | 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED' | 'PASSED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
export type EvaluationStatus = 'DRAFT' | 'AWAITING_APPROVAL' | 'FINAL';
export type Verdict = 'PASSED' | 'FAILED';

export interface PaperSettings {
  answerMode?: AnswerMode | null;
  documentTypes?: DocumentType[] | null;
  maxFiles?: number | null;
  source?: RecordingSource | null;
  maxMinutes?: number | null;
  allowUpload?: boolean | null;
}

export interface AssessmentFile {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** Signed, relative to the API root: `assessmentFileUrl`. */
  url: string;
}

export interface PaperOption {
  id: string;
  text: string;
  /** Null on the employee's page. */
  isCorrect?: boolean | null;
}

export interface PaperQuestion {
  id: string;
  competencyId?: string | null;
  text: string;
  points: number;
  options: PaperOption[];
}

export interface RubricItem {
  id: string;
  competencyId?: string | null;
  title: string;
  description: string;
  maxPoints: number;
}

export interface PaperSection {
  id: string;
  kind: SectionKind;
  title: string;
  prompt: string;
  settings: PaperSettings;
  material?: AssessmentFile | null;
  questions: PaperQuestion[];
  rubric: RubricItem[];
  points: number;
}

export interface PaperProblem {
  sectionId?: string | null;
  code: string;
  message: string;
}

export interface Paper {
  id: string;
  taskId: string;
  title: string;
  instructions: string;
  locked: boolean;
  canEdit: boolean;
  totalPoints: number;
  sections: PaperSection[];
  problems: PaperProblem[];
  updatedAt: string;
}

export interface PaperSummary {
  id: string;
  title: string;
  locked: boolean;
  totalPoints: number;
  sectionKinds: SectionKind[];
  problemCount: number;
}

export interface PaperPage {
  paper?: Paper | null;
  campaignId: string;
  campaignName: string;
  taskTitle: string;
  criteria: CampaignCriterion[];
  courses: CampaignCourse[];
  canEdit: boolean;
}

export interface PaperPreset {
  code: string;
  title: string;
  description: string;
  sectionKinds: SectionKind[];
}

export interface PaperCopySource {
  id: string;
  title: string;
  campaignName: string;
  departmentName: string;
  sectionKinds: SectionKind[];
  updatedAt: string;
}

export interface PaperSources {
  presets: PaperPreset[];
  copies: PaperCopySource[];
}

export interface CourseQuestions {
  courseCode: string;
  courseTitle: string;
  /** The caller has not finished the course: its questions with their answers stay closed. */
  locked: boolean;
  questions: { id: string; moduleTitle: string; text: string; options: PaperOption[] }[];
}

export type NewPaper =
  | { source: 'BLANK'; replace?: boolean }
  | { source: 'PRESET'; presetCode: string; replace?: boolean }
  | { source: 'COPY'; copyFromId: string; replace?: boolean };

/** What the page sends when a block changes. */
export interface SectionContent {
  title: string;
  prompt: string;
  settings: PaperSettings;
  questions: PaperQuestion[];
  rubric: RubricItem[];
}

export interface Assignment {
  id: string;
  employeeId: string;
  fullName: string;
  employeeCode: string;
  departmentName: string;
  positionName?: string | null;
  status: AssignmentStatus;
  assignedAt: string;
  dueAt: string;
  reopened: boolean;
  overdue: boolean;
  startedAt?: string | null;
  submittedAt?: string | null;
  cancelReason?: string | null;
  /** The caller's own paper. */
  isSelf: boolean;
  /** The grade of the current submission (G4). */
  evaluationStatus?: EvaluationStatus | null;
  score?: number | null;
  verdict?: Verdict | null;
  /** R&D or a mentor chosen to grade it (G5); null = whoever runs the task. */
  reviewerUserId?: string | null;
  reviewerName?: string | null;
  publishedAt?: string | null;
}

export interface AnswerFile {
  id: string;
  kind: AnswerFileKind;
  durationMs?: number | null;
  file?: AssessmentFile | null;
}

export interface SubmissionAnswer {
  sectionId: string;
  text?: string | null;
  autoPoints?: number | null;
  maxPoints: number;
  choices: { questionId: string; optionId?: string | null; isCorrect: boolean; points: number }[];
  files: AnswerFile[];
}

export interface Submission {
  assignment: Assignment;
  campaignName: string;
  paperTitle: string;
  sections: PaperSection[];
  answers: SubmissionAnswer[];
  previousId?: string | null;
  nextId?: string | null;
}

// ----- The employee's side ---------------------------------------------------

export interface MyPaper {
  id: string;
  title: string;
  campaignName: string;
  status: AssignmentStatus;
  assignedAt: string;
  dueAt: string;
  reopened: boolean;
  overdue: boolean;
  submittedAt?: string | null;
  cancelReason?: string | null;
  sectionKinds: SectionKind[];
  /** Only once published. */
  score?: number | null;
  publishedAt?: string | null;
}

export interface MyResultScore {
  title: string;
  points: number;
  maxPoints: number;
  comment?: string | null;
}

export interface MyResultSection {
  sectionId: string;
  kind: SectionKind;
  title: string;
  earned: number;
  maxPoints: number;
  scores: MyResultScore[];
}

export interface MyResultCriterion {
  competencyCode: string;
  competencyName: string;
  domainNumber: number;
  domainName: string;
  targetLevel: number;
  achievedLevel?: number | null;
  comment?: string | null;
  confirmed: boolean;
  confirmedLevel?: number | null;
}

/** EM-19: the published result — never the right answers. */
export interface MyPaperResult {
  overallScore: number;
  passPercent: number;
  verdict?: Verdict | null;
  feedback?: string | null;
  publishedAt: string;
  sections: MyResultSection[];
  criteria: MyResultCriterion[];
}

export interface MyPaperAnswer {
  sectionId: string;
  text?: string | null;
  choices: Record<string, string>;
  files: AnswerFile[];
}

export interface MyPaperDetail extends MyPaper {
  instructions: string;
  objective: string;
  assignedByName?: string | null;
  canAnswer: boolean;
  /** Empty until the employee starts. */
  sections: PaperSection[];
  answers: MyPaperAnswer[];
  result?: MyPaperResult | null;
}

export interface AnswerInput {
  sectionId: string;
  text?: string;
  choices?: Record<string, string>;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
const TASKS = '/post-assessments/tasks';
const MINE = '/me/post-assessments';

/** Address of a stored file; a `blob:` / `data:` address (mock mode) is used as it is. */
export const assessmentFileUrl = (file: Pick<AssessmentFile, 'url'>) =>
  /^(blob:|data:|https?:)/.test(file.url) ? file.url : `${API_BASE}/${file.url.replace(/^\//, '')}`;

async function unwrap<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  return (await request).data.data as T;
}

function upload<T>(url: string, file: File, onProgress?: (percent: number) => void, signal?: AbortSignal): Promise<T> {
  const form = new FormData();
  form.append('file', file);
  return unwrap<T>(apiClient.post(url, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 0,
    signal,
    onUploadProgress: (event) => {
      if (event.total) onProgress?.(Math.round((event.loaded / event.total) * 100));
    },
  }));
}

export const assessmentPaperService = {
  page: (taskId: string) => unwrap<PaperPage>(apiClient.get(`${TASKS}/${taskId}/paper`)),
  sources: (taskId: string) => unwrap<PaperSources>(apiClient.get(`${TASKS}/${taskId}/paper/sources`)),
  courseQuestions: (taskId: string) => unwrap<CourseQuestions[]>(apiClient.get(`${TASKS}/${taskId}/paper/course-questions`)),
  create: (taskId: string, input: NewPaper) => unwrap<Paper>(apiClient.post(`${TASKS}/${taskId}/paper`, input)),
  update: (taskId: string, input: { title: string; instructions: string }) => unwrap<Paper>(apiClient.put(`${TASKS}/${taskId}/paper`, input)),
  addSection: (taskId: string, kind: SectionKind) => unwrap<Paper>(apiClient.post(`${TASKS}/${taskId}/paper/sections`, { kind })),
  saveSection: (taskId: string, sectionId: string, content: SectionContent) =>
    unwrap<Paper>(apiClient.put(`${TASKS}/${taskId}/paper/sections/${sectionId}`, content)),
  moveSection: (taskId: string, sectionId: string, toIndex: number) =>
    unwrap<Paper>(apiClient.put(`${TASKS}/${taskId}/paper/sections/${sectionId}/position`, { toIndex })),
  removeSection: (taskId: string, sectionId: string) => unwrap<Paper>(apiClient.post(`${TASKS}/${taskId}/paper/sections/${sectionId}/remove`)),
  restoreSection: (taskId: string, sectionId: string) => unwrap<Paper>(apiClient.post(`${TASKS}/${taskId}/paper/sections/${sectionId}/restore`)),
  uploadMaterial: (taskId: string, sectionId: string, file: File, onProgress?: (percent: number) => void, signal?: AbortSignal) =>
    upload<Paper>(`${TASKS}/${taskId}/paper/sections/${sectionId}/material`, file, onProgress, signal),
  removeMaterial: (taskId: string, sectionId: string) =>
    unwrap<Paper>(apiClient.post(`${TASKS}/${taskId}/paper/sections/${sectionId}/material/remove`)),

  assign: (taskId: string, employeeIds: string[], dueDate: string) =>
    unwrap<{ assignedCount: number }>(apiClient.post(`${TASKS}/${taskId}/assignments`, { employeeIds, dueDate })),
  reopen: (taskId: string, assignmentId: string, until: string, reason: string) =>
    unwrap<Assignment[]>(apiClient.post(`${TASKS}/${taskId}/assignments/${assignmentId}/reopen`, { until, reason })),
  cancel: (taskId: string, assignmentId: string, reason: string) =>
    unwrap<Assignment[]>(apiClient.post(`${TASKS}/${taskId}/assignments/${assignmentId}/cancel`, { reason })),
  submission: (taskId: string, assignmentId: string) =>
    unwrap<Submission>(apiClient.get(`${TASKS}/${taskId}/assignments/${assignmentId}/submission`)),
};

export const myAssessmentService = {
  list: () => unwrap<MyPaper[]>(apiClient.get(MINE)),
  get: (id: string) => unwrap<MyPaperDetail>(apiClient.get(`${MINE}/${id}`)),
  start: (id: string) => unwrap<MyPaperDetail>(apiClient.post(`${MINE}/${id}/start`)),
  uploadFile: (id: string, sectionId: string, file: File, onProgress?: (percent: number) => void, signal?: AbortSignal) =>
    upload<AnswerFile[]>(`${MINE}/${id}/sections/${sectionId}/files`, file, onProgress, signal),
  removeFile: (id: string, fileId: string) => unwrap<AnswerFile[]>(apiClient.post(`${MINE}/${id}/files/${fileId}/remove`)),
  startRecording: (id: string, sectionId: string, tracks: { kind: AnswerFileKind; contentType: string }[]) =>
    unwrap<{ id: string; kind: AnswerFileKind; takeNo: number }[]>(apiClient.post(`${MINE}/${id}/sections/${sectionId}/recordings`, { tracks })),
  appendChunk: (id: string, fileId: string, seq: number, chunk: Blob) =>
    unwrap<{ received: number }>(apiClient.put(`${MINE}/${id}/files/${fileId}/chunks/${seq}`, chunk, { headers: { 'Content-Type': 'application/octet-stream' } })),
  endRecording: (id: string, fileId: string, chunkCount: number, durationMs: number) =>
    unwrap<AnswerFile[]>(apiClient.post(`${MINE}/${id}/files/${fileId}/end`, { chunkCount, durationMs })),
  submit: (id: string, answers: AnswerInput[]) => unwrap<MyPaperDetail>(apiClient.post(`${MINE}/${id}/submit`, { answers })),
};
