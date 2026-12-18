import { afterEach, describe, expect, it } from 'vitest';
import type { Assignment, PaperQuestion, PaperSection } from '@/services/assessment-paper.service';
import type { CampaignCriterion } from '@/services/post-assessment.service';
import {
  answersToSend, assignmentState, coverage, documentRule, draftKey, dueRange, emptyDraft, equipmentFor, fileProblem,
  formatBytes, formatDuration, materialRule, missingIn, orderAssignments, paperDue, parsePoints, pointsOf, progressOf,
  questionProblem, readDraft, reopenRange, taskStep, writeDraft,
} from '../lib/paper';

const criterion = (competencyId: string): CampaignCriterion => ({
  id: `crit-${competencyId}`, competencyId, competencyCode: `TT02-${competencyId}`, competencyName: competencyId,
  categoryId: 'cat-1', domainNumber: 1, domainName: 'Dữ liệu', targetLevel: 1, rubric: { levels: [] },
});

const question = (over: Partial<PaperQuestion> = {}): PaperQuestion => ({
  id: 'q1', competencyId: 'c1', text: 'Câu hỏi?', points: 1,
  options: [{ id: 'a', text: 'Đúng', isCorrect: true }, { id: 'b', text: 'Sai', isCorrect: false }],
  ...over,
});

const section = (over: Partial<PaperSection>): PaperSection => ({
  id: 's1', kind: 'ESSAY', title: 'Khối', prompt: 'Đề', settings: {}, questions: [], rubric: [], points: 10, ...over,
});

const assignment = (over: Partial<Assignment>): Assignment => ({
  id: 'a1', employeeId: 'e1', fullName: 'An', employeeCode: 'E1', departmentName: 'Sale', status: 'ASSIGNED',
  assignedAt: '2026-12-01T00:00:00Z', dueAt: '2026-12-10T16:59:59Z', reopened: false, overdue: false, isSelf: false, ...over,
});

describe('writing a paper', () => {
  it('reads points in quarter steps only, with a comma or a dot', () => {
    expect(parsePoints('2,5')).toBe(2.5);
    expect(parsePoints('0.25')).toBe(0.25);
    expect(parsePoints('0.3')).toBeNull();
    expect(parsePoints('0')).toBeNull();
    expect(parsePoints('101')).toBeNull();
    expect(parsePoints('')).toBeNull();
  });

  it('adds up the questions of a multiple choice block and the score sheet of the others', () => {
    const questions = [question({ points: 1 }), question({ id: 'q2', points: 2.5 })];
    const rubric = [{ id: 'r1', title: 'A', description: '', maxPoints: 4 }, { id: 'r2', title: 'B', description: '', maxPoints: 6 }];
    expect(pointsOf('MULTIPLE_CHOICE', { questions, rubric })).toBe(3.5);
    expect(pointsOf('VIDEO_PRESENTATION', { questions, rubric })).toBe(10);
  });

  it('says why a question is not ready, as the server does', () => {
    const criteria = [criterion('c1')];
    expect(questionProblem(question(), criteria)).toBeNull();
    expect(questionProblem(question({ text: ' ' }), criteria)).toBe('Chưa có nội dung');
    expect(questionProblem(question({ options: [{ id: 'a', text: 'Một', isCorrect: true }] }), criteria)).toBe('Cần ít nhất 2 phương án');
    expect(questionProblem(question({ options: [{ id: 'a', text: 'Một', isCorrect: true }, { id: 'b', text: ' ' }] }), criteria)).toBe('Có phương án để trống');
    expect(questionProblem(question({ options: [{ id: 'a', text: 'Một', isCorrect: true }, { id: 'b', text: 'MỘT' }] }), criteria)).toBe('Có hai phương án giống nhau');
    expect(questionProblem(question({ options: [{ id: 'a', text: 'Một' }, { id: 'b', text: 'Hai' }] }), criteria)).toBe('Chưa chọn đáp án đúng');
    expect(questionProblem(question({ competencyId: 'other' }), criteria)).toBe('Chưa chọn tiêu chí');
  });

  it('lists which criteria of the campaign the paper measures', () => {
    const sections = [
      section({ kind: 'MULTIPLE_CHOICE', questions: [question({ competencyId: 'c1' })] }),
      section({ id: 's2', kind: 'FILE_UPLOAD', rubric: [{ id: 'r', competencyId: 'c2', title: 'B', description: '', maxPoints: 5 }] }),
    ];
    expect(coverage(sections, [criterion('c1'), criterion('c2'), criterion('c3')]).map((c) => c.covered)).toEqual([true, true, false]);
  });
});

describe('files', () => {
  it('takes only the document types the block allows, up to the size limit', () => {
    const rule = documentRule(['WORD', 'PDF']);
    expect(fileProblem({ name: 'bao-cao.DOCX', size: 2048 }, rule)).toBeNull();
    expect(fileProblem({ name: 'bao-cao.pdf', size: 2048 }, rule)).toBeNull();
    expect(fileProblem({ name: 'bang.xlsx', size: 2048 }, rule)).toMatch(/^Chỉ nhận Word, PDF/);
    expect(fileProblem({ name: 'trong.pdf', size: 0 }, rule)).toBe('File trống.');
    expect(fileProblem({ name: 'lon.pdf', size: rule.maxMb * 1024 * 1024 + 1 }, rule)).toBe(`File tối đa ${rule.maxMb} MB.`);
  });

  it('gives a scenario its sound or video file and multiple choice none', () => {
    expect(materialRule('MULTIPLE_CHOICE')).toBeNull();
    expect(materialRule('AUDIO_SCENARIO')!.extensions).toContain('.mp3');
    expect(materialRule('VIDEO_SCENARIO')!.extensions).toContain('.mp4');
    expect(materialRule('ESSAY')!.extensions).toContain('.pdf');
  });

  it('writes sizes and lengths in Vietnamese style', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('2 KB');
    expect(formatBytes(5.25 * 1024 * 1024)).toBe('5,3 MB');
    expect(formatDuration(75_000)).toBe('1:15');
    expect(formatDuration(-5)).toBe('0:00');
  });
});

describe('handing it out', () => {
  it('moves through the three steps of a task', () => {
    const paper = { id: 'p', title: 'Bài', locked: false, totalPoints: 10, sectionKinds: [], problemCount: 1 };
    expect(taskStep({ paper: null, assignments: [] })).toBe(0);
    expect(taskStep({ paper, assignments: [] })).toBe(0);
    expect(taskStep({ paper: { ...paper, problemCount: 0 }, assignments: [] })).toBe(1);
    expect(taskStep({ paper: { ...paper, problemCount: 0 }, assignments: [assignment({ status: 'CANCELLED' })] })).toBe(1);
    expect(taskStep({ paper: { ...paper, problemCount: 0 }, assignments: [assignment({})] })).toBe(2);
  });

  it('puts late papers first and counts only the papers still handed out', () => {
    const list = [
      assignment({ id: 'done', fullName: 'Bình', status: 'SUBMITTED' }),
      assignment({ id: 'gone', fullName: 'Chi', status: 'CANCELLED' }),
      assignment({ id: 'late', fullName: 'Dũng', overdue: true }),
      assignment({ id: 'doing', fullName: 'An', status: 'IN_PROGRESS' }),
    ];
    expect(orderAssignments(list).map((a) => a.id)).toEqual(['late', 'doing', 'done', 'gone']);
    expect(progressOf(list)).toEqual({ total: 3, submitted: 1, graded: 0, overdue: 1 });
    expect(assignmentState(list[2]!)).toEqual({ label: 'Quá hạn', tone: 'bad' });
    expect(assignmentState(list[0]!)).toEqual({ label: 'Đã nộp', tone: 'ok' });
  });

  it('lets a due date run from today to the campaign submit date, a reopening from the day after the due date to the review date', () => {
    expect(dueRange('2026-12-20T16:59:59Z', '2026-12-18')).toEqual({ min: '2026-12-18', max: '2026-12-20' });
    // the due date (10/12 Vietnam) is past: from today on
    expect(reopenRange({ dueAt: '2026-12-10T16:59:59Z' }, '2026-12-31T16:59:59Z', '2026-12-18')).toEqual({ min: '2026-12-18', max: '2026-12-31' });
    // still ahead: from the day after it
    expect(reopenRange({ dueAt: '2026-12-25T16:59:59Z' }, '2026-12-31T16:59:59Z', '2026-12-18')).toEqual({ min: '2026-12-26', max: '2026-12-31' });
  });
});

describe('doing it', () => {
  afterEach(() => localStorage.clear());

  it('says what is still missing in each kind of block', () => {
    const draft = emptyDraft();
    const choice = section({ kind: 'MULTIPLE_CHOICE', questions: [question(), question({ id: 'q2' })] });
    expect(missingIn(choice, draft, [])).toBe('Còn 2 câu chưa chọn');
    expect(missingIn(choice, { ...draft, choices: { q1: 'a', q2: 'missing-option' } }, [])).toBe('Còn 1 câu chưa chọn');
    expect(missingIn(section({ kind: 'ESSAY' }), { ...draft, texts: { s1: ' … ' } }, [])).toBe('Chưa viết câu trả lời');
    expect(missingIn(section({ kind: 'ESSAY' }), { ...draft, texts: { s1: 'Bài làm' } }, [])).toBeNull();
    expect(missingIn(section({ kind: 'FILE_UPLOAD' }), draft, [])).toBe('Chưa có file');
    expect(missingIn(section({ kind: 'VIDEO_PRESENTATION' }), draft, [])).toBe('Chưa có video');
    expect(missingIn(section({ kind: 'AUDIO_SCENARIO', settings: { answerMode: 'AUDIO' } }), draft, [])).toBe('Chưa có bản ghi âm');
    expect(missingIn(section({ kind: 'AUDIO_SCENARIO', settings: { answerMode: 'TEXT' } }), draft, [])).toBe('Chưa viết câu trả lời');
    expect(missingIn(section({ kind: 'VIDEO_SCENARIO', settings: { answerMode: 'VIDEO' } }), draft, [{ id: 'f', kind: 'CAMERA' }])).toBeNull();
  });

  it('sends texts and choices only; files and recordings are already on the server', () => {
    const sections = [
      section({ id: 'e', kind: 'ESSAY' }),
      section({ id: 'm', kind: 'MULTIPLE_CHOICE', questions: [question(), question({ id: 'q2' })] }),
      section({ id: 'f', kind: 'FILE_UPLOAD' }),
    ];
    expect(answersToSend(sections, { texts: { e: '  Bài làm  ' }, choices: { q1: 'a' } })).toEqual([
      { sectionId: 'e', text: 'Bài làm' },
      { sectionId: 'm', choices: { q1: 'a' } },
    ]);
  });

  it('asks for the micro and the camera only where a recording needs them', () => {
    expect(equipmentFor([{ kind: 'ESSAY', settings: {} }])).toEqual([]);
    expect(equipmentFor([{ kind: 'VIDEO_PRESENTATION', settings: { source: 'SCREEN' } }])).toEqual(['micro']);
    expect(equipmentFor([{ kind: 'VIDEO_PRESENTATION', settings: { source: 'BOTH' } }]).sort()).toEqual(['camera', 'micro']);
    expect(equipmentFor([{ kind: 'AUDIO_SCENARIO', settings: { answerMode: 'AUDIO' } }])).toEqual(['micro']);
  });

  it('keeps a draft per person and paper, and ignores a broken one', () => {
    const key = draftKey('user-1', 'paper-1');
    expect(key).not.toBe(draftKey('user-2', 'paper-1'));
    expect(writeDraft(key, { texts: { s: 'Đang viết' }, choices: { q: 'a' } })).toBe(true);
    expect(readDraft(key)).toEqual({ texts: { s: 'Đang viết' }, choices: { q: 'a' } });
    localStorage.setItem(key, '{not json');
    expect(readDraft(key)).toBeNull();
    localStorage.setItem(key, JSON.stringify({ texts: 'x' }));
    expect(readDraft(key)).toBeNull();
  });

  it('tells how long is left on a paper', () => {
    const now = new Date('2026-12-18T03:00:00Z');
    expect(paperDue({ status: 'SUBMITTED', overdue: false, dueAt: '2026-12-18T16:59:59Z' }, now)).toEqual({ text: 'Đã nộp', tone: 'ok' });
    expect(paperDue({ status: 'ASSIGNED', overdue: true, dueAt: '2026-12-17T16:59:59Z' }, now)).toEqual({ text: 'Đã quá hạn nộp', tone: 'bad' });
    expect(paperDue({ status: 'ASSIGNED', overdue: false, dueAt: '2026-12-18T16:59:59Z' }, now).text).toBe('Hạn nộp: hôm nay');
    expect(paperDue({ status: 'ASSIGNED', overdue: false, dueAt: '2026-12-19T16:59:59Z' }, now).text).toBe('Hạn nộp: ngày mai');
    expect(paperDue({ status: 'IN_PROGRESS', overdue: false, dueAt: '2026-12-28T16:59:59Z' }, now)).toEqual({ text: 'Còn 10 ngày', tone: 'neutral' });
  });
});
