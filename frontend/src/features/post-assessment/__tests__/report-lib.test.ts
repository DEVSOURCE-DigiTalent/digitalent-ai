import { describe, expect, it } from 'vitest';
import type { PostAssessmentReport, ReportDomain, ReportPerson, ReportProgressRow } from '@/services/assessment-grading.service';
import {
  bucketOf,
  changeSegments,
  countTicks,
  criteriaRows,
  drillPeople,
  drillTitle,
  filterSummary,
  formatAverage,
  formatChange,
  formatStamp,
  levelPosition,
  mergeOptions,
  missingLines,
  needsHelpPeople,
  passShare,
  progressBars,
  shortCode,
} from '../lib/report';

const DATA = 'cat-data';
const COMM = 'cat-comm';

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
    countsAsEvidence: false,
    paperTitle: 'Bài đánh giá',
    criteria: [],
    domains: [],
    needsHelp: [],
    missingCriteria: 0,
    ...overrides,
  };
}

function domain(overrides: Partial<ReportDomain> & Pick<ReportDomain, 'categoryId' | 'number' | 'name'>): ReportDomain {
  return {
    people: 0, surveyed: 0, withRequired: 0, metAtSurvey: 0, metAfterCourse: 0, metAfterAssessment: 0, higher: 0, same: 0, lower: 0,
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
  person({ assignmentId: 'a1', fullName: 'An', stage: 'PASSED', hasResult: true, published: true, score: 92,
    criteria: [{ competencyId: 'c-1.2', targetLevel: 2, score: 90, achievedLevel: 3 }],
    domains: [{ categoryId: DATA, survey: 1, afterCourse: 2, afterAssessment: 3, required: 2 }] }),
  person({ assignmentId: 'a2', fullName: 'Bình', stage: 'FAILED', hasResult: true, published: true, score: 41, missingCriteria: 1,
    needsHelp: ['FAILED', 'BELOW_LEVEL'],
    criteria: [{ competencyId: 'c-1.2', targetLevel: 2, score: 40, achievedLevel: 1 }],
    domains: [{ categoryId: DATA, survey: null, afterCourse: 2, afterAssessment: 1, required: 2 }] }),
  person({ assignmentId: 'a3', fullName: 'Chi', stage: 'GRADED', hasResult: false }),
  person({ assignmentId: 'a4', fullName: 'Dũng', stage: 'SUBMITTED' }),
  person({ assignmentId: 'a5', fullName: 'Hà', stage: 'ASSIGNED', overdue: true, needsHelp: ['OVERDUE'], taskId: 't-mgr', taskTitle: 'Các trưởng phòng' }),
  person({ assignmentId: 'a6', fullName: 'Khoa', stage: 'NOT_SUBMITTED', needsHelp: ['NOT_SUBMITTED'] }),
];

const report: PostAssessmentReport = {
  campaignId: 'camp', campaignName: 'Đánh giá quý 4', campaignStatus: 'OPEN', passPercent: 70, scope: 'Toàn công ty',
  includeUnpublished: false, departmentId: 'd-sale', positionId: null, categoryId: null,
  departments: [{ id: 'd-sale', name: 'Sale' }, { id: 'd-mkt', name: 'Marketing' }],
  positions: [{ id: 'p-sales', name: 'Kinh doanh' }],
  domains: [{ id: DATA, name: 'Khai thác dữ liệu', number: 1 }, { id: COMM, name: 'Giao tiếp', number: 2 }],
  eligible: 8, assigned: 6, submitted: 4, withResult: 2, passed: 1, failed: 1, notSubmitted: 1, overdue: 1, averageScore: 66.5,
  progress: [
    row({ taskId: 't-sale', title: 'Sale', eligible: 6, assigned: 5, submitted: 4, graded: 3, passed: 1, failed: 1, notSubmitted: 1 }),
    row({ taskId: 't-mgr', title: 'Các trưởng phòng', kind: 'MANAGERS', eligible: 2, assigned: 1, overdue: 1 }),
    row({ taskId: 't-mkt', title: 'Marketing', eligible: 0 }),
  ],
  domainLevels: [
    domain({ categoryId: DATA, number: 1, name: 'Khai thác dữ liệu', people: 2, surveyed: 1, withRequired: 2, surveyAverage: 1,
      afterCourseAverage: 2, afterAssessmentAverage: 2, requiredAverage: 2, metAfterCourse: 2, metAfterAssessment: 1, higher: 1, lower: 1,
      averageChange: 0 }),
    domain({ categoryId: COMM, number: 2, name: 'Giao tiếp' }),
  ],
  scores: Array.from({ length: 10 }, (_, i) => ({ from: i * 10, to: i === 9 ? 100 : i * 10 + 9, passed: i === 9 ? 1 : 0, failed: i === 4 ? 1 : 0 })),
  criteria: [
    { competencyId: 'c-2.1', code: 'TT02-2.1', name: 'Tương tác', categoryId: COMM, domainNumber: 2, domainName: 'Giao tiếp', targetLevel: 1, graded: 0, met: 0 },
    { competencyId: 'c-1.2', code: 'TT02-1.2', name: 'Đánh giá dữ liệu', categoryId: DATA, domainNumber: 1, domainName: 'Khai thác dữ liệu', targetLevel: 2, graded: 2, averageScore: 65, met: 1 },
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

describe('C2 / C6 levels per domain', () => {
  it('places a level on the 0–3 axis and formats averages and changes', () => {
    expect([0, 1.5, 3, 4, -1].map(levelPosition)).toEqual([0, 50, 100, 100, 0]);
    expect(formatAverage(1.75)).toBe('1,8');
    expect(formatAverage(null)).toBe('—');
    expect([0.42, -0.3, 0.04, null].map(formatChange)).toEqual(['+0,4', '−0,3', '0', '—']);
  });

  it('opens only the people with a result in the domain, and those the assessment put lower', () => {
    expect(drillPeople(report, { kind: 'domain', categoryId: DATA }).map((p) => p.fullName)).toEqual(['An', 'Bình']);
    expect(drillPeople(report, { kind: 'change', categoryId: DATA, change: 'LOWER' }).map((p) => p.fullName)).toEqual(['Bình']);
    expect(drillPeople(report, { kind: 'change', categoryId: DATA, change: 'HIGHER' }).map((p) => p.fullName)).toEqual(['An']);
    expect(drillPeople(report, { kind: 'change', categoryId: DATA, change: 'SAME' })).toEqual([]);
    expect(drillTitle(report, { kind: 'change', categoryId: DATA, change: 'LOWER' })).toBe('Dữ liệu · Sau đánh giá thấp hơn sau khóa');
  });

  it('splits a domain into higher / same / lower shares of the people compared', () => {
    expect(changeSegments(report.domainLevels[0]).map((s) => [s.key, s.count, s.share])).toEqual([
      ['HIGHER', 1, 50], ['SAME', 0, 0], ['LOWER', 1, 50],
    ]);
    expect(changeSegments(report.domainLevels[1]).every((s) => s.share === 0)).toBe(true);
  });
});

describe('C3 scores', () => {
  it('bands a score like the server and keeps a round count axis', () => {
    expect([0, 9.9, 10, 69.5, 90, 100, 105].map(bucketOf)).toEqual([0, 0, 1, 6, 9, 9, 9]);
    expect(countTicks(0)).toEqual([0, 1]);
    expect(countTicks(3)).toEqual([0, 1, 2, 3]);
    expect(countTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(countTicks(23)).toEqual([0, 10, 20, 30]);
  });

  it('opens the papers of a band', () => {
    expect(drillPeople(report, { kind: 'bucket', index: 9 }).map((p) => p.fullName)).toEqual(['An']);
    expect(drillPeople(report, { kind: 'bucket', index: 4 }).map((p) => p.fullName)).toEqual(['Bình']);
    expect(drillTitle(report, { kind: 'bucket', index: 9 })).toBe('Điểm 90–100%');
  });
});

describe('C4 criteria', () => {
  it('keeps the server order but sends criteria nobody was graded on to the end', () => {
    expect(criteriaRows(report).map((c) => c.code)).toEqual(['TT02-1.2', 'TT02-2.1']);
    expect(shortCode('TT02-1.2')).toBe('1.2');
  });

  it('opens the people below the criterion level', () => {
    expect(drillPeople(report, { kind: 'criterion', competencyId: 'c-1.2' }).map((p) => p.fullName)).toEqual(['Bình']);
  });
});

describe('C5 people who need help', () => {
  it('follows the server order and says which criteria are short', () => {
    expect(needsHelpPeople(report).map((p) => p.fullName)).toEqual(['Bình', 'Khoa', 'Hà']);
    expect(missingLines(people[1], report.criteria)).toEqual([
      { text: 'Dữ liệu 1.2: Cơ bản → cần Trung cấp', title: 'TT02-1.2 Đánh giá dữ liệu' },
    ]);
    expect(missingLines(people[0], report.criteria)).toEqual([]);
  });
});

describe('filters and figures', () => {
  it('keeps the options seen before, sorted by domain number then name', () => {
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
