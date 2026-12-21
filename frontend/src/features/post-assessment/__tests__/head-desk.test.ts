import { describe, expect, it } from 'vitest';
import type { Assignment } from '@/services/assessment-paper.service';
import type { EligiblePerson, MyTask, TaskDetail } from '@/services/post-assessment.service';
import { deskAgenda, deskGo, deskNextLine, deskPage, deskPeople, isLiveTask, taskProgress } from '../lib/head-desk';
import { deskTasks } from '../lib/task-flow';

const TODAY = '2026-12-20';

const person = (id: string, fullName: string, hasPaper = false): EligiblePerson => ({
  employeeId: id, fullName, employeeCode: id, departmentName: 'Kinh doanh', completed: [], hasPaper,
});

const paperOf = (id: string, fullName: string, status: Assignment['status'], extra: Partial<Assignment> = {}): Assignment => ({
  id: `a-${id}`, employeeId: id, fullName, employeeCode: id, departmentName: 'Kinh doanh', status,
  assignedAt: '2026-12-15T02:00:00Z', dueAt: '2026-12-30T16:59:59Z', reopened: false, overdue: false, isSelf: false, ...extra,
});

const TASK: MyTask['task'] = {
  id: 't1', campaignId: 'c1', kind: 'DEPARTMENT', title: 'Kinh doanh', status: 'OPEN', flags: [], eligibleCount: 3,
  assignedCount: 0, submittedCount: 0, handledByOwner: false, handler: { kind: 'MANAGER', name: 'Phạm Thị Quản Lý' },
};

const item = (over: Partial<MyTask['task']> = {}, campaign: Partial<MyTask> = {}): MyTask => ({
  task: { ...TASK, ...over },
  campaignName: 'Đợt A', campaignStatus: 'OPEN', objective: '',
  startsAt: '2026-12-14T17:00:00Z', assignDueAt: '2026-12-24T16:59:59Z', submitDueAt: '2027-01-03T16:59:59Z', reviewDueAt: '2027-01-10T16:59:59Z',
  ...campaign,
});

function detail(over: Partial<TaskDetail> = {}): TaskDetail {
  return {
    task: TASK,
    campaign: {
      id: 'c1', name: 'Đợt A', objective: '', status: 'OPEN', courses: [],
      startsAt: '2026-12-14T17:00:00Z', assignDueAt: '2026-12-24T16:59:59Z', submitDueAt: '2027-01-03T16:59:59Z', reviewDueAt: '2027-01-10T16:59:59Z',
    },
    eligible: [person('e1', 'An'), person('e2', 'Bình'), person('e3', 'Châu')],
    notCompletedCount: 0,
    headsElsewhereCount: 0,
    paper: null,
    assignments: [],
    canManage: true,
    canAssign: true,
    ...over,
  } as TaskDetail;
}

describe('isLiveTask', () => {
  it('keeps the tasks of a running campaign whose results are not out', () => {
    expect(isLiveTask(item())).toBe(true);
    expect(isLiveTask(item({ status: 'ASSIGNED' }))).toBe(true);
    expect(isLiveTask(item({ status: 'PUBLISHED' }))).toBe(false);
    expect(isLiveTask(item({ status: 'SKIPPED' }))).toBe(false);
    expect(isLiveTask(item({}, { campaignStatus: 'CLOSED' }))).toBe(false);
  });
});

describe('deskPage', () => {
  const many = Array.from({ length: 13 }, (_, i) => item({ id: `l${i}` }, { campaignName: `Đợt ${String(i).padStart(2, '0')}` }));
  const ended = [
    item({ id: 'old', status: 'PUBLISHED', publishedAt: '2026-10-02T03:00:00Z' }, { campaignName: 'Quý ba', campaignStatus: 'CLOSED' }),
    item({ id: 'new', status: 'PUBLISHED', publishedAt: '2026-11-20T03:00:00Z' }, { campaignName: 'Kỹ năng số', campaignStatus: 'CLOSED' }),
  ];

  it('shows the running tasks ten per page, the ended ones apart, latest first', () => {
    const tasks = deskTasks([...many, ...ended], TODAY);
    const first = deskPage(tasks, null, '', 1);
    expect(first).toMatchObject({ view: 'live', live: 13, ended: 2, total: 13, page: 1, totalPages: 2 });
    expect(first.items).toHaveLength(10);
    expect(deskPage(tasks, null, '', 2).items).toHaveLength(3);
    expect(deskPage(tasks, null, '', 9).page).toBe(2); // a page past the end shows the last one
    expect(deskPage(tasks, 'ended', '', 1).items.map((t) => t.item.task.id)).toEqual(['new', 'old']);
  });

  it('opens on the ended tasks when nothing runs, and searches without accents', () => {
    const tasks = deskTasks(ended, TODAY);
    expect(deskPage(tasks, null, '', 1).view).toBe('ended');
    expect(deskPage(tasks, 'ended', 'ky nang', 1).items.map((t) => t.item.task.id)).toEqual(['new']);
    expect(deskPage(tasks, 'ended', 'kinh doanh', 1).total).toBe(2); // the department counts too
    expect(deskPage(tasks, 'ended', 'tài chính', 1).total).toBe(0);
  });
});

describe('deskAgenda', () => {
  it('lists the deadlines ahead, the nearest first, once per campaign', () => {
    const sales = item({ id: 's', eligibleCount: 2, assignedCount: 2, submittedCount: 0 });
    const marketing = item({ id: 'm', title: 'Marketing', eligibleCount: 3, assignedCount: 1 });
    const other = item({ id: 'o', campaignId: 'c2' }, { campaignName: 'Đợt B', assignDueAt: '2026-12-21T16:59:59Z' });
    const agenda = deskAgenda([sales, marketing, other], TODAY);
    expect(agenda.map((a) => `${a.day} ${a.label} ${a.campaignName}`)).toEqual([
      '2026-12-21 Giao bài Đợt B',
      '2026-12-24 Giao bài Đợt A',
      '2027-01-03 Nộp bài Đợt A',
      '2027-01-03 Nộp bài Đợt B',
      '2027-01-10 Chấm Đợt A',
      '2027-01-10 Chấm Đợt B',
    ]);
    expect(agenda[0]).toMatchObject({ daysLeft: 1, soon: true, done: false });
    // Marketing still has people without a paper, so "Giao bài" of Đợt A is not done
    expect(agenda[1]).toMatchObject({ daysLeft: 4, soon: false, done: false });
  });

  it('ticks "Giao bài" off once everybody has a paper, and drops the dates behind', () => {
    const agenda = deskAgenda([item({ eligibleCount: 2, assignedCount: 2 })], '2026-12-24');
    expect(agenda[0]).toMatchObject({ label: 'Giao bài', daysLeft: 0, done: true });
    expect(deskAgenda([item()], '2027-01-05').map((a) => a.label)).toEqual(['Chấm']);
    expect(deskAgenda([item({ status: 'PUBLISHED' })], TODAY)).toEqual([]);
  });
});

describe('deskGo', () => {
  it('leads to the real next step once the detail is known', () => {
    expect(deskGo(item(), detail(), TODAY)).toEqual({ kind: 'PAPER', label: 'Soạn bài', primary: true });
    const ready = { id: 'p', title: 'Bài', sectionKinds: ['ESSAY'], problemCount: 0, locked: false } as TaskDetail['paper'];
    expect(deskGo(item(), detail({ paper: ready }), TODAY)).toMatchObject({ kind: 'TASK', label: 'Giao bài' });
    const toGrade = detail({
      paper: ready,
      eligible: [person('e1', 'An', true)],
      assignments: [paperOf('e1', 'An', 'SUBMITTED', { submittedAt: '2026-12-19T02:00:00Z' })],
    });
    expect(deskGo(item(), toGrade, TODAY)).toEqual({ kind: 'GRADE', label: 'Chấm bài', primary: true, assignmentId: 'a-e1' });
  });

  it('guesses from the summary before the detail loads, and only looks at an ended task', () => {
    expect(deskGo(item(), undefined, TODAY)).toMatchObject({ kind: 'TASK', label: 'Giao bài', primary: true });
    expect(deskGo(item({ status: 'PUBLISHED' }, { campaignStatus: 'CLOSED' }), detail(), TODAY)).toMatchObject({ label: 'Xem', primary: false });
  });
});

describe('deskPeople', () => {
  it('lists papers to grade first, then people without a paper, working, graded', () => {
    const people = deskPeople(detail({
      eligible: [person('e1', 'An', true), person('e2', 'Bình'), person('e3', 'Châu', true), person('e4', 'Dương', true)],
      assignments: [
        paperOf('e1', 'An', 'IN_PROGRESS'),
        paperOf('e3', 'Châu', 'SUBMITTED', { submittedAt: '2026-12-19T02:00:00Z' }),
        paperOf('e4', 'Dương', 'GRADED', { verdict: 'PASSED', evaluationStatus: 'FINAL' }),
      ],
    }));
    expect(people.map((p) => `${p.name}: ${p.state.label}`)).toEqual([
      'Châu: Chờ chấm',
      'Bình: Chưa có bài',
      'An: Đang làm',
      'Dương: Đạt · chưa công bố',
    ]);
    expect(people[0]!.assignmentId).toBe('a-e3');
    expect(people[1]!.assignmentId).toBeUndefined();
  });
});

describe('taskProgress', () => {
  const ready = { id: 'p', title: 'Bài', sectionKinds: ['ESSAY'], problemCount: 0, locked: false } as TaskDetail['paper'];
  const view = (d: TaskDetail) => taskProgress(d).map((s) => `${s.label} ${Math.round(s.ratio * 100)}% ${s.caption}${s.current ? ' ←' : ''}`);

  it('fills each bar by its own share, counts only', () => {
    expect(view(detail())).toEqual([
      'Soạn bài 0% Chưa soạn ←',
      'Giao bài 0% 0/3 người có bài',
      'Nộp bài 0% Chưa giao bài',
      'Chấm & công bố 0% Chưa có bài nộp',
    ]);
    const incomplete = { ...ready!, problemCount: 2 };
    expect(view(detail({ paper: incomplete }))[0]).toBe('Soạn bài 50% Thiếu 2 mục ←');
    expect(view(detail({
      paper: ready,
      eligible: [person('e1', 'An', true), person('e2', 'Bình', true), person('e3', 'Châu', true), person('e4', 'Dương')],
      assignments: [
        paperOf('e1', 'An', 'IN_PROGRESS'),
        paperOf('e2', 'Bình', 'SUBMITTED', { submittedAt: '2026-12-19T02:00:00Z' }),
        paperOf('e3', 'Châu', 'GRADED', { verdict: 'PASSED', evaluationStatus: 'FINAL' }),
      ],
    }))).toEqual([
      'Soạn bài 100% Đã soạn',
      'Giao bài 75% 3/4 người có bài',
      'Nộp bài 67% 2/3 đã nộp ←',
      'Chấm & công bố 50% 1/2 đã chấm',
    ]);
  });

  it('fills the last bar once published', () => {
    const published = detail({
      task: { ...TASK, status: 'PUBLISHED' },
      paper: { ...ready!, locked: true },
      eligible: [person('e1', 'An', true)],
      assignments: [paperOf('e1', 'An', 'PASSED', { verdict: 'PASSED' })],
    });
    expect(view(published)).toEqual([
      'Soạn bài 100% Đã soạn',
      'Giao bài 100% 1/1 người có bài',
      'Nộp bài 100% 1/1 đã nộp',
      'Chấm & công bố 100% Đã công bố',
    ]);
  });
});

describe('deskNextLine', () => {
  const ready = { id: 'p', title: 'Bài', sectionKinds: ['ESSAY'], problemCount: 0, locked: false } as TaskDetail['paper'];

  it('says the next step in counts, never a date', () => {
    expect(deskNextLine(detail(), TODAY)).toEqual({ go: true, text: 'Soạn bài để giao cho 3 người.' });
    expect(deskNextLine(detail({ paper: { ...ready!, problemCount: 2 } }), TODAY)).toEqual({ go: true, text: 'Bài còn thiếu 2 mục.' });
    expect(deskNextLine(detail({ paper: ready }), TODAY)).toEqual({ go: true, text: '3 người chưa có bài.' });
    const working = detail({ paper: ready, eligible: [person('e1', 'An', true)], assignments: [paperOf('e1', 'An', 'IN_PROGRESS')] });
    expect(deskNextLine(working, TODAY)).toEqual({ go: false, text: '1 người đang làm bài.' });
    expect(deskNextLine(detail({ eligible: [] }), TODAY)).toEqual({ go: false, text: 'Chưa ai học xong đủ khóa của vị trí mình.' });
    // the assign window closed with nobody given a paper
    expect(deskNextLine(detail({ paper: ready }), '2026-12-26')).toEqual({ go: false, text: 'Đã hết hạn giao bài.' });
  });
});
