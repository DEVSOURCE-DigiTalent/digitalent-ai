import { describe, expect, it } from 'vitest';
import type { GradingSheet, SupportRequest } from '@/services/assessment-grading.service';
import {
  activeGraders,
  choiceTally,
  feedbackReady,
  formFromSheet,
  formProblems,
  gradeState,
  inputOf,
  liveSupportTo,
  missingToComplete,
  publishBlockerLines,
  sameForm,
  supportFormProblem,
  supportWork,
} from '../lib/grading';

// Spec §22 (v3.20): a grade is Đạt / Chưa đạt + a comment; multiple choice only counts right answers, for reference.
const sheet = (evaluation: Partial<NonNullable<GradingSheet['evaluation']>> | null = null) => ({
  answers: [
    { sectionId: 's1', correctCount: 3, questionCount: 4 },
    { sectionId: 's2', correctCount: null, questionCount: 0 },
    { sectionId: 's3', correctCount: 1, questionCount: 2 },
  ],
  evaluation: evaluation && { revision: 3, verdict: null, feedback: null, ...evaluation },
}) as unknown as GradingSheet;

describe('a grade being written', () => {
  it('starts empty, or from the grade saved', () => {
    expect(formFromSheet(sheet())).toEqual({ verdict: null, feedback: '' });
    expect(formFromSheet(sheet({ verdict: 'PASSED', feedback: 'Làm tốt phần báo giá.' }))).toEqual({ verdict: 'PASSED', feedback: 'Làm tốt phần báo giá.' });
  });

  it('needs a conclusion and a comment of 10 characters with words to finish', () => {
    expect(missingToComplete({ verdict: null, feedback: '' })).toEqual(['chưa chọn Đạt hay Chưa đạt', 'nhận xét cần ít nhất 10 ký tự']);
    expect(missingToComplete({ verdict: 'FAILED', feedback: '  ngắn  ' })).toEqual(['nhận xét cần ít nhất 10 ký tự']);
    expect(feedbackReady('..........!!')).toBe(false);
    expect(feedbackReady('Cần làm lại bảng số liệu.')).toBe(true);
    expect(missingToComplete({ verdict: 'FAILED', feedback: 'Cần làm lại bảng số liệu.' })).toEqual([]);
  });

  it('refuses a comment over 4000 characters, even in a draft', () => {
    expect(formProblems({ verdict: null, feedback: 'a'.repeat(4000) })).toEqual([]);
    expect(formProblems({ verdict: null, feedback: 'a'.repeat(4001) })).toEqual(['Nhận xét tối đa 4000 ký tự']);
  });

  it('sends the saved revision and an empty comment as null', () => {
    expect(inputOf(sheet(), { verdict: null, feedback: '   ' })).toEqual({ revision: 0, verdict: null, feedback: null });
    expect(inputOf(sheet({}), { verdict: 'PASSED', feedback: '  Đúng hạn, rõ ràng. ' })).toEqual({ revision: 3, verdict: 'PASSED', feedback: 'Đúng hạn, rõ ràng.' });
    expect(sameForm({ verdict: 'PASSED', feedback: 'Tốt ' }, { verdict: 'PASSED', feedback: ' Tốt' })).toBe(true);
    expect(sameForm({ verdict: 'PASSED', feedback: 'Tốt' }, { verdict: 'FAILED', feedback: 'Tốt' })).toBe(false);
  });

  it('adds up the right answers of the choice blocks only', () => {
    expect(choiceTally(sheet())).toEqual({ correct: 4, total: 6 });
    expect(choiceTally({ answers: [{ correctCount: null, questionCount: 0 }] } as unknown as GradingSheet)).toBeNull();
  });

  it('says where a paper stands without a score', () => {
    expect(gradeState({ status: 'PASSED', evaluationStatus: 'FINAL', verdict: 'PASSED', publishedAt: 'x', reviewerName: null } as never)).toEqual({ label: 'Đạt', tone: 'ok' });
    expect(gradeState({ status: 'GRADED', evaluationStatus: 'FINAL', verdict: 'FAILED', publishedAt: null, reviewerName: null } as never)).toEqual({ label: 'Chưa đạt · chưa công bố', tone: 'info' });
    expect(gradeState({ status: 'SUBMITTED', evaluationStatus: null, verdict: null, publishedAt: null, reviewerName: 'Mentor An' } as never)).toEqual({ label: 'Chờ Mentor An chấm', tone: 'warn' });
    expect(gradeState({ status: 'ASSIGNED', evaluationStatus: null, verdict: null, publishedAt: null, reviewerName: null } as never)).toBeNull();
  });
});

describe('publishing and help', () => {
  it('says why results cannot be published yet', () => {
    expect(publishBlockerLines({ ungraded: 2, awaitingApproval: 1, stillOpen: 0 } as never)).toEqual(['2 bài chưa chấm xong', '1 phiếu chấm chờ bạn duyệt']);
    expect(publishBlockerLines(null)).toEqual([]);
  });

  it('checks the help request form', () => {
    const base = { target: 'MENTOR' as const, wantsCompose: false, wantsGrading: true, message: 'Nhờ chấm giúp bài video.' };
    expect(supportFormProblem(base)).toBeNull();
    expect(supportFormProblem({ ...base, target: null })).toBe('Chọn gửi tới R&D hay mentor DigiTalent.');
    expect(supportFormProblem({ ...base, wantsGrading: false })).toBe('Chọn việc cần hỗ trợ: soạn bài, chấm bài hoặc cả hai.');
    expect(supportFormProblem({ ...base, message: 'ngắn' })).toBe('Lời nhắn cần ít nhất 10 ký tự.');
    expect(supportFormProblem({ ...base, message: '..........!!' })).toBe('Lời nhắn bằng chữ.');
    expect(supportWork({ wantsCompose: true, wantsGrading: true })).toBe('Soạn và chấm bài');
  });

  it('finds the live request per target and the helpers who may grade', () => {
    const requests = [
      { id: '1', target: 'MENTOR', status: 'DONE', wantsGrading: true, handlerUserId: 'm0' },
      { id: '2', target: 'MENTOR', status: 'IN_PROGRESS', wantsGrading: true, handlerUserId: 'm1', handlerName: 'Mentor An' },
      { id: '3', target: 'RND', status: 'IN_PROGRESS', wantsGrading: false, handlerUserId: 'r1' },
    ] as unknown as SupportRequest[];
    expect(liveSupportTo(requests, 'MENTOR')?.id).toBe('2');
    expect(liveSupportTo(requests, 'RND')?.id).toBe('3');
    expect(activeGraders(requests)).toEqual([{ userId: 'm1', name: 'Mentor An', target: 'MENTOR' }]);
  });
});
