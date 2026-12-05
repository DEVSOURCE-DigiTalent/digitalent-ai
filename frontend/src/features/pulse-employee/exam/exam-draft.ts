import type { PulseExamKind, PulseExamQuestion } from '@/services/pulse.service';

/**
 * Bản nháp của bài làm có giám sát (phần tự luận + đáp án trắc nghiệm) lưu tạm trên máy người làm bài, để tải lại trang,
 * trình duyệt đóng giữa chừng hay một lần trang dựng lại không làm mất bài. Xóa khi nộp xong hoặc khi hủy bài làm.
 */

export interface ExamDraft {
  text: string;
  answers: Record<string, string>;
  savedAt: number;
}

/** Bản nháp cũ hơn chừng này thì bỏ. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function examDraftKey(userId: string | undefined, kind: PulseExamKind, courseId: string): string {
  return `dt-exam-draft:v1:${userId ?? 'anon'}:${kind}:${courseId}`;
}

export function readExamDraft(key: string, now = Date.now()): ExamDraft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<ExamDraft>;
    if (typeof draft.text !== 'string' || typeof draft.savedAt !== 'number' || now - draft.savedAt > MAX_AGE_MS) {
      localStorage.removeItem(key);
      return null;
    }
    const answers = draft.answers && typeof draft.answers === 'object' ? draft.answers : {};
    if (!draft.text.trim() && Object.keys(answers).length === 0) return null;
    return { text: draft.text, answers, savedAt: draft.savedAt };
  } catch {
    return null;
  }
}

export function writeExamDraft(key: string, text: string, answers: Record<string, string>, now = Date.now()) {
  try {
    if (!text.trim() && Object.keys(answers).length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify({ text, answers, savedAt: now } satisfies ExamDraft));
  } catch {
    // Bộ nhớ đầy hoặc bị chặn: bài vẫn làm tiếp, chỉ không có bản nháp.
  }
}

export function clearExamDraft(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/** Chỉ giữ đáp án của câu và phương án có trong đề vừa phát. */
export function answersForPaper(answers: Record<string, string>, questions: PulseExamQuestion[]): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const question of questions) {
    const chosen = answers[question.questionId];
    if (chosen && question.options.some((option) => option.optionId === chosen)) kept[question.questionId] = chosen;
  }
  return kept;
}
