import { describe, expect, it } from 'vitest';
import type { PostAssessmentReport, ReportPerson, ReportProgressRow } from '@/services/assessment-grading.service';
import {
  drillPeople,
  drillTitle,
  filterSummary,
  formatStamp,
  mergeOptions,
  needsHelpPeople,
  passShare,
  progressBars,
} from '../lib/report';

// Spec §22 (v3.20): a result is Đạt / Chưa đạt with a comment; the report keeps progress, figures and who needs help.
function person(overrides: Partial<ReportPerson> & Pick<ReportPerson, 'assignmentId' | 'fullName'>): ReportPerson {
  return {
    employeeId: `e-${overrides.assignmentId}`,
    employeeCode: 'EMP-01',
    departmentId: 'd-sale',
    departmentName: 'Sale',
    positionId: 'p-sales',
    positionName: 'Kinh doanh',
    taskId: 't-sale',
    taskTitle: 'Sale',
    stage: 'ASSIGNED',
    overdue: false,
    dueAt: '2026-12-20T16:59:59Z',
    hasResult: false,
    published: false,
    paperTitle: 'Bài đánh giá',
    needsHelp: [],
    ...overrides,
  };
}

function row(overrides: Partial<ReportProgressRow> & Pick<ReportProgressRow, 'taskId' | 'title'>): ReportProgressRow {
  return {
    kind: 'DEPARTMENT', status: 'ASSIGNED', eligible: 0, assigned: 0, submitted: 0, graded: 0, passed: 0, failed: 0, notSubmitted: 0, overdue: 0,
    ...overrides,
  };
}

const people: ReportPerson[] = [
  person({ assignmentId: 'a1', fullName: 'An', stage: 'PASSED', hasResult: true, published: true, verdict: 'PASSED', feedback: 'Báo giá rõ, đúng hạn.' }),
  person({ assignmentId: 'a2', fullName: 'Bình', stage: 'FAILED', hasResult: true, published: true, verdict: 'FAILED',
    feedback: 'Chưa dùng được bảng số liệu.', needsHelp: ['FAILED'] }),
  person({ assignmentId: 'a3', fullName: 'Chi', stage: 'GRADED', hasResult: false }),
  person({ assignmentId: 'a4', fullName: 'Dũng', stage: 'SUBMITTED' }),
  person({ assignmentId: 'a5', fullName: 'Hà', stage: 'ASSIGNED', overdue: true, needsHelp: ['OVERDUE'], taskId: 't-mgr', taskTitle: 'Các trưởng phòng' }),
  person({ assignmentId: 'a6', fullName: 'Khoa', stage: 'NOT_SUBMITTED', needsHelp: ['NOT_SUBMITTED'] }),
];

const report: PostAssessmentReport = {
  campaignId: 'camp', campaignName: 'Đánh giá quý 4', campaignStatus: 'OPEN', objective: 'Xem nhân viên có làm tốt hơn sau khóa học.',
  scope: 'Toàn công ty', includeUnpublished: false, departmentId: 'd-sale', positionId: null,
  departments: [{ id: 'd-sale', name: 'Sale' }, { id: 'd-mkt', name: 'Marketing' }],
  positions: [{ id: 'p-sales', name: 'Kinh doanh' }],
  eligible: 8, assigned: 6, submitted: 4, withResult: 2, passed: 1, failed: 1, notSubmitted: 1, overdue: 1,
  progress: [
    row({ taskId: 't-sale', title: 'Sale', eligible: 6, assigned: 5, submitted: 4, graded: 3, passed: 1, failed: 1, notSubmitted: 1 }),
    row({ taskId: 't-mgr', title: 'Các trưởng phòng', kind: 'MANAGERS', eligible: 2, assigned: 1, overdue: 1 }),
    row({ taskId: 't-mkt', title: 'Marketing', eligible: 0 }),
  ],
  needsHelp: ['a2', 'a6', 'a5'],
  people,
  generatedAt: '2026-12-19T03:32:00Z',
};

describe('C1 progress per task', () => {
  it('puts "Các trưởng phòng" first and measures every step on the papers handed out', () => {
    const bars = progressBars(report);
    expect(bars.map((b) => b.row.title)).toEqual(['Các trưởng phòng', 'Sale', 'Marketing']);
    const sale = bars[1];
    expect(sale.steps.map((s) => [s.key, s.count, s.share])).toEqual([
      ['ASSIGNED', 5, 100], ['SUBMITTED', 4, 80], ['GRADED', 3, 60], ['PASSED', 1, 20],
    ]);
    // Nothing handed out yet: every share is 0, never a division by zero.
    expect(bars[2].steps.every((s) => s.share === 0)).toBe(true);
  });

  it('opens the people at a step or beyond it, and the late ones', () => {
    const names = (drill: Parameters<typeof drillPeople>[1]) => drillPeople(report, drill).map((p) => p.fullName);
    expect(names({ kind: 'step', taskId: 't-sale', step: 'ASSIGNED' })).toEqual(['An', 'Bình', 'Chi', 'Dũng', 'Khoa']);
    expect(names({ kind: 'step', taskId: 't-sale', step: 'SUBMITTED' })).toEqual(['An', 'Bình', 'Chi', 'Dũng']);
    expect(names({ kind: 'step', taskId: 't-sale', step: 'GRADED' })).toEqual(['An', 'Bình', 'Chi']);
    expect(names({ kind: 'step', taskId: 't-sale', step: 'PASSED' })).toEqual(['An']);
    expect(names({ kind: 'overdue' })).toEqual(['Hà']);
    expect(drillTitle(report, { kind: 'step', taskId: 't-sale', step: 'GRADED' })).toBe('Sale · Đã chấm');
  });
});

describe('people who need help', () => {
  it('follows the server order and opens one person', () => {
    expect(needsHelpPeople(report).map((p) => p.fullName)).toEqual(['Bình', 'Khoa', 'Hà']);
    expect(drillPeople(report, { kind: 'person', assignmentId: 'a2' }).map((p) => p.feedback)).toEqual(['Chưa dùng được bảng số liệu.']);
    expect(drillTitle(report, { kind: 'person', assignmentId: 'a2' })).toBe('Bình');
  });
});

describe('filters and figures', () => {
  it('keeps the options seen before, sorted by name', () => {
    const merged = mergeOptions([{ id: 'b', name: 'Bán hàng' }], [{ id: 'a', name: 'An toàn' }, { id: 'b', name: 'Bán hàng' }]);
    expect(merged.map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('names the filters in use, or none', () => {
    expect(filterSummary(report)).toBe('Bộ phận Sale');
    expect(filterSummary({ ...report, departmentId: null, includeUnpublished: true })).toBe('Gồm kết quả chưa công bố');
    expect(filterSummary({ ...report, departmentId: null })).toBe('Không lọc');
  });

  it('gives the pass share only once someone has a result, and the time in Vietnam', () => {
    expect(passShare(report)).toBe(50);
    expect(passShare({ ...report, withResult: 0, passed: 0 })).toBeNull();
    expect(formatStamp('2026-12-19T03:32:00Z')).toBe('19/12/2026 10:32');
  });
});
