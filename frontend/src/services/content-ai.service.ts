import apiClient from './api-client';
import type { ApiResponse } from '@/types/api';
import { readServerEvents, type ServerEvent } from '@/lib/server-events';
import type { CircularContent } from './platform-circulars.service';

/**
 * AI help of the course builder (`/content-ai`), shared by the platform admin (catalog draft) and the company R&D
 * (company draft): suggest a module's content and check it against a circular (schema v3.14: the one picked in the
 * builder, else the company's choice, else the default). The builder sends the module.
 */
export interface ModuleContentOption {
  text: string;
  isCorrect: boolean;
}

export interface ModuleContentAiInput {
  courseCode: string;
  /** 0-based: module k teaches component competency domain.(k+1). */
  moduleIndex: number;
  competencyCode?: string;
  moduleTitle?: string;
  /** The circular to check against; omitted = the company's choice, else the default circular. */
  circularId?: string | null;
  lessons: { title?: string; html?: string | null }[];
  questions: { text: string; options: ModuleContentOption[] }[];
}

/** The circular a suggestion or a check was made with. */
export interface ContentAiCircular {
  id: string;
  /** "Thông tư 02/2025/TT-BGDĐT". */
  name: string;
  title: string;
}

/** A circular the AI can scan with (PUBLISHED; DRAFT only for DigiTalent staff, to try it before publishing). */
export interface ContentAiCircularOption extends ContentAiCircular {
  status: 'PUBLISHED' | 'DRAFT';
  isDefault: boolean;
  issuedOn: string | null;
  effectiveOn: string | null;
  changeNote: string | null;
}

export interface ContentAiCircularOptions {
  items: ContentAiCircularOption[];
  /** A company: its choice is saved for everyone in it. DigiTalent staff keep their pick in the browser. */
  company: boolean;
  /** May change the company's choice (R&D, or the owner of a company without R&D). */
  canChoose: boolean;
  chosenId: string | null;
  /** The company chose a circular archived since: it scans with the default until it chooses again. */
  chosenUnavailable: boolean;
  defaultId: string | null;
  /** What a scan without a circular uses. */
  effectiveId: string | null;
}

/** The whole text of a circular the AI can scan with, to read beside "AI quét theo" (nothing changes). */
export interface ContentAiCircularDocument extends ContentAiCircular {
  documentNumber: string;
  issuer: string | null;
  issuedOn: string | null;
  effectiveOn: string | null;
  status: 'PUBLISHED' | 'DRAFT';
  isDefault: boolean;
  content: CircularContent;
}

export interface ContentAiCompetency {
  code: string;
  name: string;
  levelName: string;
  /** "3–4" for Trung cấp. */
  bac: string;
  outcomes: { id: string; bac: number; text: string }[];
}

export interface ModuleContentSuggestion {
  circular?: ContentAiCircular | null;
  competencies: ContentAiCompetency[];
  lessons: { title: string; html: string }[];
  questions: { text: string; options: ModuleContentOption[]; explanation?: string | null; outcomeId?: string | null }[];
  note?: string | null;
  model?: string | null;
}

export type ContentOutcomeStatus = 'MET' | 'PARTIAL' | 'MISSING' | 'UNCHECKED';
export type ContentCheckVerdict = 'DAT' | 'CAN_SUA' | 'CHUA_DAT';

export type PageReviewStatus = 'OK' | 'WEAK' | 'PROBLEM';

/** The AI's view of one text page (page n = the n-th text page sent). */
export interface PageReview {
  number: number;
  status: PageReviewStatus;
  /** Requirement ids the page meets. */
  covers: string[];
  /** What to fix on the page. */
  notes: string[];
}

export interface RewrittenPage {
  circular?: ContentAiCircular | null;
  pageNumber: number;
  title: string;
  /** Cleaned HTML, ready to replace the page. */
  html: string;
  covers: string[];
  note?: string | null;
  model?: string | null;
}

export interface ModuleContentCheck {
  circular?: ContentAiCircular | null;
  competencies: ContentAiCompetency[];
  pages: PageReview[];
  verdict: ContentCheckVerdict;
  summary: string;
  outcomes: { id: string; competencyCode: string; bac: number; text: string; status: ContentOutcomeStatus; evidence?: string | null }[];
  issues: { kind: string; detail: string }[];
  questionProblems: { number: number; problem: string }[];
  suggestions: string[];
  model?: string | null;
}

async function unwrap<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  const response = await request;
  return response.data.data as T;
}

// The AI reads the module and the circular's requirements: give it longer than the default request timeout.
const AI_TIMEOUT = 120_000;

type SuggestedLesson = ModuleContentSuggestion['lessons'][number];
type SuggestedQuestion = ModuleContentSuggestion['questions'][number];

/** What the streamed suggestion sends, in order: the requirements, each page and question as written, the note. */
export type SuggestionPiece =
  | { kind: 'start'; circular?: ContentAiCircular | null; competencies: ContentAiCompetency[] }
  | { kind: 'lesson'; index: number; lesson: SuggestedLesson }
  | { kind: 'question'; index: number; question: SuggestedQuestion }
  | { kind: 'note'; note?: string | null; model?: string | null }
  | { kind: 'done' };

/** The AI stopped while streaming; `partial` = some pieces had arrived and stay usable. */
export class SuggestionStreamError extends Error {
  readonly code: string;
  readonly partial: boolean;
  constructor(message: string, code: string, partial: boolean) {
    super(message);
    this.name = 'SuggestionStreamError';
    this.code = code;
    this.partial = partial;
  }
}

function toPiece({ event, data }: ServerEvent): SuggestionPiece | { kind: 'error'; code: string; message: string } | null {
  const body = JSON.parse(data) as Record<string, unknown>;
  switch (event) {
    case 'start': return { kind: 'start', circular: (body.circular as ContentAiCircular | null) ?? null, competencies: (body.competencies as ContentAiCompetency[]) ?? [] };
    case 'lesson': return { kind: 'lesson', index: Number(body.index), lesson: body.lesson as SuggestedLesson };
    case 'question': return { kind: 'question', index: Number(body.index), question: body.question as SuggestedQuestion };
    case 'note': return { kind: 'note', note: body.note as string | null, model: body.model as string | null };
    case 'done': return { kind: 'done' };
    case 'error': return { kind: 'error', code: String(body.code ?? 'AI_UNAVAILABLE'), message: String(body.message ?? '') };
    default: return null;
  }
}

/** A refused request (400/403 JSON) read as text: give it back its parsed body for the usual error messages. */
export function parseErrorBody(error: unknown): unknown {
  const response = (error as { response?: { data?: unknown } })?.response;
  if (response && typeof response.data === 'string') {
    try { response.data = JSON.parse(response.data); } catch { /* not JSON: keep the text */ }
  }
  return error;
}

export const contentAiService = {
  /** The circulars the AI can scan with, and the company's choice. */
  circulars: () => unwrap<ContentAiCircularOptions>(apiClient.get('/content-ai/circulars')),
  /** The whole text of one of those circulars, to read. */
  circular: (id: string) => unwrap<ContentAiCircularDocument>(apiClient.get(`/content-ai/circulars/${id}`)),
  /** The company's choice for every course and every R&D account; null = back to the default. */
  chooseCircular: (circularId: string | null) =>
    unwrap<ContentAiCircularOptions>(apiClient.put('/content-ai/circular', { circularId })),
  suggest: (input: ModuleContentAiInput) =>
    unwrap<ModuleContentSuggestion>(apiClient.post('/content-ai/module/suggest', input, { timeout: AI_TIMEOUT })),
  /**
   * The suggestion streamed (`/content-ai/module/suggest/stream`): `onPiece` gets each page and question as soon as the
   * AI has written it. Resolves once the server is done; a stop part-way rejects with SuggestionStreamError.
   */
  suggestStream: async (input: ModuleContentAiInput, onPiece: (piece: SuggestionPiece) => void): Promise<void> => {
    let read = 0;
    let pieces = 0;
    let stopped: { code: string; message: string } | null = null;
    const take = (text: string) => {
      const { events, next } = readServerEvents(text, read);
      read = next;
      for (const event of events) {
        const piece = toPiece(event);
        if (!piece) continue;
        if (piece.kind === 'error') { stopped = piece; continue; }
        if (piece.kind === 'lesson' || piece.kind === 'question') pieces++;
        onPiece(piece);
      }
    };
    try {
      const response = await apiClient.post<string>('/content-ai/module/suggest/stream', input, {
        timeout: 150_000,
        responseType: 'text',
        headers: { Accept: 'text/event-stream' },
        transformResponse: (data: unknown) => data,
        // The browser hands over the text received so far while the answer streams in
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
    if (end) throw new SuggestionStreamError(end.message || 'AI chưa trả lời được, thử lại sau ít phút.', end.code, pieces > 0);
  },
  check: (input: ModuleContentAiInput) =>
    unwrap<ModuleContentCheck>(apiClient.post('/content-ai/module/check', input, { timeout: AI_TIMEOUT })),
  /** Rewrites one page (1-based among the text pages sent), fixing the notes; nothing is saved. */
  rewritePage: (input: ModuleContentAiInput & { pageNumber: number; notes: string[] }) =>
    unwrap<RewrittenPage>(apiClient.post('/content-ai/module/rewrite-page', input, { timeout: AI_TIMEOUT })),
};
