import axios from 'axios';
import apiClient from './api-client';
import type { ApiResponse } from '../types/api';
import type { CaptionCue } from '@/lib/captions';
import type { LessonSignVideo } from '@/types/learning-content';

/**
 * Platform Admin v2 — frameworks, catalog versions and the course builder. Mirrors
 * DigiTalent.Api/Controllers/PlatformCatalogController.cs (docs/specs/2026-10-15-platform-admin-v2.md).
 * Courses are edited only in the draft version; publishing it moves the anchor (the version in use).
 */

export type FrameworkStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type CatalogVersionStatus = 'DRAFT' | 'CURRENT' | 'RETIRED';
export type ChangeKind = 'NEW' | 'EDITED' | 'UNCHANGED';
export type BlockType = 'TEXT' | 'SLIDE' | 'IMAGE' | 'VIDEO' | 'PDF';
export type AssetKind = 'IMAGE' | 'VIDEO' | 'PDF';
export type CatalogSalesStatus = 'OPEN' | 'PAUSED';

export interface FrameworkSummary {
  id: string;
  code: string;
  name: string;
  description: string;
  status: FrameworkStatus;
  currentVersionNo: number;
  domainCount: number;
  courseCount: number;
  /** [Cơ bản, Trung cấp, Nâng cao] in the version in use. */
  coursesByLevel: number[];
  draftCourseCount: number | null;
  hasDraft: boolean;
}

export interface FrameworkCourseRef {
  courseId: string;
  code: string;
  title: string;
  level: number;
  levelName: string;
}

export interface FrameworkDomain {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  publishedDescription: string;
  draftDescription: string;
  hasDraft: boolean;
  courses: FrameworkCourseRef[];
  draftNewCourses: FrameworkCourseRef[];
}

export interface FrameworkDetail extends FrameworkSummary {
  currentCatalogVersionNo: number | null;
  draftCatalogVersionNo: number | null;
  domains: FrameworkDomain[];
  releases: { versionNo: number; releaseNote: string | null; publishedByEmail: string | null; publishedAt: string }[];
}

export interface FrameworksOutput {
  items: FrameworkSummary[];
  currentCatalogVersionNo: number | null;
  draftCatalogVersionNo: number | null;
}

export interface CatalogVersionSummary {
  /** Stays with the version when its number changes (a draft moved when another one was published). */
  versionId?: string;
  versionNo: number;
  status: CatalogVersionStatus;
  basedOnVersionNo: number | null;
  releaseNote: string | null;
  createdAt: string;
  publishedAt: string | null;
  publishedByEmail: string | null;
  /** Who created the version (a draft: who is working on it). */
  createdByEmail?: string | null;
  courseCount: number;
  frameworkCount: number;
  newCount: number;
  editedCount: number;
  /**
   * Courses priced anew (price or sales status) relative to the version it was copied from. Not content: a new price
   * asks nothing of organizations and makes no employee learn again. Absent from older servers.
   */
  priceChangedCount?: number;
  /** Organizations whose employees learn from this version (it was applied to them). */
  organizationCount?: number;
}

/** A course that changes when a version is applied to an organization. */
export interface CatalogApplyChange {
  courseId: string;
  code: string;
  title: string;
  level: number;
  kind: 'UPDATED' | 'ADDED';
}

/** The catalog version an organization learns from, the versions it can move to and what a move changes. */
export interface OrganizationCatalogVersion {
  organizationId: string;
  organizationName: string;
  provisioned: boolean;
  versionNo: number;
  latestVersionNo: number;
  versions: { versionNo: number; status: CatalogVersionStatus; publishedAt: string | null; releaseNote: string | null }[];
  targetVersionNo: number;
  changes: CatalogApplyChange[];
  /** Set when the organization chose to keep its version instead of the newest one. */
  kept?: { versionNo: number; reason: string; keptAt: string; keptBy?: string | null } | null;
}

export interface CatalogVersionsOutput {
  items: CatalogVersionSummary[];
  currentVersionNo: number | null;
  /** The newest open draft (several drafts may be open at once). */
  draftVersionNo: number | null;
  /** Every open draft, newest first. */
  draftVersionNos?: number[];
}

export interface CatalogCourseRow {
  courseId: string;
  code: string;
  title: string;
  frameworkId: string;
  frameworkName: string;
  domainId: string;
  domainName: string;
  level: number;
  levelName: string;
  moduleCount: number;
  questionCount: number;
  price: number;
  salesStatus: CatalogSalesStatus;
  /** NEW / EDITED / UNCHANGED: content only (a new price alone stays UNCHANGED). */
  changeKind: ChangeKind;
  /** Price or sales status differs from the version it was copied from. */
  priceChanged?: boolean;
  /** The price in the version it was copied from, when it differs. */
  previousPrice?: number | null;
}

export interface CatalogVersionDetail {
  version: CatalogVersionSummary;
  editable: boolean;
  courses: CatalogCourseRow[];
}

export interface PublishCheckItem {
  level: 'BLOCK' | 'WARN';
  courseId: string | null;
  courseCode: string | null;
  moduleId: string | null;
  message: string;
}

export interface PublishCourseRef {
  courseId: string;
  code: string;
  title: string;
}

/** A course whose price or sales status changes when the draft is published: in use → draft. */
export interface PublishPriceChange extends PublishCourseRef {
  fromPrice: number;
  toPrice: number;
  fromSalesStatus: CatalogSalesStatus;
  toSalesStatus: CatalogSalesStatus;
}

export interface PublishCheck {
  versionNo: number;
  /** The number the draft gets once published: its own, or the next one when a later draft was published first. */
  publishAsVersionNo?: number;
  /** The version the draft was copied from. */
  basedOnVersionNo?: number | null;
  /** The version in use now (not basedOnVersionNo when another draft was published meanwhile). */
  currentVersionNo?: number | null;
  /** Courses the draft did not touch that take the content of the version in use. */
  fromCurrent?: PublishCourseRef[];
  /** Courses changed in the draft and in the version in use: the draft wins. */
  conflicts?: PublishCourseRef[];
  /** Courses already in use priced anew once published (not content: organizations are asked nothing). */
  priceChanges?: PublishPriceChange[];
  /** Courses priced anew both in the draft and in the version in use: the draft's price wins. */
  priceConflicts?: PublishCourseRef[];
  canPublish: boolean;
  /** Courses whose content differs from the version in use (price changes are apart). */
  changedCount: number;
  items: PublishCheckItem[];
}

export interface PlatformAsset {
  assetId: string;
  kind: AssetKind;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** Signed path relative to the API root; use assetUrl() to load it. */
  url: string;
}

export interface CatalogBlock {
  blockId: string;
  index: number;
  type: BlockType;
  bodyHtml: string | null;
  asset: PlatformAsset | null;
  caption: string | null;
  altText: string | null;
  items: { itemId: string; asset: PlatformAsset; caption: string | null }[];
  /** Company version only: which video of a VIDEO block employees get first (null = the original). */
  videoVersion?: VideoVersion | null;
  /** Company version only, read-only: the published sign-language video of the block's video (null = none). */
  signLanguage?: LessonSignVideo | null;
}

/** ORIGINAL = the lesson video as DigiTalent made it; SIGN_LANGUAGE = its published sign-language video first. */
export type VideoVersion = 'ORIGINAL' | 'SIGN_LANGUAGE';

export interface CatalogQuestion {
  questionId: string;
  index: number;
  text: string;
  explanation: string | null;
  blockId: string | null;
  isFinalQuiz?: boolean;
  options: { optionId: string; text: string; isCorrect: boolean }[];
}

export interface CatalogModule {
  moduleId: string;
  index: number;
  title: string;
  quizTitle: string;
  blocks: CatalogBlock[];
  questions: CatalogQuestion[];
}

export interface CatalogCourseDetail {
  /** Id of the version (see CatalogVersionSummary.versionId). */
  versionId?: string;
  versionNo: number;
  versionStatus: CatalogVersionStatus;
  editable: boolean;
  courseId: string;
  code: string;
  codeEditable: boolean;
  changeKind: ChangeKind;
  frameworkId: string;
  frameworkName: string;
  domainId: string;
  domainName: string;
  level: number;
  levelName: string;
  title: string;
  outcome: string;
  price: number;
  salesStatus: CatalogSalesStatus;
  final: { title: string; promptHtml: string; criteria: string[] };
  finalRubric?: { title: string; weightPercent: number; isRequired: boolean }[] | null;
  modules: CatalogModule[];
  /** Fingerprint of the content: sent back by undo / redo so a course changed elsewhere is not overwritten. */
  contentStamp?: string;
}

export interface CourseInfoInput {
  code?: string;
  title: string;
  outcome: string;
  domainId: string;
  level: number;
  price: number;
  salesStatus: CatalogSalesStatus;
}

export interface QuestionInput {
  text?: string;
  explanation?: string | null;
  blockId?: string | null;
  options?: { text: string; isCorrect: boolean }[];
}

/** NONE = no captions yet; PROCESSING = the AI is working; FAILED = the last AI run failed (the old draft is kept). */
export type CaptionStatus = 'NONE' | 'PROCESSING' | 'READY' | 'FAILED';

/** Captions of a video (schema v3.11): the draft the Platform Admin edits and what learners see. */
export interface AssetCaptions {
  assetId: string;
  language: string;
  status: CaptionStatus;
  source: 'AI' | 'MANUAL' | null;
  model: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  draftCues: CaptionCue[];
  publishedCues: CaptionCue[] | null;
  publishedAt: string | null;
  hasUnpublishedChanges: boolean;
  /** A Gemini key is set on the server, so "Tạo lời thoại bằng AI" can run. */
  aiConfigured: boolean;
  updatedAt: string | null;
}

/** The whole content of a course as undo / redo sends it back (`PUT …/courses/{id}/content`); ids are kept. */
export interface CourseSnapshot {
  code?: string | null;
  title: string;
  outcome: string | null;
  domainId: string;
  level: number;
  price: number;
  salesStatus: CatalogSalesStatus;
  final: { title: string; promptHtml: string | null; criteria: string[] };
  modules: {
    moduleId: string;
    title: string;
    quizTitle: string | null;
    blocks: {
      blockId: string;
      type: BlockType;
      bodyHtml: string | null;
      assetId: string | null;
      caption: string | null;
      altText: string | null;
      items: { assetId: string; caption: string | null }[];
    }[];
    questions: {
      questionId: string;
      text: string;
      explanation: string | null;
      blockId: string | null;
      isFinalQuiz: boolean;
      options: { text: string; isCorrect: boolean }[];
    }[];
  }[];
}

export interface BlockInput {
  bodyHtml?: string;
  assetId?: string;
  caption?: string;
  altText?: string;
  items?: { assetId: string; caption?: string | null }[];
  /** Company version only; null = the original video. */
  videoVersion?: VideoVersion | null;
}

async function unwrap<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  const response = await request;
  return response.data.data as T;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');

/** Absolute URL of a signed asset path (img / video src). */
export const assetUrl = (asset: PlatformAsset) => `${API_BASE}/${asset.url}`;

const course = (versionNo: number, courseId: string) => `/platform/catalog/versions/${versionNo}/courses/${courseId}`;

export const platformCatalogService = {
  getFrameworks: () => unwrap<FrameworksOutput>(apiClient.get('/platform/frameworks')),
  getFramework: (id: string) => unwrap<FrameworkDetail>(apiClient.get(`/platform/frameworks/${id}`)),
  saveFrameworkDraft: (id: string, body: { domains: { domainId: string; description: string }[] }) =>
    unwrap<FrameworkDetail>(apiClient.put(`/platform/frameworks/${id}/draft`, body)),
  publishFramework: (id: string, releaseNote?: string) =>
    unwrap<FrameworkDetail>(apiClient.post(`/platform/frameworks/${id}/publish`, { releaseNote })),
  addFrameworkDomain: (id: string, body: { name: string; description?: string }) =>
    unwrap<FrameworkDetail>(apiClient.post(`/platform/frameworks/${id}/domains`, body)),
  /** Sửa lĩnh vực: the name changes at once, the description goes to the draft (published with the framework). */
  updateDomain: (id: string, domainId: string, body: { name: string; description?: string }) =>
    unwrap<FrameworkDetail>(apiClient.put(`/platform/frameworks/${id}/domains/${domainId}`, body)),
  /** Xóa lĩnh vực = archive; only a domain without courses in the version in use or the draft. */
  archiveDomain: (id: string, domainId: string) => unwrap<FrameworkDetail>(apiClient.delete(`/platform/frameworks/${id}/domains/${domainId}`)),

  getVersions: () => unwrap<CatalogVersionsOutput>(apiClient.get('/platform/catalog/versions')),
  /** A new draft copied from the version in use; several drafts may be open at once (note = what it is for). */
  createDraft: (note?: string) =>
    unwrap<CatalogVersionDetail>(apiClient.post('/platform/catalog/versions', note?.trim() ? { note: note.trim() } : {})),
  /** Deletes a draft and everything edited in it (cannot be undone). */
  discardDraft: (versionNo: number) => unwrap<CatalogVersionsOutput>(apiClient.delete(`/platform/catalog/versions/${versionNo}`)),
  getVersion: (versionNo: number) => unwrap<CatalogVersionDetail>(apiClient.get(`/platform/catalog/versions/${versionNo}`)),
  getPublishCheck: (versionNo: number) => unwrap<PublishCheck>(apiClient.get(`/platform/catalog/versions/${versionNo}/publish-check`)),
  /** applyToAllOrganizations: every organization moves to this version now; otherwise each keeps its version until applied. */
  publishVersion: (versionNo: number, releaseNote?: string, applyToAllOrganizations = true) =>
    unwrap<CatalogVersionDetail>(apiClient.post(`/platform/catalog/versions/${versionNo}/publish`, { releaseNote, applyToAllOrganizations })),
  /** The version an organization learns from and what moving it to versionNo (default: the newest) changes. */
  getOrganizationCatalogVersion: (organizationId: string, versionNo?: number) =>
    unwrap<OrganizationCatalogVersion>(
      apiClient.get(`/platform/organizations/${organizationId}/catalog-version`, { params: versionNo ? { versionNo } : undefined }),
    ),
  /** Moves one organization to a published version (an older one needs a reason ≥ 10 characters). */
  applyOrganizationCatalogVersion: (organizationId: string, body: { versionNo: number; reason?: string }) =>
    unwrap<OrganizationCatalogVersion>(apiClient.post(`/platform/organizations/${organizationId}/catalog-version`, body)),
  /** Đơn giá: course price (bought once per organization) and sales status of several courses in the draft (Basic stays free). */
  updatePrices: (versionNo: number, items: { courseId: string; price: number; salesStatus: CatalogSalesStatus }[]) =>
    unwrap<CatalogVersionDetail>(apiClient.put(`/platform/catalog/versions/${versionNo}/prices`, { items })),

  createCourse: (versionNo: number, body: { code: string; title: string; domainId: string; level: number }) =>
    unwrap<CatalogCourseDetail>(apiClient.post(`/platform/catalog/versions/${versionNo}/courses`, body)),
  getCourse: (versionNo: number, courseId: string) => unwrap<CatalogCourseDetail>(apiClient.get(course(versionNo, courseId))),
  updateCourse: (versionNo: number, courseId: string, body: CourseInfoInput) =>
    unwrap<CatalogCourseDetail>(apiClient.put(course(versionNo, courseId), body)),
  removeCourse: (versionNo: number, courseId: string) => unwrap<CatalogVersionDetail>(apiClient.delete(course(versionNo, courseId))),
  /** Undo / redo: puts the course back to a kept state; 409 COURSE_CHANGED when it was changed elsewhere since. */
  restoreCourse: (versionNo: number, courseId: string, body: { expectedStamp: string; course: CourseSnapshot }) =>
    unwrap<CatalogCourseDetail>(apiClient.put(`${course(versionNo, courseId)}/content`, body)),
  updateFinal: (versionNo: number, courseId: string, body: {
    title: string;
    promptHtml: string;
    criteria: string[];
    criterionWeights?: number[];
    expectedCriterionWeights?: number[];
  }) =>
    unwrap<CatalogCourseDetail>(apiClient.put(`${course(versionNo, courseId)}/final`, body)),

  addModule: (versionNo: number, courseId: string, title: string) =>
    unwrap<CatalogCourseDetail>(apiClient.post(`${course(versionNo, courseId)}/modules`, { title })),
  updateModule: (versionNo: number, courseId: string, moduleId: string, body: { title: string; quizTitle?: string }) =>
    unwrap<CatalogCourseDetail>(apiClient.put(`${course(versionNo, courseId)}/modules/${moduleId}`, body)),
  removeModule: (versionNo: number, courseId: string, moduleId: string) =>
    unwrap<CatalogCourseDetail>(apiClient.delete(`${course(versionNo, courseId)}/modules/${moduleId}`)),
  moveModule: (versionNo: number, courseId: string, moduleId: string, toIndex: number) =>
    unwrap<CatalogCourseDetail>(apiClient.post(`${course(versionNo, courseId)}/modules/${moduleId}/move`, { toIndex })),

  addBlock: (versionNo: number, courseId: string, moduleId: string, type: BlockType, position?: number) =>
    unwrap<CatalogCourseDetail>(apiClient.post(`${course(versionNo, courseId)}/modules/${moduleId}/blocks`, { type, position })),
  updateBlock: (versionNo: number, courseId: string, blockId: string, body: BlockInput) =>
    unwrap<CatalogCourseDetail>(apiClient.put(`${course(versionNo, courseId)}/blocks/${blockId}`, body)),
  removeBlock: (versionNo: number, courseId: string, blockId: string) =>
    unwrap<CatalogCourseDetail>(apiClient.delete(`${course(versionNo, courseId)}/blocks/${blockId}`)),
  moveBlock: (versionNo: number, courseId: string, blockId: string, toIndex: number) =>
    unwrap<CatalogCourseDetail>(apiClient.post(`${course(versionNo, courseId)}/blocks/${blockId}/move`, { toIndex })),

  addQuestion: (versionNo: number, courseId: string, moduleId: string, body: QuestionInput = {}) =>
    unwrap<CatalogCourseDetail>(apiClient.post(`${course(versionNo, courseId)}/modules/${moduleId}/questions`, body)),
  updateQuestion: (versionNo: number, courseId: string, questionId: string, body: QuestionInput) =>
    unwrap<CatalogCourseDetail>(apiClient.put(`${course(versionNo, courseId)}/questions/${questionId}`, body)),
  removeQuestion: (versionNo: number, courseId: string, questionId: string) =>
    unwrap<CatalogCourseDetail>(apiClient.delete(`${course(versionNo, courseId)}/questions/${questionId}`)),

  /** Transcript of a lesson video (step 1 of its sign-language video, not shown to learners): the AI runs only when asked (generate answers at once with PROCESSING; ask again until READY / FAILED). */
  getCaptions: (assetId: string) => unwrap<AssetCaptions>(apiClient.get(`/platform/assets/${assetId}/captions`)),
  generateCaptions: (assetId: string) => unwrap<AssetCaptions>(apiClient.post(`/platform/assets/${assetId}/captions/generate`)),
  saveCaptions: (assetId: string, cues: CaptionCue[]) =>
    unwrap<AssetCaptions>(apiClient.put(`/platform/assets/${assetId}/captions`, { cues })),
  /** The saved draft becomes what learners see, at once (no new catalog version needed). */

  /** Uploads an image (≤ 10 MB), PDF (≤ 50 MB), or video (≤ 500 MB) directly to Object Storage when enabled, falling back to API proxy; onProgress receives 0..100. */
  uploadAsset: async (file: File, onProgress?: (percent: number) => void): Promise<PlatformAsset> => {
    const contentType = file.type || 'application/octet-stream';
    const presign = await unwrap<{
      mode: 'DIRECT' | 'PROXY';
      uploadUrl?: string | null;
      uploadToken?: string | null;
      method?: string | null;
    }>(
      apiClient.post('/platform/assets/presign', {
        fileName: file.name,
        contentType,
        sizeBytes: file.size,
      }),
    );

    if (presign.mode === 'DIRECT' && presign.uploadUrl && presign.uploadToken) {
      await axios.put(presign.uploadUrl, file, {
        headers: { 'Content-Type': contentType },
        timeout: 0,
        onUploadProgress: (event) => {
          if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
        },
      });
      return unwrap<PlatformAsset>(
        apiClient.post('/platform/assets/complete', { uploadToken: presign.uploadToken }),
      );
    }

    const form = new FormData();
    form.append('file', file);
    return unwrap<PlatformAsset>(
      apiClient.post('/platform/assets', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 0,
        onUploadProgress: (event) => {
          if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
        },
      }),
    );
  },
};
