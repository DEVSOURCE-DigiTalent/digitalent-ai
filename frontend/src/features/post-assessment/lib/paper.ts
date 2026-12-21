import type {
  AnswerFile,
  AnswerInput,
  AnswerMode,
  Assignment,
  AssignmentStatus,
  DocumentType,
  MyPaper,
  AssessmentFile,
  PaperCopySource,
  PaperQuestion,
  PaperSection,
  PaperSettings,
  RecordingSource,
  SectionContent,
  SectionKind,
} from '@/services/assessment-paper.service';
import type { TaskDetail } from '@/services/post-assessment.service';
import { addDays, daysUntil, hasWords, todayInVietnam, type Tone } from './post-assessment';

/** Rules of a paper (schema v3.22: no score sheet, no points), mirroring the server: PostAssessments, AssessmentFileRules, PaperChecker. */
export const PAPER_LIMITS = {
  sections: 20,
  questions: 100,
  minOptions: 2,
  maxOptions: 6,
  title: 200,
  prompt: 8000,
  question: 2000,
  option: 500,
  instructions: 4000,
  answer: 20000,
  maxFiles: 5,
  maxMinutes: 30,
  documentMb: 50,
  audioMb: 50,
  videoMb: 500,
} as const;

export interface BlockInfo {
  kind: SectionKind;
  label: string;
  /** One line on the "Thêm khối" card. */
  hint: string;
  answerModes: AnswerMode[];
}

export const BLOCKS: BlockInfo[] = [
  { kind: 'MULTIPLE_CHOICE', label: 'Trắc nghiệm', hint: 'Chọn một đáp án, máy đếm câu đúng', answerModes: ['CHOICE'] },
  { kind: 'ESSAY', label: 'Tự luận', hint: 'Viết câu trả lời', answerModes: ['TEXT'] },
  { kind: 'FILE_UPLOAD', label: 'Nộp file', hint: 'Word, PDF, Excel, PowerPoint', answerModes: ['FILE'] },
  { kind: 'VIDEO_PRESENTATION', label: 'Video thuyết trình', hint: 'Mỗi người quay một video', answerModes: ['VIDEO'] },
  { kind: 'AUDIO_SCENARIO', label: 'Tình huống audio', hint: 'Nghe rồi xử lý', answerModes: ['TEXT', 'AUDIO'] },
  { kind: 'VIDEO_SCENARIO', label: 'Tình huống video', hint: 'Xem rồi xử lý', answerModes: ['TEXT', 'AUDIO', 'VIDEO'] },
];

export const blockInfo = (kind: SectionKind): BlockInfo => BLOCKS.find((b) => b.kind === kind) ?? BLOCKS[1]!;

export const ANSWER_MODE_LABEL: Record<AnswerMode, string> = {
  CHOICE: 'Chọn đáp án',
  TEXT: 'Viết',
  FILE: 'Nộp file',
  AUDIO: 'Ghi âm',
  VIDEO: 'Quay video',
};

export const DOCUMENT_TYPES: { value: DocumentType; label: string; extensions: string[] }[] = [
  { value: 'WORD', label: 'Word', extensions: ['.doc', '.docx'] },
  { value: 'PDF', label: 'PDF', extensions: ['.pdf'] },
  { value: 'EXCEL', label: 'Excel', extensions: ['.xls', '.xlsx'] },
  { value: 'POWERPOINT', label: 'PowerPoint', extensions: ['.ppt', '.pptx'] },
  { value: 'IMAGE', label: 'Ảnh', extensions: ['.png', '.jpg', '.jpeg'] },
];
const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.wav', '.ogg', '.weba'];
const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov'];

export const SOURCES: { value: RecordingSource; label: string }[] = [
  { value: 'CAMERA', label: 'Camera' },
  { value: 'SCREEN', label: 'Màn hình' },
  { value: 'BOTH', label: 'Camera + màn hình' },
];

export const VIDEO_MINUTES = [2, 3, 5, 10, 15, 30];
export const AUDIO_MINUTES = [1, 2, 3, 5, 10];
/** What the server puts when nothing is chosen (PostAssessments.DefaultVideoMinutes / DefaultAudioMinutes). */
export const DEFAULT_MINUTES = { AUDIO: 3, VIDEO: 5 } as const;

// ----- Files -------------------------------------------------------------------

export interface FileRule {
  extensions: string[];
  maxMb: number;
  /** "Word, PDF · tối đa 50 MB" */
  label: string;
}

const extensionOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
};

export function documentRule(types: DocumentType[]): FileRule {
  const picked = DOCUMENT_TYPES.filter((t) => types.includes(t.value));
  return {
    extensions: picked.flatMap((t) => t.extensions),
    maxMb: PAPER_LIMITS.documentMb,
    label: `${picked.map((t) => t.label).join(', ')} · tối đa ${PAPER_LIMITS.documentMb} MB`,
  };
}
export const audioRule: FileRule = { extensions: AUDIO_EXTENSIONS, maxMb: PAPER_LIMITS.audioMb, label: `MP3, M4A, WAV, OGG · tối đa ${PAPER_LIMITS.audioMb} MB` };
export const videoRule: FileRule = { extensions: VIDEO_EXTENSIONS, maxMb: PAPER_LIMITS.videoMb, label: `MP4, WebM, MOV · tối đa ${PAPER_LIMITS.videoMb} MB` };

/** The file a block itself may carry; null = none. */
export function materialRule(kind: SectionKind): FileRule | null {
  if (kind === 'MULTIPLE_CHOICE') return null;
  if (kind === 'AUDIO_SCENARIO') return audioRule;
  if (kind === 'VIDEO_SCENARIO') return videoRule;
  return documentRule(DOCUMENT_TYPES.map((t) => t.value));
}
export const needsMaterial = (kind: SectionKind) => kind === 'AUDIO_SCENARIO' || kind === 'VIDEO_SCENARIO';

/** What has to be added before a scenario works, as its own file field says it. */
export const materialLabel = (kind: SectionKind) =>
  needsMaterial(kind) ? (kind === 'AUDIO_SCENARIO' ? 'Audio tình huống' : 'Video tình huống') : 'File đề bài (nếu có)';

export const isAudio = (file: Pick<AssessmentFile, 'contentType'>) => file.contentType.startsWith('audio/');
export const isVideo = (file: Pick<AssessmentFile, 'contentType'>) => file.contentType.startsWith('video/');

/** Why a chosen file is refused before it is sent; null = fine. The server checks the content as well. */
export function fileProblem(file: { name: string; size: number }, rule: FileRule): string | null {
  if (!rule.extensions.includes(extensionOf(file.name))) return `Chỉ nhận ${rule.label.split(' · ')[0]}.`;
  if (file.size === 0) return 'File trống.';
  if (file.size > rule.maxMb * 1024 * 1024) return `File tối đa ${rule.maxMb} MB.`;
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** 75 000 ms → "1:15". */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// ----- Writing the paper ---------------------------------------------------------

export const newId = () => crypto.randomUUID();

export const answerModeOf = (section: Pick<PaperSection, 'kind' | 'settings'>): AnswerMode =>
  section.settings.answerMode ?? blockInfo(section.kind).answerModes[0]!;

export const contentOf = (section: PaperSection): SectionContent => ({
  title: section.title,
  prompt: section.prompt,
  settings: section.settings,
  questions: section.questions,
});

/** Why a question is not ready (server: PaperChecker); null = ready. */
export function questionProblem(question: PaperQuestion): string | null {
  const texts = question.options.map((o) => o.text.trim().toLowerCase());
  if (!question.text.trim()) return 'Chưa có nội dung';
  if (texts.length < PAPER_LIMITS.minOptions) return `Cần ít nhất ${PAPER_LIMITS.minOptions} phương án`;
  if (texts.some((t) => !t)) return 'Có phương án để trống';
  if (new Set(texts).size !== texts.length) return 'Có hai phương án giống nhau';
  return question.options.filter((o) => o.isCorrect).length === 1 ? null : 'Chưa chọn đáp án đúng';
}

/** A line of the preset left in the prompt, "(Viết …)" (server: PaperBlocks.HasPlaceholder). */
export const hasPlaceholder = (prompt: string | null | undefined) => !!prompt && /\(\s*Viết\s[^)]*\)/u.test(prompt);

// ----- Handing it out --------------------------------------------------------------

export const ASSIGNMENT_STATUS: Record<AssignmentStatus, { label: string; tone: Tone }> = {
  ASSIGNED: { label: 'Chưa làm', tone: 'neutral' },
  IN_PROGRESS: { label: 'Đang làm', tone: 'info' },
  SUBMITTED: { label: 'Đã nộp', tone: 'ok' },
  GRADED: { label: 'Đã chấm', tone: 'ok' },
  PASSED: { label: 'Đạt', tone: 'ok' },
  FAILED: { label: 'Chưa đạt', tone: 'bad' },
  EXPIRED: { label: 'Không nộp', tone: 'bad' },
  CANCELLED: { label: 'Đã thu hồi', tone: 'neutral' },
};

export const isPending = (status: AssignmentStatus) => status === 'ASSIGNED' || status === 'IN_PROGRESS';

/** Handed in: graded or published included; a paper that expired unsubmitted is not (server: PostAssessmentAssignments.IsSubmitted). */
export const isSubmitted = (status: AssignmentStatus) => status === 'SUBMITTED' || status === 'GRADED' || status === 'PASSED' || status === 'FAILED';

/** Graded for good (a final grade), published or not. */
export const isGraded = (status: AssignmentStatus) => status === 'GRADED' || status === 'PASSED' || status === 'FAILED';

export function assignmentState(a: Pick<Assignment, 'status' | 'overdue'>): { label: string; tone: Tone } {
  return a.overdue && isPending(a.status) ? { label: 'Quá hạn', tone: 'bad' } : ASSIGNMENT_STATUS[a.status];
}

/** Late first, then who is still working, then handed in (to grade before graded), then the rest. */
export function orderAssignments(list: Assignment[]): Assignment[] {
  const rank = (a: Assignment) => (a.overdue && isPending(a.status) ? 0 : isPending(a.status) ? 1 : a.status === 'SUBMITTED' ? 2
    : isSubmitted(a.status) ? 3 : a.status === 'EXPIRED' ? 4 : 5);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.dueAt.localeCompare(b.dueAt) || a.fullName.localeCompare(b.fullName, 'vi'));
}

export function progressOf(list: Assignment[]) {
  const live = list.filter((a) => a.status !== 'CANCELLED');
  return {
    total: live.length,
    submitted: live.filter((a) => isSubmitted(a.status)).length,
    graded: live.filter((a) => isGraded(a.status)).length,
    overdue: live.filter((a) => a.overdue && isPending(a.status)).length,
  };
}

/** An instant as its Vietnam day, yyyy-MM-dd. */
export const vietnamDay = (instant: string) => todayInVietnam(new Date(instant));

/** The days a due date may take: from today to the campaign's submit due date. */
export const dueRange = (submitDueAt: string, today: string) => ({ min: today, max: vietnamDay(submitDueAt) });

/** The days a paper may be reopened to: after its due date and from today on, up to the review due date. */
export function reopenRange(assignment: Pick<Assignment, 'dueAt'>, reviewDueAt: string, today: string) {
  const next = addDays(vietnamDay(assignment.dueAt), 1);
  return { min: next > today ? next : today, max: vietnamDay(reviewDueAt) };
}

/** Where the task stands: 0 = write the paper, 1 = hand it out, 2 = follow, 3 = grade and publish, 4 = published. */
export function taskStep(detail: Pick<TaskDetail, 'paper' | 'assignments'> & { task?: { status: string } }): number {
  if (detail.task?.status === 'PUBLISHED') return 4;
  if (detail.assignments.some((a) => isSubmitted(a.status))) return 3;
  if (detail.assignments.some((a) => a.status !== 'CANCELLED')) return 2;
  return detail.paper && detail.paper.problemCount === 0 ? 1 : 0;
}

// ----- Doing it ---------------------------------------------------------------------

export interface AnswerDraft {
  texts: Record<string, string>;
  choices: Record<string, string>;
}

export const emptyDraft = (): AnswerDraft => ({ texts: {}, choices: {} });

/** What is still missing in a block; null = done. Mirrors SubmitMyPaperUseCase. */
export function missingIn(section: PaperSection, draft: AnswerDraft, files: AnswerFile[]): string | null {
  switch (answerModeOf(section)) {
    case 'CHOICE': {
      const left = section.questions.filter((q) => !q.options.some((o) => o.id === draft.choices[q.id])).length;
      return left > 0 ? `Còn ${left} câu chưa chọn` : null;
    }
    case 'TEXT':
      return hasWords(draft.texts[section.id]) ? null : 'Chưa viết câu trả lời';
    case 'FILE':
      return files.length > 0 ? null : 'Chưa có file';
    case 'AUDIO':
      return files.length > 0 ? null : 'Chưa có bản ghi âm';
    default:
      return files.length > 0 ? null : 'Chưa có video';
  }
}

export function answersToSend(sections: PaperSection[], draft: AnswerDraft): AnswerInput[] {
  return sections.flatMap((section): AnswerInput[] => {
    const mode = answerModeOf(section);
    if (mode === 'TEXT') return [{ sectionId: section.id, text: (draft.texts[section.id] ?? '').trim() }];
    if (mode === 'CHOICE') {
      return [{
        sectionId: section.id,
        choices: Object.fromEntries(section.questions.filter((q) => draft.choices[q.id]).map((q) => [q.id, draft.choices[q.id]!])),
      }];
    }
    return [];
  });
}

/** What the browser needs to be allowed, told before the paper is started. */
export function equipmentFor(sections: { settings: PaperSettings; kind: SectionKind }[]): string[] {
  const needs = new Set<string>();
  for (const section of sections) {
    const mode = answerModeOf(section);
    if (mode === 'AUDIO') needs.add('micro');
    if (mode === 'VIDEO') {
      needs.add('micro');
      if (section.settings.source !== 'SCREEN') needs.add('camera');
    }
  }
  return [...needs];
}

const DRAFT_VERSION = 'v1';
export const draftKey = (userId: string | undefined, assignmentId: string) =>
  `dt-assessment-draft:${DRAFT_VERSION}:${userId ?? 'anon'}:${assignmentId}`;

export function readDraft(key: string): AnswerDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<AnswerDraft> | null;
    if (!draft || typeof draft.texts !== 'object' || typeof draft.choices !== 'object') return null;
    return { texts: { ...draft.texts }, choices: { ...draft.choices } };
  } catch {
    return null;
  }
}

/** @returns false when the browser refused to keep it (full or blocked storage). */
export function writeDraft(key: string, draft: AnswerDraft): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // nothing to clear
  }
}

/** The campaign beside a paper, unless the paper is simply named after it (the default title). */
export const campaignOf = (paper: Pick<MyPaper, 'title' | 'campaignName'>): string | null =>
  paper.campaignName.trim() === paper.title.trim() ? null : paper.campaignName;

/** The line under a paper's title: what to do and until when. */
export function paperDue(paper: Pick<MyPaper, 'status' | 'overdue' | 'dueAt'>, now: Date = new Date()): { text: string; tone: Tone } {
  if (paper.status === 'PASSED') return { text: 'Đạt', tone: 'ok' };
  if (paper.status === 'FAILED') return { text: 'Chưa đạt', tone: 'bad' };
  if (paper.status === 'EXPIRED') return { text: 'Không nộp', tone: 'bad' };
  if (isSubmitted(paper.status)) return { text: 'Đã nộp', tone: 'ok' };
  if (paper.overdue) return { text: 'Đã quá hạn nộp', tone: 'bad' };
  const left = daysUntil(paper.dueAt, now);
  return { text: left <= 0 ? 'Hạn nộp: hôm nay' : left === 1 ? 'Hạn nộp: ngày mai' : `Còn ${left} ngày`, tone: left <= 2 ? 'warn' : 'neutral' };
}

/** The ring on a ticket: whole days left (0 = today), the share of the time since the paper was given that has gone, and "soon" from two days before. */
export function ticketRing(paper: Pick<MyPaper, 'assignedAt' | 'dueAt'>, now: Date = new Date()): { days: number; elapsed: number; soon: boolean } {
  const days = Math.max(0, daysUntil(paper.dueAt, now));
  const start = Date.parse(paper.assignedAt);
  const end = Date.parse(paper.dueAt);
  const elapsed = end > start ? Math.min(1, Math.max(0, (now.getTime() - start) / (end - start))) : 1;
  return { days, elapsed, soon: days <= 2 };
}

/** What a paper made of these blocks asks of the device, told before it is started. */
export function devicesFor(kinds: SectionKind[]): { camera: boolean; micro: boolean } {
  const recording = kinds.some((k) => k === 'VIDEO_PRESENTATION' || k === 'AUDIO_SCENARIO' || k === 'VIDEO_SCENARIO');
  return { camera: kinds.some((k) => k === 'VIDEO_PRESENTATION' || k === 'VIDEO_SCENARIO'), micro: recording };
}

/** One line of what a block of this kind asks of the employee. */
export const KIND_HINT: Record<SectionKind, string> = {
  MULTIPLE_CHOICE: 'Chọn đáp án cho từng câu.',
  ESSAY: 'Viết câu trả lời bằng chữ.',
  FILE_UPLOAD: 'Nộp file đã làm sẵn.',
  VIDEO_PRESENTATION: 'Quay video thuyết trình ngay trong trang.',
  AUDIO_SCENARIO: 'Nghe tình huống rồi trả lời.',
  VIDEO_SCENARIO: 'Xem tình huống rồi trả lời.',
};

/** The words on a handed-in paper's stamp. */
export function stampOf(status: AssignmentStatus): { text: string; tone: Tone } {
  if (status === 'PASSED') return { text: 'Đạt', tone: 'ok' };
  if (status === 'FAILED') return { text: 'Chưa đạt', tone: 'neutral' };
  if (status === 'EXPIRED') return { text: 'Không nộp', tone: 'bad' };
  return { text: 'Đã nộp', tone: 'info' };
}

/** The first time a published result is opened its stamp drops; afterwards the page shows it at once. */
export const seenKey = (userId: string | undefined, assignmentId: string) => `dt-assessment-seen:${userId ?? 'anon'}:${assignmentId}`;

/** The one action on a ticket. */
export const ticketAction = (paper: Pick<MyPaper, 'status' | 'overdue'>) =>
  !isPending(paper.status) || paper.overdue ? 'Xem' : paper.status === 'IN_PROGRESS' ? 'Làm tiếp' : 'Làm bài';

/** Earlier papers to copy: the other departments of the same campaign first, each group in the server's order (latest first). */
export function sameCampaignFirst(copies: PaperCopySource[], campaignName?: string): PaperCopySource[] {
  if (!campaignName) return copies;
  return [...copies.filter((c) => c.campaignName === campaignName), ...copies.filter((c) => c.campaignName !== campaignName)];
}
