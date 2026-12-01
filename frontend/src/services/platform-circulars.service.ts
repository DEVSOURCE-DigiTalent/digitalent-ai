import apiClient from './api-client';
import type { ApiResponse } from '../types/api';
import { readServerEvents } from '@/lib/server-events';
import { parseErrorBody } from './content-ai.service';

/**
 * Circulars of the course builder's AI (PA-19 "Thông tư cho AI") — mirrors
 * DigiTalent.Api/Controllers/PlatformCircularsController.cs (schema v3.14, docs/specs/2026-12-01-ai-circular-versions.md).
 */

export type CircularStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type CircularProblemSeverity = 'ERROR' | 'GAP' | 'WARNING';

export interface CircularLevel {
  bac: number;
  /** The circular's own name of the band (Cơ bản, Trung cấp, Nâng cao, Chuyên sâu). */
  tier: string;
  /** "Ở trình độ cơ bản và có hướng dẫn, người học có thể:" */
  context: string;
  /** Requirements to meet, one per line. */
  outcomes: string[];
}

export interface CircularCompetency {
  /** "{domain}.{k}": module k of a course teaches competency domain.k. */
  code: string;
  name: string;
  description: string;
  levels: CircularLevel[];
}

export interface CircularDomain {
  number: number;
  name: string;
  overview?: string | null;
  description?: string | null;
  competencies: CircularCompetency[];
}

export interface CircularSystemLevel {
  name: string;
  bac: number[];
}

/** The framework: keys "1" Cơ bản, "2" Trung cấp, "3" Nâng cao → the bậc of the circular each course level covers. */
export interface CircularContent {
  systemLevels: Record<string, CircularSystemLevel>;
  note?: string | null;
  domains: CircularDomain[];
}

export interface CircularProblem {
  severity: CircularProblemSeverity;
  domain?: number | null;
  competency?: string | null;
  bac?: number | null;
  message: string;
}

export interface CircularSummary {
  id: string;
  documentNumber: string;
  /** "Thông tư 02/2025/TT-BGDĐT". */
  name: string;
  title: string;
  issuer: string | null;
  issuedOn: string | null;
  effectiveOn: string | null;
  basedOnId: string | null;
  basedOnName: string | null;
  changeNote: string | null;
  status: CircularStatus;
  isDefault: boolean;
  revision: number;
  updatedAt: string;
  updatedByName: string | null;
  publishedAt: string | null;
  domains: number;
  competencies: number;
  outcomes: number;
  /** What is still missing before companies may use it. */
  gaps: number;
  /** Companies that chose it (the others use the default). */
  companiesChoosing: number;
}

export interface CircularDetail extends CircularSummary {
  content: CircularContent;
  problems: CircularProblem[];
}

export interface CircularInfo {
  documentNumber: string;
  title: string;
  issuer?: string | null;
  issuedOn?: string | null;
  effectiveOn?: string | null;
  changeNote?: string | null;
}

export interface CreateCircularInput extends CircularInfo {
  /** The circular this one amends: its framework is copied. */
  basedOnId?: string | null;
  /** A framework read from a JSON file. */
  content?: CircularContent | null;
}

export interface UpdateCircularInput extends CircularInfo {
  revision: number;
  content: CircularContent;
}

/** What "Nhập từ file Word" brings back: the identity read from the file and the framework, nothing saved yet. */
export interface CircularImportResult {
  info: { documentNumber?: string | null; title?: string | null; issuer?: string | null; issuedOn?: string | null; effectiveOn?: string | null };
  content: CircularContent;
  problems: CircularProblem[];
  /** Requirements the AI did not copy word for word from the file (the first 100). */
  mismatches: { competency: string; bac: number; text: string }[];
  mismatchCount: number;
  /** Domains the AI could not read (kept with their competency names, without levels). */
  unreadDomains: number[];
}

export type CircularImportEvent =
  | { kind: 'start'; characters: number }
  | { kind: 'progress'; label: string; step: number; steps: number }
  | { kind: 'done'; result: CircularImportResult };

/** The AI stopped while reading the file. */
export class CircularImportError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'CircularImportError';
    this.code = code;
  }
}

const BASE = '/platform/circulars';

async function unwrap<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  const response = await request;
  return response.data.data as T;
}

export const platformCircularsService = {
  list: () => unwrap<CircularSummary[]>(apiClient.get(BASE)),
  get: (id: string) => unwrap<CircularDetail>(apiClient.get(`${BASE}/${id}`)),
  create: (input: CreateCircularInput) => unwrap<CircularDetail>(apiClient.post(BASE, input)),
  update: (id: string, input: UpdateCircularInput) => unwrap<CircularDetail>(apiClient.put(`${BASE}/${id}`, input)),
  publish: (id: string) => unwrap<CircularDetail>(apiClient.post(`${BASE}/${id}/publish`)),
  setDefault: (id: string) => unwrap<CircularDetail>(apiClient.post(`${BASE}/${id}/default`)),
  archive: (id: string) => unwrap<CircularDetail>(apiClient.post(`${BASE}/${id}/archive`)),
  restore: (id: string) => unwrap<CircularDetail>(apiClient.post(`${BASE}/${id}/restore`)),
  /**
   * "Nhập từ file Word": the file (.docx / .txt) read by the AI into the framework template, streamed
   * (`/content-ai/circulars/import`): `onEvent` gets each step as it is done. Resolves with the result; a refused file
   * rejects with the usual API error, an AI stop part-way with CircularImportError.
   */
  importFile: async (file: File, onEvent: (event: CircularImportEvent) => void, signal?: AbortSignal): Promise<CircularImportResult> => {
    const form = new FormData();
    form.append('file', file);
    let read = 0;
    let result: CircularImportResult | null = null;
    let stopped: { code: string; message: string } | null = null;
    const take = (text: string) => {
      const { events, next } = readServerEvents(text, read);
      read = next;
      for (const { event, data } of events) {
        const body = JSON.parse(data) as Record<string, unknown>;
        if (event === 'start') onEvent({ kind: 'start', characters: Number(body.characters) });
        else if (event === 'progress') onEvent({ kind: 'progress', label: String(body.label ?? ''), step: Number(body.step), steps: Number(body.steps) });
        else if (event === 'done') {
          result = body as unknown as CircularImportResult;
          onEvent({ kind: 'done', result });
        } else if (event === 'error') stopped = { code: String(body.code ?? 'AI_UNAVAILABLE'), message: String(body.message ?? '') };
      }
    };
    try {
      const response = await apiClient.post<string>('/content-ai/circulars/import', form, {
        headers: { 'Content-Type': 'multipart/form-data', Accept: 'text/event-stream' },
        timeout: 0,
        responseType: 'text',
        transformResponse: (data: unknown) => data,
        signal,
        onDownloadProgress: (progress) => {
          const text = (progress.event?.target as XMLHttpRequest | undefined)?.responseText;
          if (typeof text === 'string') take(text);
        },
      });
      take(typeof response.data === 'string' ? response.data : '');
    } catch (error) {
      throw parseErrorBody(error);
    }
    const end = stopped as { code: string; message: string } | null;
    if (end) throw new CircularImportError(end.message || 'AI chưa đọc được file, thử lại sau ít phút.', end.code);
    if (!result) throw new CircularImportError('AI chưa đọc được file, thử lại sau ít phút.', 'AI_UNAVAILABLE');
    return result;
  },
  /** The saved circular as a Word file (.docx). */
  word: async (id: string): Promise<Blob> => (await apiClient.get<Blob>(`${BASE}/${id}/word`, { responseType: 'blob' })).data,
};
