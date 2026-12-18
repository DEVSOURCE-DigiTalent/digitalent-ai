import { describe, expect, it } from 'vitest';
import type { GradingSheet, SupportRequest } from '@/services/assessment-grading.service';
import {
  activeGraders,
  evidenceProblem,
  formFromSheet,
  inputOf,
  levelName,
  liveOverall,
  livePointsByCriterion,
  liveSupportTo,
  missingToComplete,
  percentOf,
  pointsProblem,
  publishBlockerLines,
  readPoints,
  suggestedDomainLevel,
  suggestedLevel,
  supportFormProblem,
  supportWork,
  verdictProblem,
  type GradingForm,
} from '../lib/grading';

// A paper of 20 points: one choice question (2, answered right) and an essay graded on two lines (8 + 10).
const sheet = {
  passPercent: 70,
  totalPoints: 20,
  autoPoints: 2,
  sections: [
    { id: 's1', kind: 'MULTIPLE_CHOICE', questions: [{ id: 'q1', points: 2, competencyId: 'c1' }], rubric: [] },
    { id: 's2', kind: 'ESSAY', questions: [], rubric: [{ id: 'r1', maxPoints: 8, competencyId: 'c1' }, { id: 'r2', maxPoints: 10, competencyId: 'c2' }] },
  ],
  answers: [{ sectionId: 's1', choices: [{ questionId: 'q1', isCorrect: true }] }],
  criteria: [{ competencyId: 'c1', targetLevel: 2 }, { competencyId: 'c2', targetLevel: 1 }],
  domains: [{ categoryId: 'd1' }],
  evaluation: null,
} as unknown as GradingSheet;

const emptyForm = (): GradingForm => formFromSheet(sheet);

describe('points', () => {
  it('reads Vietnamese decimals and refuses what the server refuses', () => {
    expect(readPoints(' 7,5 ')).toBe(7.5);
    expect(readPoints('')).toBeNull();
    expect(readPoints('abc')).toBeNull();
    expect(pointsProblem('', 8)).toBeNull();
    expect(pointsProblem('x', 8)).toBe('Nhập một số');
    expect(pointsProblem('9', 8)).toBe('Từ 0 đến 8');
    expect(pointsProblem('1,234', 8)).toBe('Tối đa hai chữ số thập phân');
    expect(pointsProblem('7,25', 8)).toBeNull();
  });

  it('rounds a share half away from zero and caps it', () => {
    expect(percentOf(1, 3)).toBe(33.33);
    expect(percentOf(2, 3)).toBe(66.67);
    expect(percentOf(30, 20)).toBe(100);
    expect(percentOf(5, 0)).toBe(0);
  });
});

describe('a grade being typed', () => {
  it('adds the machine points and the valid lines only', () => {
    const form = { ...emptyForm(), points: { r1: '6', r2: '11' } }; // r2 over its maximum: not counted
    expect(liveOverall(sheet, form)).toEqual({ earned: 8, total: 20, percent: 40 });
    const byCriterion = livePointsByCriterion(sheet, form);
    expect(byCriterion.get('c1')).toEqual({ earned: 8, max: 10, percent: 80 });
    expect(byCriterion.get('c2')).toEqual({ earned: 0, max: 10, percent: 0 });
  });

  it('suggests levels without deciding them', () => {
    expect(suggestedLevel(2, 80, 70)).toBe(2);
    expect(suggestedLevel(2, 50, 70)).toBe(1);
    expect(suggestedLevel(1, 10, 70)).toBe(0);
    expect(suggestedLevel(3, null, 70)).toBe(3);
    expect(suggestedDomainLevel([2, 1, 3])).toBe(1);
    expect(suggestedDomainLevel([2, null])).toBeNull();
    expect(suggestedDomainLevel([])).toBeNull();
    expect(levelName(0)).toBe('Chưa đạt Cơ bản');
  });

  it('refuses a pass under the pass mark and evidence from a paper not passed', () => {
    expect(verdictProblem('PASSED', 65, 70)).toBe('Điểm tổng 65% chưa tới ngưỡng đạt 70%.');
    expect(verdictProblem('FAILED', 65, 70)).toBeNull();
    expect(verdictProblem('PASSED', 70, 70)).toBeNull();
    expect(evidenceProblem({ verdict: 'FAILED', countsAsEvidence: true })).toBe('Chỉ bài kết luận Đạt mới được tính là minh chứng năng lực.');
    expect(evidenceProblem({ verdict: 'PASSED', countsAsEvidence: true })).toBeNull();
  });

  it('lists what "Hoàn tất chấm" still needs', () => {
    expect(missingToComplete(sheet, emptyForm())).toEqual([
      '2 mục chưa có điểm', '2 tiêu chí chưa chọn mức đạt', '1 lĩnh vực chưa chốt mức', 'chưa có kết luận',
    ]);
    const done = { ...emptyForm(), points: { r1: '8', r2: '9' }, levels: { c1: 2, c2: 1 }, domains: { d1: 1 }, verdict: 'PASSED' as const };
    expect(missingToComplete(sheet, done)).toEqual([]);
  });

  it('sends empty values as null and evidence only with a pass', () => {
    const form = { ...emptyForm(), points: { r1: '7,5' }, notes: { r1: '  rõ ràng ' }, verdict: 'FAILED' as const, countsAsEvidence: true, feedback: '  ' };
    expect(inputOf(sheet, form)).toEqual({
      revision: 0,
      scores: [{ rubricItemId: 'r1', points: 7.5, comment: 'rõ ràng' }, { rubricItemId: 'r2', points: null, comment: null }],
      criteria: [{ competencyId: 'c1', achievedLevel: null, comment: null }, { competencyId: 'c2', achievedLevel: null, comment: null }],
      domains: [{ categoryId: 'd1', achievedLevel: null }],
      verdict: 'FAILED',
      countsAsEvidence: false,
      feedback: null,
    });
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
