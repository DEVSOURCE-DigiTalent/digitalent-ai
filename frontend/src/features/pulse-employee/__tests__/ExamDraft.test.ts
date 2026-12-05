import { afterEach, describe, expect, it } from 'vitest';
import { answersForPaper, clearExamDraft, examDraftKey, readExamDraft, writeExamDraft } from '../exam/exam-draft';

const key = examDraftKey('user-1', 'FINAL', 'course-1');

afterEach(() => clearExamDraft(key));

describe('exam draft', () => {
  it('keeps the essay and answers on the device until it is cleared', () => {
    writeExamDraft(key, 'Ghi chú minh chứng dài hơn ba mươi ký tự.', { q1: 'a' }, 1_000);
    expect(readExamDraft(key, 2_000)).toEqual({ text: 'Ghi chú minh chứng dài hơn ba mươi ký tự.', answers: { q1: 'a' }, savedAt: 1_000 });

    clearExamDraft(key);
    expect(readExamDraft(key, 2_000)).toBeNull();
  });

  it('drops an empty or week-old draft', () => {
    writeExamDraft(key, '   ', {}, 1_000);
    expect(readExamDraft(key, 2_000)).toBeNull();

    writeExamDraft(key, 'Bài cũ', {}, 1_000);
    expect(readExamDraft(key, 1_000 + 8 * 24 * 60 * 60 * 1000)).toBeNull();
  });

  it('keeps only answers that still match a question and option of the paper', () => {
    const paper = [
      { questionId: 'q1', number: 1, content: 'Một', options: [{ optionId: 'a', content: 'A' }, { optionId: 'b', content: 'B' }] },
      { questionId: 'q2', number: 2, content: 'Hai', options: [{ optionId: 'c', content: 'C' }] },
    ];
    expect(answersForPaper({ q1: 'b', q2: 'x', q9: 'a' }, paper)).toEqual({ q1: 'b' });
  });
});
