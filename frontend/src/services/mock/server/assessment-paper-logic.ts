import type {
  AnswerFile,
  AnswerFileKind,
  AnswerMode,
  AssessmentFile,
  Assignment,
  AssignmentStatus,
  DocumentType,
  Paper,
  PaperOption,
  PaperPreset,
  PaperProblem,
  PaperQuestion,
  PaperSection,
  PaperSettings,
  PaperSummary,
  RubricItem,
  SectionKind,
} from '../../assessment-paper.service';
import { BLOCKS, PAPER_LIMITS } from '../../../features/post-assessment/lib/paper';
import { COMPETENCY_BY_ID } from './catalog';
import { PostAssessmentRuleError, endOf, hasWords, type MockPostAssessmentCampaign, type MockPostAssessmentTask } from './post-assessment-logic';
import type { OrgData } from './types';

/**
 * Bài đánh giá in mock mode (schema v3.18): the same rules as the backend (PaperSettings, PaperChecker, PaperEditor,
 * AssignPaperUseCase, AnswerWorkspace, SubmitMyPaperUseCase), on the demo organization's data. File contents never reach
 * localStorage: they live as object URLs until the page reloads.
 */

export interface MockStoredFile {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface MockPaperSection {
  id: string;
  kind: SectionKind;
  title: string;
  prompt: string;
  settings: PaperSettings;
  material?: MockStoredFile | null;
  questions: PaperQuestion[];
  rubric: RubricItem[];
  removed?: boolean;
  sortOrder: number;
}

export interface MockPaper {
  id: string;
  title: string;
  instructions: string;
  lockedAt?: string | null;
  sections: MockPaperSection[];
  updatedAt: string;
}

export interface MockAnswerFile {
  id: string;
  sectionId: string;
  kind: AnswerFileKind;
  /** 0 = a document, n = the n-th recording of the block. */
  takeNo: number;
  status: 'UPLOADING' | 'READY' | 'REMOVED';
  chunkCount: number;
  durationMs?: number | null;
  file?: MockStoredFile | null;
  createdAt: string;
}

export interface MockAnswer {
  sectionId: string;
  text?: string | null;
  choices: Record<string, string>;
  autoPoints?: number | null;
  maxPoints: number;
}

export interface MockAssignment {
  id: string;
  employeeId: string;
  assignedByEmployeeId?: string | null;
  assignedByName?: string | null;
  status: AssignmentStatus;
  assignedAt: string;
  dueAt: string;
  reopenedUntil?: string | null;
  reopenReason?: string | null;
  startedAt?: string | null;
  submittedAt?: string | null;
  cancelReason?: string | null;
  title: string;
  instructions: string;
  files: MockAnswerFile[];
  answers?: MockAnswer[];
  /** The grade of the submission (G4). */
  evaluation?: MockEvaluation | null;
  publishedAt?: string | null;
  /** The R&D account or mentor chosen to grade it (G5). */
  reviewerUserId?: string | null;
  reviewerName?: string | null;
}

/** A grade as the backend keeps it (task_evaluations + scores, criterion and domain levels). */
export interface MockEvaluation {
  status: 'DRAFT' | 'AWAITING_APPROVAL' | 'FINAL';
  revision: number;
  overallScore: number;
  verdict: 'PASSED' | 'FAILED' | null;
  countsAsEvidence: boolean;
  feedback: string | null;
  returnNote?: string | null;
  graderName: string | null;
  gradedByOutside: boolean;
  approvedByName?: string | null;
  approvedAt?: string | null;
  evaluatedAt: string;
  publishedAt?: string | null;
  scores: { rubricItemId: string; points: number; comment: string | null }[];
  criteria: { competencyId: string; achievedLevel: number; comment: string | null }[];
  domains: { categoryId: string; achievedLevel: number }[];
}

/** What the mock keeps on a task besides G1. */
export interface MockTaskPaperData {
  paper?: MockPaper | null;
  assignments?: MockAssignment[];
}

export const rule = (status: 400 | 409, message: string, code: string, field: string) =>
  new PostAssessmentRuleError(status, message, code, field);

// ----- Files ---------------------------------------------------------------------------------------------

/** Object URLs of the files uploaded in this page's life. */
const fileUrls = new Map<string, string>();
/** Chunks of the recordings being uploaded. */
const chunks = new Map<string, Blob[]>();

const canMakeUrl = () => typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';

export function keepFile(id: string, blob: Blob) {
  if (canMakeUrl()) fileUrls.set(id, URL.createObjectURL(blob));
}

export function fileDto(file: MockStoredFile): AssessmentFile {
  return { ...file, url: fileUrls.get(file.id) ?? '' };
}

export function appendChunk(fileId: string, blob: Blob) {
  chunks.set(fileId, [...(chunks.get(fileId) ?? []), blob]);
}

export function closeRecording(fileId: string, contentType: string): number {
  const parts = chunks.get(fileId) ?? [];
  chunks.delete(fileId);
  const blob = new Blob(parts, { type: contentType });
  keepFile(fileId, blob);
  return blob.size;
}

const EXTENSIONS: Record<string, { type: DocumentType | 'AUDIO' | 'VIDEO'; contentType: string }> = {
  '.docx': { type: 'WORD', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  '.doc': { type: 'WORD', contentType: 'application/msword' },
  '.pdf': { type: 'PDF', contentType: 'application/pdf' },
  '.xlsx': { type: 'EXCEL', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  '.xls': { type: 'EXCEL', contentType: 'application/vnd.ms-excel' },
  '.pptx': { type: 'POWERPOINT', contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  '.ppt': { type: 'POWERPOINT', contentType: 'application/vnd.ms-powerpoint' },
  '.png': { type: 'IMAGE', contentType: 'image/png' },
  '.jpg': { type: 'IMAGE', contentType: 'image/jpeg' },
  '.jpeg': { type: 'IMAGE', contentType: 'image/jpeg' },
  '.mp3': { type: 'AUDIO', contentType: 'audio/mpeg' },
  '.wav': { type: 'AUDIO', contentType: 'audio/wav' },
  '.m4a': { type: 'AUDIO', contentType: 'audio/mp4' },
  '.ogg': { type: 'AUDIO', contentType: 'audio/ogg' },
  '.weba': { type: 'AUDIO', contentType: 'audio/webm' },
  '.mp4': { type: 'VIDEO', contentType: 'video/mp4' },
  '.webm': { type: 'VIDEO', contentType: 'video/webm' },
  '.mov': { type: 'VIDEO', contentType: 'video/quicktime' },
};

const TYPE_LABEL: Record<string, string> = {
  WORD: 'Word', PDF: 'PDF', EXCEL: 'Excel', POWERPOINT: 'PowerPoint', IMAGE: 'ảnh PNG, JPG', AUDIO: 'audio MP3, M4A, WAV, OGG', VIDEO: 'video MP4, WebM, MOV',
};

/** The upload's clean name and content type, else why it is refused (backend AssessmentFileRules.Check). */
export function checkUpload(file: { name: string; size: number }, allowed: string[], id: string): MockStoredFile {
  const dot = file.name.lastIndexOf('.');
  const kind = EXTENSIONS[dot < 0 ? '' : file.name.slice(dot).toLowerCase()];
  if (!kind || !allowed.includes(kind.type)) {
    throw rule(400, `Chỉ nhận ${allowed.map((t) => TYPE_LABEL[t] ?? t).join(', ')}.`, 'FILE_TYPE_NOT_ALLOWED', 'file');
  }
  const limit = kind.type === 'VIDEO' ? PAPER_LIMITS.videoMb : kind.type === 'AUDIO' ? PAPER_LIMITS.audioMb : PAPER_LIMITS.documentMb;
  if (file.size === 0) throw rule(400, 'File trống.', 'FILE_CONTENT_MISMATCH', 'file');
  if (file.size > limit * 1024 * 1024) throw rule(400, `File tối đa ${limit} MB.`, 'FILE_TOO_LARGE', 'file');
  const name = file.name.replace(/[\\/:*?"<>|]/g, '_').trim().slice(-200) || 'file';
  return { id, fileName: name, contentType: kind.contentType, sizeBytes: file.size };
}

export const materialTypes = (kind: SectionKind): string[] =>
  kind === 'AUDIO_SCENARIO' ? ['AUDIO'] : kind === 'VIDEO_SCENARIO' ? ['VIDEO'] : kind === 'MULTIPLE_CHOICE' ? [] : ['WORD', 'PDF', 'EXCEL', 'POWERPOINT', 'IMAGE'];

// ----- Settings ------------------------------------------------------------------------------------------

const DOCUMENT_TYPES: DocumentType[] = ['WORD', 'PDF', 'EXCEL', 'POWERPOINT', 'IMAGE'];
const modesOf = (kind: SectionKind): AnswerMode[] => BLOCKS.find((b) => b.kind === kind)?.answerModes ?? ['TEXT'];

/** Backend PaperSettings.Normalize: keeps what the kind uses, fills the rest, refuses what makes no sense. */
export function normalizeSettings(kind: SectionKind, input?: PaperSettings | null): PaperSettings {
  const invalid = (message: string) => rule(400, message, 'SECTION_SETTINGS_INVALID', 'settings');
  const mode = input?.answerMode ?? modesOf(kind)[0]!;
  if (!modesOf(kind).includes(mode)) throw invalid('Cách trả lời không hợp với loại khối này.');
  const inRange = (value: number, max: number, message: string) => {
    if (!Number.isInteger(value) || value < 1 || value > max) throw invalid(message);
    return value;
  };
  const minutes = (fallback: number) =>
    inRange(input?.maxMinutes ?? fallback, PAPER_LIMITS.maxMinutes, `Thời lượng từ 1 đến ${PAPER_LIMITS.maxMinutes} phút.`);
  switch (mode) {
    case 'FILE': {
      const types = [...new Set<DocumentType>(input?.documentTypes ?? ['WORD', 'PDF'])];
      if (types.length === 0 || types.some((t) => !DOCUMENT_TYPES.includes(t))) throw invalid('Chọn ít nhất một loại file được nhận.');
      return {
        answerMode: mode,
        documentTypes: DOCUMENT_TYPES.filter((t) => types.includes(t)),
        maxFiles: inRange(input?.maxFiles ?? 3, PAPER_LIMITS.maxFiles, `Số file từ 1 đến ${PAPER_LIMITS.maxFiles}.`),
      };
    }
    case 'VIDEO': {
      const source = kind === 'VIDEO_PRESENTATION' ? input?.source ?? 'CAMERA' : 'CAMERA';
      if (!['CAMERA', 'SCREEN', 'BOTH'].includes(source)) throw invalid('Chọn quay camera, màn hình hoặc cả hai.');
      return { answerMode: mode, source, maxMinutes: minutes(5), allowUpload: input?.allowUpload ?? true };
    }
    case 'AUDIO':
      return { answerMode: mode, maxMinutes: minutes(3), allowUpload: input?.allowUpload ?? true };
    default:
      return { answerMode: mode };
  }
}

export function tracksOf(settings: PaperSettings): AnswerFileKind[] {
  if (settings.answerMode === 'AUDIO') return ['AUDIO'];
  if (settings.answerMode !== 'VIDEO') return [];
  return settings.source === 'SCREEN' ? ['SCREEN'] : settings.source === 'BOTH' ? ['CAMERA', 'SCREEN'] : ['CAMERA'];
}

// ----- The paper -----------------------------------------------------------------------------------------

const LABEL: Record<SectionKind, string> = Object.fromEntries(BLOCKS.map((b) => [b.kind, b.label])) as Record<SectionKind, string>;
export const labelOf = (kind: SectionKind) => LABEL[kind] ?? kind;
const graded = (kind: SectionKind) => kind !== 'MULTIPLE_CHOICE';

export const activeSections = (paper: MockPaper) =>
  paper.sections.filter((s) => !s.removed).sort((a, b) => a.sortOrder - b.sortOrder);

export const pointsOf = (section: MockPaperSection) => graded(section.kind)
  ? section.rubric.reduce((sum, r) => sum + r.maxPoints, 0)
  : section.questions.reduce((sum, q) => sum + q.points, 0);

const measured = (sections: MockPaperSection[]) => new Set(sections.flatMap((s) =>
  (graded(s.kind) ? s.rubric.map((r) => r.competencyId) : s.questions.map((q) => q.competencyId))).filter(Boolean) as string[]);

const competencyName = (id: string) => COMPETENCY_BY_ID.get(id)?.name ?? 'Mục chấm';

/** Backend PaperChecker.Problems. */
export function problemsOf(paper: MockPaper, campaign: MockPostAssessmentCampaign): PaperProblem[] {
  const sections = activeSections(paper);
  if (sections.length === 0) return [{ sectionId: null, code: 'NO_SECTION', message: 'Bài chưa có khối nào.' }];
  const allowed = new Set(campaign.criteria.map((c) => c.competencyId));
  const problems: PaperProblem[] = [];
  for (const section of sections) {
    const add = (code: string, message: string) => problems.push({ sectionId: section.id, code, message });
    if (!graded(section.kind)) {
      if (section.questions.length === 0) add('QUESTION_MISSING', 'Chưa có câu hỏi.');
      section.questions.forEach((question, index) => {
        const problem = questionProblem(question, allowed);
        if (problem) add('QUESTION_INVALID', `Câu ${index + 1}: ${problem}`);
      });
      continue;
    }
    if (!hasWords(section.prompt)) add('PROMPT_MISSING', 'Chưa có đề bài.');
    if ((section.kind === 'AUDIO_SCENARIO' || section.kind === 'VIDEO_SCENARIO') && !section.material) {
      add('MATERIAL_MISSING', section.kind === 'AUDIO_SCENARIO' ? 'Chưa có file audio tình huống.' : 'Chưa có video tình huống.');
    }
    if (section.rubric.length === 0) add('RUBRIC_MISSING', 'Chưa có mục chấm điểm.');
    section.rubric.forEach((item, index) => {
      if (!hasWords(item.title)) add('RUBRIC_INVALID', `Mục chấm ${index + 1}: chưa có tên.`);
      else if (!item.competencyId || !allowed.has(item.competencyId)) add('RUBRIC_INVALID', `Mục chấm ${index + 1}: chưa chọn tiêu chí của đợt.`);
    });
  }
  const covered = measured(sections);
  for (const criterion of campaign.criteria.filter((c) => !covered.has(c.competencyId))) {
    problems.push({ sectionId: null, code: 'CRITERION_NOT_COVERED', message: `Chưa có câu hỏi hay mục chấm nào đo tiêu chí “${competencyName(criterion.competencyId)}”.` });
  }
  return problems;
}

function questionProblem(question: PaperQuestion, allowed: Set<string>): string | null {
  if (!hasWords(question.text)) return 'chưa có nội dung.';
  if (question.options.length < PAPER_LIMITS.minOptions) return `cần ít nhất ${PAPER_LIMITS.minOptions} phương án.`;
  if (question.options.some((o) => !o.text.trim())) return 'có phương án để trống.';
  if (new Set(question.options.map((o) => o.text.trim().toLowerCase())).size !== question.options.length) return 'có hai phương án giống nhau.';
  if (question.options.filter((o) => o.isCorrect).length !== 1) return 'chọn đúng một đáp án.';
  return !question.competencyId || !allowed.has(question.competencyId) ? 'chưa chọn tiêu chí của đợt.' : null;
}

export function sectionDto(section: MockPaperSection, withAnswers: boolean): PaperSection {
  return {
    id: section.id,
    kind: section.kind,
    title: section.title,
    prompt: section.prompt,
    settings: normalizeSettings(section.kind, section.settings),
    material: section.material ? fileDto(section.material) : null,
    questions: section.questions.map((q) => ({
      ...q,
      options: q.options.map((o) => ({ id: o.id, text: o.text, isCorrect: withAnswers ? Boolean(o.isCorrect) : null })),
    })),
    rubric: section.rubric.map((r) => ({ ...r, description: withAnswers ? r.description : '' })),
    points: pointsOf(section),
  };
}

export function paperDto(paper: MockPaper, taskId: string, campaign: MockPostAssessmentCampaign, canEdit: boolean): Paper {
  const sections = activeSections(paper);
  return {
    id: paper.id,
    taskId,
    title: paper.title,
    instructions: paper.instructions,
    locked: Boolean(paper.lockedAt),
    canEdit: canEdit && !paper.lockedAt,
    totalPoints: sections.reduce((sum, s) => sum + pointsOf(s), 0),
    sections: sections.map((s) => sectionDto(s, true)),
    problems: problemsOf(paper, campaign),
    updatedAt: paper.updatedAt,
  };
}

export function paperSummary(paper: MockPaper | null | undefined, campaign: MockPostAssessmentCampaign): PaperSummary | null {
  if (!paper) return null;
  const sections = activeSections(paper);
  return {
    id: paper.id,
    title: paper.title,
    locked: Boolean(paper.lockedAt),
    totalPoints: sections.reduce((sum, s) => sum + pointsOf(s), 0),
    sectionKinds: sections.map((s) => s.kind),
    problemCount: problemsOf(paper, campaign).length,
  };
}

/** A new block's score sheet: one line per criterion nothing measures yet, else the first one (backend StartingRubric). */
export function startingRubric(campaign: MockPostAssessmentCampaign, sections: MockPaperSection[], newId: () => string): RubricItem[] {
  const covered = measured(sections);
  const open = campaign.criteria.filter((c) => !covered.has(c.competencyId));
  return (open.length > 0 ? open : campaign.criteria.slice(0, 1)).map((criterion) => ({
    id: newId(),
    competencyId: criterion.competencyId,
    title: competencyName(criterion.competencyId).slice(0, PAPER_LIMITS.title),
    description: criterion.rubric.levels.find((l) => l.level === criterion.targetLevel)?.description ?? '',
    maxPoints: 10,
  }));
}

export function addSection(paper: MockPaper, campaign: MockPostAssessmentCampaign, kind: SectionKind, newId: () => string,
  content: { title?: string; prompt?: string; settings?: PaperSettings } = {}): MockPaperSection {
  const sections = activeSections(paper);
  if (sections.length >= PAPER_LIMITS.sections) {
    throw rule(400, `Một bài có tối đa ${PAPER_LIMITS.sections} khối.`, 'TOO_MANY_SECTIONS', 'sections');
  }
  const section: MockPaperSection = {
    id: newId(),
    kind,
    title: content.title ?? labelOf(kind),
    prompt: content.prompt ?? '',
    settings: normalizeSettings(kind, content.settings),
    material: null,
    questions: [],
    rubric: graded(kind) ? startingRubric(campaign, sections, newId) : [],
    sortOrder: sections.length,
  };
  paper.sections.push(section);
  renumber(paper);
  return section;
}

export function renumber(paper: MockPaper) {
  activeSections(paper).forEach((s, index) => {
    s.sortOrder = index;
  });
}

export function moveSection(paper: MockPaper, sectionId: string, toIndex: number) {
  const sections = activeSections(paper);
  const from = sections.findIndex((s) => s.id === sectionId);
  if (from < 0) throw rule(400, 'Không tìm thấy khối này trong bài.', 'SECTION_NOT_FOUND', 'sectionId');
  const [moved] = sections.splice(from, 1);
  sections.splice(Math.max(0, Math.min(toIndex, sections.length)), 0, moved!);
  sections.forEach((s, index) => {
    s.sortOrder = index;
  });
}

const POINTS_MESSAGE = 'Điểm từ 0,25 đến 100, theo bước 0,25.';
const isPoints = (points: number) => points > 0 && points <= PAPER_LIMITS.maxPoints && Number.isInteger(points * 4);

/** Backend UpdatePaperSectionUseCase (+ its validator). */
export function saveSection(section: MockPaperSection, campaign: MockPostAssessmentCampaign, input: {
  title?: string; prompt?: string; settings?: PaperSettings; questions?: PaperQuestion[]; rubric?: RubricItem[];
}, newId: () => string) {
  const bad = (field: string, message: string) => rule(400, message, 'VALIDATION', field);
  if ((input.title ?? '').length > PAPER_LIMITS.title) throw bad('title', `Tên khối tối đa ${PAPER_LIMITS.title} ký tự.`);
  if ((input.prompt ?? '').length > PAPER_LIMITS.prompt) throw bad('prompt', `Đề bài tối đa ${PAPER_LIMITS.prompt} ký tự.`);
  if ((input.questions?.length ?? 0) > PAPER_LIMITS.questions) throw bad('questions', `Một khối có tối đa ${PAPER_LIMITS.questions} câu hỏi.`);
  if ((input.rubric?.length ?? 0) > PAPER_LIMITS.rubricItems) throw bad('rubric', `Một khối có tối đa ${PAPER_LIMITS.rubricItems} mục chấm.`);
  for (const question of input.questions ?? []) {
    if (!isPoints(question.points)) throw bad('points', POINTS_MESSAGE);
    if (question.options.length > PAPER_LIMITS.maxOptions) throw bad('options', `Mỗi câu có tối đa ${PAPER_LIMITS.maxOptions} phương án.`);
  }
  for (const item of input.rubric ?? []) if (!isPoints(item.maxPoints)) throw bad('maxPoints', POINTS_MESSAGE);
  const allowed = new Set(campaign.criteria.map((c) => c.competencyId));
  const used = [...(input.questions ?? []).map((q) => q.competencyId), ...(input.rubric ?? []).map((r) => r.competencyId)].filter(Boolean) as string[];
  if (used.some((id) => !allowed.has(id))) throw rule(400, 'Chỉ chọn được tiêu chí của đợt này.', 'CRITERION_NOT_IN_CAMPAIGN', 'competencyId');

  section.title = hasWords(input.title) ? input.title!.trim() : labelOf(section.kind);
  section.prompt = (input.prompt ?? '').trim();
  section.settings = normalizeSettings(section.kind, input.settings);
  if (graded(section.kind)) {
    if (input.rubric) {
      section.rubric = input.rubric.map((r) => ({
        id: r.id || newId(), competencyId: r.competencyId ?? null, title: (r.title ?? '').trim(), description: (r.description ?? '').trim(), maxPoints: r.maxPoints,
      }));
    }
  } else if (input.questions) {
    section.questions = input.questions.map((q) => ({
      id: q.id || newId(),
      competencyId: q.competencyId ?? null,
      text: (q.text ?? '').trim(),
      points: q.points,
      options: q.options.map((o): PaperOption => ({ id: o.id || newId(), text: (o.text ?? '').trim(), isCorrect: Boolean(o.isCorrect) })),
    }));
  }
}

// ----- Presets -------------------------------------------------------------------------------------------

interface PresetBlock { kind: SectionKind; title: string; prompt: string; settings?: PaperSettings }
interface MockPreset extends PaperPreset { instructions: string; blocks: PresetBlock[] }

const preset = (code: string, title: string, description: string, instructions: string, blocks: PresetBlock[]): MockPreset =>
  ({ code, title, description, instructions, blocks, sectionKinds: blocks.map((b) => b.kind) });

/** Same as the backend's PaperPresets. */
export const PRESETS: MockPreset[] = [
  preset('WORK_PRODUCT', 'Sản phẩm công việc thật', 'Nộp file đã làm trong công việc (Word, PDF, Excel, PowerPoint), kèm phần kể kết quả.',
    'Chọn một việc bạn đã làm sau khi học xong khóa. Không đưa mật khẩu, số thẻ hay thông tin riêng của khách hàng vào file.', [
      { kind: 'FILE_UPLOAD', title: 'Sản phẩm bạn đã làm', prompt: 'Tải lên báo cáo, bảng tính, kế hoạch hoặc tài liệu bạn đã làm bằng kỹ năng học được từ khóa.',
        settings: { documentTypes: ['WORD', 'PDF', 'EXCEL', 'POWERPOINT'] } },
      { kind: 'ESSAY', title: 'Kết quả mang lại',
        prompt: '1. Bạn áp dụng kỹ năng vào việc gì?\n2. Trước đây bạn làm việc đó như thế nào?\n3. Kết quả thay đổi ra sao (thời gian, số lỗi, phản hồi của người dùng)?' },
    ]),
  preset('PRESENTATION', 'Thuyết trình bằng video', 'Mỗi người quay một video trình bày, có thể kèm file slide.',
    'Trình bày như đang nói với đồng nghiệp trong phòng. Bạn được quay lại nhiều lần trước khi nộp.', [
      { kind: 'VIDEO_PRESENTATION', title: 'Video thuyết trình',
        prompt: 'Trình bày một việc bạn đã làm tốt hơn nhờ khóa học:\n- Vấn đề ban đầu là gì?\n- Bạn đã làm từng bước như thế nào?\n- Kết quả và bài học cho đồng nghiệp.',
        settings: { source: 'CAMERA', maxMinutes: 5 } },
      { kind: 'FILE_UPLOAD', title: 'File slide', prompt: 'Tải lên file slide hoặc tài liệu bạn dùng khi trình bày.',
        settings: { documentTypes: ['POWERPOINT', 'PDF'], maxFiles: 1 } },
    ]),
  preset('CUSTOMER_CALL', 'Xử lý cuộc gọi của khách hàng', 'Nghe audio cuộc gọi, trả lời bằng giọng nói rồi viết kế hoạch xử lý.',
    'Đặt mình vào vai người nhận cuộc gọi.', [
      { kind: 'AUDIO_SCENARIO', title: 'Trả lời khách hàng',
        prompt: 'Nghe cuộc gọi của khách hàng. Ghi âm câu trả lời của bạn như đang nói chuyện trực tiếp với họ.', settings: { answerMode: 'AUDIO', maxMinutes: 3 } },
      { kind: 'ESSAY', title: 'Kế hoạch xử lý', prompt: 'Sau cuộc gọi, bạn sẽ làm những bước nào, báo cho ai và trong bao lâu?' },
    ]),
  preset('VIDEO_CASE', 'Tình huống qua video', 'Xem video tình huống, rồi nêu cách xử lý.', 'Xem hết video trước khi trả lời. Bạn xem lại được nhiều lần.', [
    { kind: 'VIDEO_SCENARIO', title: 'Xử lý tình huống',
      prompt: 'Xem video tình huống rồi trả lời:\n1. Vấn đề nằm ở đâu?\n2. Bạn sẽ xử lý như thế nào, theo thứ tự nào?\n3. Làm gì để tình huống không lặp lại?' },
  ]),
  preset('KNOWLEDGE_PRACTICE', 'Kiến thức và thực hành', 'Câu trắc nghiệm kiểm tra nhanh, sau đó là một bài làm thật.',
    'Làm phần trắc nghiệm trước, sau đó làm bài thực hành.', [
      { kind: 'MULTIPLE_CHOICE', title: 'Kiểm tra nhanh', prompt: '' },
      { kind: 'FILE_UPLOAD', title: 'Bài thực hành', prompt: 'Làm bài theo yêu cầu dưới đây rồi tải file lên:\n(Viết yêu cầu của bài thực hành)' },
    ]),
];

/** A copy of another paper: the criteria not in this campaign are left to choose again. */
export function copySections(source: MockPaper, target: MockPaper, campaign: MockPostAssessmentCampaign, newId: () => string) {
  const allowed = new Set(campaign.criteria.map((c) => c.competencyId));
  const keep = (id?: string | null) => (id && allowed.has(id) ? id : null);
  target.title = source.title;
  target.instructions = source.instructions;
  target.sections = activeSections(source).map((s, index) => ({
    ...s,
    id: newId(),
    sortOrder: index,
    removed: false,
    questions: s.questions.map((q) => ({ ...q, id: newId(), competencyId: keep(q.competencyId), options: q.options.map((o) => ({ ...o, id: newId() })) })),
    rubric: s.rubric.map((r) => ({ ...r, id: newId(), competencyId: keep(r.competencyId) })),
  }));
}

// ----- Assignments ---------------------------------------------------------------------------------------

export const isPending = (status: AssignmentStatus) => status === 'ASSIGNED' || status === 'IN_PROGRESS';
export const isSubmitted = (status: AssignmentStatus) => status === 'SUBMITTED' || status === 'GRADED' || status === 'PASSED' || status === 'FAILED';
export const isGraded = (status: AssignmentStatus) => status === 'GRADED' || status === 'PASSED' || status === 'FAILED';
export const dueOf = (a: MockAssignment) => a.reopenedUntil ?? a.dueAt;
export const overdue = (a: MockAssignment, now: Date) => isPending(a.status) && now.getTime() > new Date(dueOf(a)).getTime();

export function assignmentDto(data: OrgData, a: MockAssignment, callerEmployeeId: string | undefined, now: Date): Assignment {
  const person = data.employees.find((e) => e.id === a.employeeId);
  return {
    id: a.id,
    employeeId: a.employeeId,
    fullName: person?.fullName ?? '',
    employeeCode: person?.employeeCode ?? '',
    departmentName: data.departments.find((d) => d.id === person?.departmentId)?.name ?? '',
    positionName: data.positions.find((p) => p.id === person?.jobPositionId)?.name ?? null,
    status: a.status,
    assignedAt: a.assignedAt,
    dueAt: dueOf(a),
    reopened: Boolean(a.reopenedUntil),
    overdue: overdue(a, now),
    startedAt: a.startedAt ?? null,
    submittedAt: a.submittedAt ?? null,
    cancelReason: a.cancelReason ?? null,
    isSelf: a.employeeId === callerEmployeeId,
    evaluationStatus: a.evaluation?.status ?? null,
    score: a.evaluation && a.evaluation.status !== 'DRAFT' ? a.evaluation.overallScore : null,
    verdict: a.evaluation && a.evaluation.status !== 'DRAFT' ? a.evaluation.verdict : null,
    reviewerUserId: a.reviewerUserId ?? null,
    reviewerName: a.reviewerName ?? null,
    publishedAt: a.publishedAt ?? null,
  };
}

/** Everyone given a paper in a task; a paper taken back only while the person has no other (backend ListAsync). */
export function assignmentList(data: OrgData, task: MockTaskPaperData, callerEmployeeId: string | undefined, now: Date): Assignment[] {
  const all = [...(task.assignments ?? [])].sort((a, b) => b.assignedAt.localeCompare(a.assignedAt));
  const shown = [...new Set(all.map((a) => a.employeeId))]
    .map((id) => all.find((a) => a.employeeId === id && a.status !== 'CANCELLED') ?? all.find((a) => a.employeeId === id)!);
  return shown.map((a) => assignmentDto(data, a, callerEmployeeId, now))
    .sort((a, b) => Number(a.status === 'CANCELLED') - Number(b.status === 'CANCELLED') || a.fullName.localeCompare(b.fullName, 'vi'));
}

export const countsOf = (task: MockTaskPaperData) => {
  const live = (task.assignments ?? []).filter((a) => a.status !== 'CANCELLED');
  return {
    assignedCount: live.length,
    submittedCount: live.filter((a) => isSubmitted(a.status)).length,
    gradedCount: live.filter((a) => isGraded(a.status)).length,
  };
};

export const day = (instant: string) => new Date(new Date(instant).getTime() + 7 * 3600_000).toISOString().slice(0, 10).split('-').reverse().join('/');

/** A reason somebody else reads: at least 10 characters, with words. */
export function checkReason(reason: unknown): string {
  const text = String(reason ?? '').trim();
  if (text.length < 10) throw rule(400, 'Lý do cần ít nhất 10 ký tự.', 'VALIDATION', 'reason');
  if (!hasWords(text)) throw rule(400, 'Ghi lý do bằng chữ.', 'VALIDATION', 'reason');
  if (text.length > 500) throw rule(400, 'Lý do tối đa 500 ký tự.', 'VALIDATION', 'reason');
  return text;
}

/** The last instant of a Vietnam day; a malformed day is refused. */
export function dayEnd(value: unknown, field: string): string {
  const text = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text < '2000-01-01' || text > '2100-12-31') throw rule(400, 'Ngày không hợp lệ.', 'VALIDATION', field);
  return endOf(text);
}

// ----- The employee's answers ----------------------------------------------------------------------------

/** The files that make the answer: every document, or the last recording uploaded whole (backend Counting). */
export function counting(files: MockAnswerFile[]): MockAnswerFile[] {
  const documents = files.filter((f) => f.takeNo === 0 && f.status === 'READY');
  if (documents.length > 0) return documents;
  const takes = [...new Set(files.filter((f) => f.takeNo > 0 && f.status !== 'REMOVED').map((f) => f.takeNo))].sort((a, b) => b - a);
  for (const take of takes) {
    const rows = files.filter((f) => f.takeNo === take && f.status !== 'REMOVED');
    if (rows.every((f) => f.status === 'READY')) return [...rows].sort((a, b) => a.kind.localeCompare(b.kind));
  }
  return [];
}

export const answerFileDto = (f: MockAnswerFile): AnswerFile => ({
  id: f.id, kind: f.kind, durationMs: f.durationMs ?? null, file: f.status === 'READY' && f.file ? fileDto(f.file) : null,
});

export const filesOfSection = (a: MockAssignment, sectionId: string) =>
  counting(a.files.filter((f) => f.sectionId === sectionId)).map(answerFileDto);

/** The paper may be worked on now (backend AnswerWorkspace.EnsureOpen). */
export function ensureOpen(a: MockAssignment, campaign: MockPostAssessmentCampaign, now: Date, started = true) {
  if (!isPending(a.status)) {
    throw a.status === 'CANCELLED'
      ? rule(409, 'Bài này đã được thu hồi.', 'ASSIGNMENT_CANCELLED', 'status')
      : rule(409, 'Bạn đã nộp bài này.', 'ALREADY_SUBMITTED', 'status');
  }
  if (campaign.status !== 'OPEN') throw rule(409, 'Đợt đánh giá không còn chạy.', 'CAMPAIGN_NOT_OPEN', 'status');
  if (now.getTime() > new Date(dueOf(a)).getTime()) {
    throw rule(409, 'Đã hết hạn nộp bài. Nhờ người giao bài gia hạn nếu cần.', 'SUBMISSION_CLOSED', 'status');
  }
  if (started && a.status !== 'IN_PROGRESS') throw rule(409, 'Bấm “Bắt đầu làm” trước.', 'NOT_STARTED', 'status');
}

export const canAnswer = (a: MockAssignment, campaign: MockPostAssessmentCampaign, now: Date) =>
  isPending(a.status) && campaign.status === 'OPEN' && now.getTime() <= new Date(dueOf(a)).getTime();

/** Backend SubmitMyPaperUseCase: every block answered, the multiple-choice points counted. */
export function submitAnswers(a: MockAssignment, paper: MockPaper, input: { sectionId: string; text?: string; choices?: Record<string, string> }[], now: Date) {
  const answers = new Map(input.map((x) => [x.sectionId, x]));
  const sections = activeSections(paper);
  const missing: { title: string; code: string; what: string }[] = [];
  for (const section of sections) {
    const answer = answers.get(section.id);
    const mode = normalizeSettings(section.kind, section.settings).answerMode;
    if (mode === 'CHOICE') {
      const left = section.questions.filter((q) => !q.options.some((o) => o.id === answer?.choices?.[q.id])).length;
      if (left > 0) missing.push({ title: section.title, code: 'ANSWER_MISSING', what: `còn ${left} câu chưa chọn` });
    } else if (mode === 'TEXT') {
      if (!hasWords(answer?.text)) missing.push({ title: section.title, code: 'ANSWER_MISSING', what: 'chưa viết câu trả lời' });
      if ((answer?.text ?? '').length > PAPER_LIMITS.answer) throw rule(400, `Mỗi phần viết tối đa ${PAPER_LIMITS.answer} ký tự.`, 'VALIDATION', 'text');
    } else if (counting(a.files.filter((f) => f.sectionId === section.id)).length === 0) {
      const document = mode === 'FILE';
      missing.push({ title: section.title, code: document ? 'FILE_REQUIRED' : 'RECORDING_REQUIRED', what: document ? 'chưa có file' : 'chưa có bản ghi' });
    }
  }
  if (missing.length > 0) {
    throw rule(400, `Chưa nộp được. ${missing.map((m) => `“${m.title}” ${m.what}`).join('; ')}.`, missing[0]!.code, 'answers');
  }
  a.answers = sections.map((section) => {
    const answer = answers.get(section.id);
    const mode = normalizeSettings(section.kind, section.settings).answerMode;
    const choices = mode === 'CHOICE' ? Object.fromEntries(section.questions.map((q) => [q.id, answer!.choices![q.id]!])) : {};
    const autoPoints = mode === 'CHOICE'
      ? section.questions.reduce((sum, q) => sum + (q.options.find((o) => o.id === choices[q.id])?.isCorrect ? q.points : 0), 0)
      : null;
    return { sectionId: section.id, text: mode === 'TEXT' ? answer!.text!.trim() : null, choices, autoPoints, maxPoints: pointsOf(section) };
  });
  for (const file of a.files.filter((f) => f.status === 'UPLOADING')) file.status = 'REMOVED';
  a.status = 'SUBMITTED';
  a.submittedAt = now.toISOString();
}

/** Where a task keeps its paper data. */
export const paperData = (task: MockPostAssessmentTask) => task as MockPostAssessmentTask & MockTaskPaperData;
