import { describe, expect, it } from 'vitest';
import type { Assignment } from '@/services/assessment-paper.service';
import type { EligiblePerson, MyTask, TaskDetail } from '@/services/post-assessment.service';
import { deskActionOf, deskHeadline, deskTasks, flowOf, nextStepOf, publishTally, taskStepOf } from '../lib/task-flow';

const TODAY = '2026-12-20';

const person = (id: string, fullName: string, hasPaper = false): EligiblePerson => ({
  employeeId: id, fullName, employeeCode: id, departmentName: 'Kinh doanh', completed: [], hasPaper,
});

const paperOf = (id: string, fullName: string, status: Assignment['status'], extra: Partial<Assignment> = {}): Assignment => ({
  id: `a-${id}`, employeeId: id, fullName, employeeCode: id, departmentName: 'Kinh doanh', status,
  assignedAt: '2026-12-15T02:00:00Z', dueAt: '2026-12-30T16:59:59Z', reopened: false, overdue: false, isSelf: false, ...extra,
});

function detail(over: Partial<TaskDetail> = {}): TaskDetail {
  return {
    task: { id: 't1', kind: 'DEPARTMENT', title: 'Kinh doanh', status: 'OPEN', flags: [], eligibleCount: 3, assignedCount: 0, submittedCount: 0, handledByOwner: false, handler: { kind: 'MANAGER', name: 'Phạm Thị Quản Lý' } },
    campaign: {
      id: 'c1', name: 'Đợt', objective: '', status: 'OPEN', courses: [],
      startsAt: '2026-12-14T17:00:00Z', assignDueAt: '2026-12-24T16:59:59Z', submitDueAt: '2027-01-03T16:59:59Z', reviewDueAt: '2027-01-10T16:59:59Z',
    },
    eligible: [person('e1', 'An'), person('e2', 'Bình'), person('e3', 'Châu')],
    notCompletedCount: 0,
    headsElsewhereCount: 0,
    paper: { id: 'p', title: 'Bài', sectionKinds: ['ESSAY'], problemCount: 0, locked: false },
    assignments: [],
    canManage: true,
    canAssign: true,
    ...over,
  } as TaskDetail;
}

describe('flowOf', () => {
  it('puts each person in one column: late first while working, the oldest paper first to grade', () => {
    const flow = flowOf(detail({
      eligible: [person('e1', 'An', true), person('e2', 'Bình', true), person('e3', 'Châu', true), person('e4', 'Dương'), person('e5', 'Hà', true), person('e6', 'Huy', true)],
      assignments: [
        paperOf('e1', 'An', 'IN_PROGRESS'),
        paperOf('e2', 'Bình', 'ASSIGNED', { overdue: true }),
        paperOf('e3', 'Châu', 'SUBMITTED', { submittedAt: '2026-12-19T02:00:00Z' }),
        paperOf('e5', 'Hà', 'SUBMITTED', { submittedAt: '2026-12-18T02:00:00Z' }),
        paperOf('e6', 'Huy', 'GRADED', { verdict: 'PASSED' }),
        paperOf('e7', 'Linh', 'CANCELLED', { cancelReason: 'Nghỉ phép dài ngày' }),
      ],
    }));
    expect(flow.waiting.map((p) => p.fullName)).toEqual(['Dương']);
    expect(flow.working.map((a) => a.fullName)).toEqual(['Bình', 'An']);
    expect(flow.submitted.map((a) => a.fullName)).toEqual(['Hà', 'Châu']);
    expect(flow.graded.map((a) => a.fullName)).toEqual(['Huy']);
    expect(flow.cancelled.map((a) => a.fullName)).toEqual(['Linh']);
  });
});

describe('taskStepOf', () => {
  it('keeps "Theo dõi" open while somebody can still hand in, a reopening included', () => {
    const working = [paperOf('e1', 'An', 'SUBMITTED'), paperOf('e2', 'Bình', 'IN_PROGRESS', { reopened: true })];
    expect(taskStepOf(detail({ assignments: working }))).toBe(2);
    const late = [paperOf('e1', 'An', 'SUBMITTED'), paperOf('e2', 'Bình', 'ASSIGNED', { overdue: true })];
    expect(taskStepOf(detail({ assignments: late }))).toBe(3);
  });

  it('starts at the paper and ends with the publication', () => {
    expect(taskStepOf(detail({ paper: null }))).toBe(0);
    expect(taskStepOf(detail({ paper: { id: 'p', title: 'Bài', sectionKinds: [], problemCount: 2, locked: false } }))).toBe(0);
    expect(taskStepOf(detail())).toBe(1);
    expect(taskStepOf(detail({ task: { ...detail().task, status: 'PUBLISHED' } }))).toBe(4);
  });
});

describe('nextStepOf', () => {
  it('asks for the paper first, then the people, before the assign due date', () => {
    expect(nextStepOf(detail({ paper: null }), TODAY)).toMatchObject({ action: 'COMPOSE', label: 'Soạn bài', text: 'Soạn bài rồi giao trước 24/12/2026.' });
    expect(nextStepOf(detail(), TODAY)).toMatchObject({ action: 'ASSIGN', text: 'Bài đã soạn xong. Chọn người và giao trước 24/12/2026.' });
  });

  it('sends to the oldest paper to grade once nobody is left to give one to', () => {
    const step = nextStepOf(detail({
      eligible: [person('e1', 'An', true), person('e2', 'Bình', true)],
      assignments: [
        paperOf('e1', 'An', 'SUBMITTED', { submittedAt: '2026-12-19T02:00:00Z' }),
        paperOf('e2', 'Bình', 'SUBMITTED', { submittedAt: '2026-12-17T02:00:00Z' }),
      ],
    }), TODAY);
    expect(step).toMatchObject({ action: 'GRADE', assignmentId: 'a-e2', text: '2 bài đã nộp đang chờ chấm.' });
  });

  it('puts an approval before grading, and skips papers a helper grades', () => {
    const step = nextStepOf(detail({
      eligible: [person('e1', 'An', true), person('e2', 'Bình', true)],
      assignments: [
        paperOf('e1', 'An', 'SUBMITTED', { reviewerUserId: 'u-rnd', reviewerName: 'R&D' }),
        paperOf('e2', 'Bình', 'SUBMITTED', { evaluationStatus: 'AWAITING_APPROVAL' }),
      ],
    }), TODAY);
    expect(step).toMatchObject({ action: 'APPROVE', assignmentId: 'a-e2' });
  });

  it('offers the publication, then tells the result', () => {
    const graded = [paperOf('e1', 'An', 'GRADED', { verdict: 'PASSED' })];
    expect(nextStepOf(detail({ eligible: [person('e1', 'An', true)], assignments: graded, canPublish: true }), TODAY))
      .toMatchObject({ action: 'PUBLISH', text: 'Đã chấm 1/1. Công bố để nhân viên xem kết quả.' });
    const done = [paperOf('e1', 'An', 'PASSED'), paperOf('e2', 'Bình', 'FAILED'), paperOf('e3', 'Châu', 'EXPIRED')];
    expect(publishTally(done)).toBe('1 đạt · 1 chưa đạt · 1 không nộp');
    const published = detail({ task: { ...detail().task, status: 'PUBLISHED', publishedAt: '2026-12-20T03:00:00Z' }, assignments: done });
    expect(nextStepOf(published, TODAY)).toMatchObject({ tone: 'done', text: 'Đã công bố ngày 20/12/2026: 1 đạt · 1 chưa đạt · 1 không nộp.' });
  });

  it('waits while people are working, and says nothing to someone who only reads', () => {
    const working = detail({ eligible: [person('e1', 'An', true)], assignments: [paperOf('e1', 'An', 'IN_PROGRESS')] });
    expect(nextStepOf(working, TODAY)).toMatchObject({ tone: 'wait', text: '1 người đang làm, hạn nộp 03/01/2027.' });
    expect(nextStepOf({ ...working, canManage: false }, TODAY)).toBeNull();
  });

  it('says why nothing can be handed out after the assign due date', () => {
    expect(nextStepOf(detail(), '2026-12-26')).toMatchObject({ tone: 'wait', text: 'Đã hết hạn giao bài (24/12/2026). Chủ doanh nghiệp dời hạn thì mới giao được.' });
  });
});

describe('MG-15 desk', () => {
  const item = (over: Partial<MyTask['task']>, campaign: Partial<MyTask> = {}): MyTask => ({
    task: { ...detail().task, ...over },
    campaignName: 'Đợt A', campaignStatus: 'OPEN', objective: '',
    startsAt: '2026-12-14T17:00:00Z', assignDueAt: '2026-12-24T16:59:59Z', submitDueAt: '2027-01-03T16:59:59Z', reviewDueAt: '2027-01-10T16:59:59Z',
    ...campaign,
  });

  it('gives one action per task', () => {
    expect(deskActionOf(item({ eligibleCount: 3, assignedCount: 1 }), TODAY)).toBe('ASSIGN');
    expect(deskActionOf(item({ eligibleCount: 3, assignedCount: 1 }), '2026-12-25')).toBe('VIEW');
    expect(deskActionOf(item({ eligibleCount: 2, assignedCount: 2, submittedCount: 1, gradedCount: 0 }), TODAY)).toBe('GRADE');
    expect(deskActionOf(item({ status: 'PUBLISHED', eligibleCount: 2, assignedCount: 2, submittedCount: 2, gradedCount: 2 }), TODAY)).toBe('VIEW');
  });

  it('puts the nearest deadline first and says what waits', () => {
    const later = item({ id: 'b', eligibleCount: 2, assignedCount: 2, submittedCount: 0 }, { campaignName: 'Đợt B', assignDueAt: '2026-12-28T16:59:59Z' });
    const sooner = item({ id: 'a', eligibleCount: 2, assignedCount: 0 });
    const ended = item({ id: 'c', status: 'PUBLISHED' }, { campaignName: 'Đợt C', campaignStatus: 'CLOSED' });
    const tasks = deskTasks([ended, later, sooner], TODAY);
    expect(tasks.map((t) => t.item.task.id)).toEqual(['a', 'b', 'c']);
    expect(deskHeadline(tasks, 2)).toBe('1 nhiệm vụ chờ bạn giao bài, 2 bài chờ bạn chấm.');
    expect(deskHeadline(tasks.slice(1), 0)).toBe('Không có việc gấp. Hạn giao bài gần nhất 28/12/2026.');
  });
});
