import { describe, expect, it } from 'vitest';
import type { Assignment } from '@/services/assessment-paper.service';
import type { TaskDetail, TaskSummary } from '@/services/post-assessment.service';
import {
  funnelOf,
  isEmptyTask,
  paperStateOf,
  phaseNow,
  phaseSegments,
  rowGroupOf,
  rowGroups,
  shareOf,
  stepCaptions,
  sumStages,
  taskDue,
  taskStateOf,
} from '../lib/desk';

const TODAY = '2026-12-20';
const SCHEDULE = { startDate: '2026-12-15', assignDueDate: '2026-12-23', submitDueDate: '2027-01-08', reviewDueDate: '2027-01-15' };

const task = (over: Partial<TaskSummary> = {}): TaskSummary => ({
  id: 't1', campaignId: 'c1', kind: 'DEPARTMENT', departmentId: 'd1', title: 'Sale', status: 'OPEN', handledByOwner: false,
  handler: { kind: 'MANAGER', name: 'Trần Minh Khoa' }, eligibleCount: 4, assignedCount: 0, submittedCount: 0, gradedCount: 0, flags: [],
  ...over,
});

const paper = (status: Assignment['status'], extra: Partial<Assignment> = {}): Assignment => ({
  id: 'a1', employeeId: 'e1', fullName: 'An', employeeCode: 'E1', departmentName: 'Sale', status,
  assignedAt: '2026-12-16T02:00:00Z', dueAt: '2027-01-05T16:59:59Z', reopened: false, overdue: false, isSelf: false, ...extra,
});

describe('phases', () => {
  it('splits the four dates into three phases, today inside the first one', () => {
    const [assign, work, grade] = phaseSegments(SCHEDULE, TODAY);
    expect(assign).toMatchObject({ label: 'Giao bài', from: '2026-12-15', to: '2026-12-23', days: 9, state: 'current' });
    expect(assign!.fill).toBeCloseTo(5.5 / 9);
    expect(work).toMatchObject({ label: 'Làm bài', from: '2026-12-24', to: '2027-01-08', days: 16, state: 'todo', fill: 0 });
    expect(grade).toMatchObject({ label: 'Chấm', from: '2027-01-09', to: '2027-01-15', days: 7, state: 'todo' });
  });

  it('knows the phase of a day, before the start and after the grading too', () => {
    expect(phaseNow(SCHEDULE, '2026-12-14')).toBe(-1);
    expect(phaseNow(SCHEDULE, '2026-12-23')).toBe(0);
    expect(phaseNow(SCHEDULE, '2026-12-24')).toBe(1);
    expect(phaseNow(SCHEDULE, '2027-01-15')).toBe(2);
    expect(phaseNow(SCHEDULE, '2027-01-16')).toBe(3);
    expect(phaseSegments(SCHEDULE, '2027-01-16').every((s) => s.state === 'done' && s.fill === 1)).toBe(true);
  });

  it('gives the task page the hand-in date once nobody is left to give a paper', () => {
    expect(taskDue(SCHEDULE, true, TODAY)).toMatchObject({ label: 'Hạn giao bài', day: '2026-12-23', daysLeft: 3 });
    expect(taskDue(SCHEDULE, false, TODAY)).toMatchObject({ label: 'Hạn nộp bài', day: '2027-01-08', daysLeft: 19, soon: false });
    expect(taskDue(SCHEDULE, false, '2027-01-10')).toMatchObject({ label: 'Hạn chấm' });
  });
});

describe('people step by step', () => {
  it('adds up the people of the tasks that assess somebody, then counts them cumulatively', () => {
    const stages = sumStages([
      task({ eligibleCount: 4, assignedCount: 4, submittedCount: 3, gradedCount: 1 }),
      task({ eligibleCount: 3 }),
      task({ status: 'SKIPPED', eligibleCount: 5 }),
      task({ status: 'PUBLISHED', eligibleCount: 2, assignedCount: 2, submittedCount: 2, gradedCount: 2 }),
    ]);
    expect(stages).toEqual({ waiting: 3, working: 1, submitted: 2, graded: 1, published: 2 });
    expect(funnelOf(stages)).toEqual({ eligible: 9, assigned: 6, submitted: 5, graded: 3, published: 2 });
    expect(shareOf(3, 9)).toBe('33%');
    expect(shareOf(0, 0)).toBe('');
  });
});

describe('a task in words', () => {
  it('warns only when the assign due date presses or passed, and says nothing about a task nobody can do yet', () => {
    expect(taskStateOf(task(), '2026-12-28', TODAY)).toEqual({ label: 'Chưa giao bài', tone: 'neutral' });
    expect(taskStateOf(task(), '2026-12-22', TODAY)).toEqual({ label: 'Chưa giao bài', tone: 'warn', detail: 'Còn 2 ngày để giao bài' });
    expect(taskStateOf(task(), TODAY, TODAY)).toMatchObject({ detail: 'Hạn giao bài hôm nay' });
    expect(taskStateOf(task({ flags: ['ASSIGN_OVERDUE'] }), '2026-12-18', TODAY)).toMatchObject({ label: 'Quá hạn giao bài', tone: 'bad' });
    expect(taskStateOf(task({ eligibleCount: 0 }), '2026-12-22', TODAY)).toEqual({ label: 'Chưa ai đủ điều kiện', tone: 'neutral' });
    expect(isEmptyTask(task({ eligibleCount: 0 }))).toBe(true);
  });

  it('names what an assigned task waits for: papers to grade, work under way, the publication', () => {
    const assigned = { status: 'ASSIGNED' as const, assignedCount: 4 };
    expect(taskStateOf(task({ ...assigned, submittedCount: 3, gradedCount: 1 }), SCHEDULE.assignDueDate, TODAY))
      .toEqual({ label: 'Chờ chấm 2 bài', tone: 'info', detail: '3/4 đã nộp' });
    expect(taskStateOf(task({ ...assigned, submittedCount: 1, gradedCount: 1 }), SCHEDULE.assignDueDate, TODAY))
      .toMatchObject({ label: 'Đang làm bài', detail: '1/4 đã nộp' });
    expect(taskStateOf(task({ ...assigned, submittedCount: 4, gradedCount: 4 }), SCHEDULE.assignDueDate, TODAY))
      .toMatchObject({ label: 'Chờ công bố', tone: 'ok' });
    expect(taskStateOf(task({ status: 'PUBLISHED' }), SCHEDULE.assignDueDate, TODAY)).toMatchObject({ label: 'Đã công bố' });
  });

  it('groups the rows by who has to act, nobody to assess apart', () => {
    const mine = task({ id: 'm', kind: 'MANAGERS', handler: { kind: 'OWNER' } });
    const taken = task({ id: 'k', handledByOwner: true });
    const headless = task({ id: 'h', handler: { kind: 'NONE' }, flags: ['NO_MANAGER'] });
    const empty = task({ id: 'e', handler: { kind: 'NONE' }, eligibleCount: 0, flags: ['NO_MANAGER'] });
    const head = task({ id: 's' });
    expect([mine, taken, headless, empty, head].map(rowGroupOf)).toEqual(['MINE', 'MINE', 'NO_HEAD', 'EMPTY', 'HEAD']);
    expect(rowGroups([head, empty, headless, mine]).map((g) => [g.group, g.tasks.map((t) => t.id)]))
      .toEqual([['MINE', ['m']], ['NO_HEAD', ['h']], ['HEAD', ['s']], ['EMPTY', ['e']]]);
  });
});

describe('a paper in the people table', () => {
  it('says the state without the dates the table shows beside it', () => {
    expect(paperStateOf(paper('ASSIGNED'))).toEqual({ label: 'Chưa mở bài', tone: 'neutral' });
    expect(paperStateOf(paper('IN_PROGRESS'))).toEqual({ label: 'Đang làm', tone: 'info' });
    expect(paperStateOf(paper('IN_PROGRESS', { overdue: true }))).toEqual({ label: 'Quá hạn nộp', tone: 'bad' });
    expect(paperStateOf(paper('ASSIGNED', { reopened: true }))).toEqual({ label: 'Đã gia hạn', tone: 'warn' });
    expect(paperStateOf(paper('SUBMITTED', { submittedAt: '2026-12-20T03:00:00Z' }))).toEqual({ label: 'Chờ chấm', tone: 'info' });
    expect(paperStateOf(paper('GRADED', { verdict: 'PASSED' }))).toEqual({ label: 'Đạt · chưa công bố', tone: 'ok' });
    expect(paperStateOf(paper('FAILED'))).toEqual({ label: 'Chưa đạt', tone: 'neutral' });
    expect(paperStateOf(paper('EXPIRED'))).toEqual({ label: 'Không nộp', tone: 'neutral' });
  });

  it('writes under each step what is done and by when', () => {
    const detail = {
      task: { status: 'ASSIGNED', publishedAt: null },
      campaign: { assignDueAt: '2026-12-23T16:59:59Z', submitDueAt: '2027-01-08T16:59:59Z', reviewDueAt: '2027-01-15T16:59:59Z' },
      paper: { id: 'p', title: 'Bài', sectionKinds: ['MULTIPLE_CHOICE', 'ESSAY'], problemCount: 0, locked: true },
      eligible: [],
      assignments: [paper('IN_PROGRESS'), paper('SUBMITTED', { id: 'a2', employeeId: 'e2' }), paper('GRADED', { id: 'a3', employeeId: 'e3', verdict: 'PASSED' })],
    } as unknown as TaskDetail;
    expect(stepCaptions(detail)).toEqual([
      '2 khối · đủ để giao',
      '3/3 người có bài · hạn 23/12',
      '2/3 đã nộp · hạn 08/01',
      '1/2 đã chấm · hạn 15/01',
    ]);
    const fresh = { ...detail, paper: null, assignments: [], eligible: [{ employeeId: 'e1', fullName: 'An', hasPaper: false }] } as unknown as TaskDetail;
    expect(stepCaptions(fresh)).toEqual(['Chưa soạn', '0/1 người có bài · hạn 23/12', 'Hạn nộp 08/01', 'Hạn chấm 15/01']);
  });
});
