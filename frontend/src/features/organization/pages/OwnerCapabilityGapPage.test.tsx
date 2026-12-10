import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { BehaviorOverview, BehaviorReportDetail, BehaviorReportItem } from '@/services/behavior-report.service';
import type { CapabilityProgress, CapabilityProgressEmployeeDomain } from '@/services/intelligence.service';
import type { CourseProgress, CourseProgressCourse } from '@/services/analytics.service';
import { scopeView } from '../lib/capability-progress';
import { OwnerCapabilityGapPage } from './OwnerCapabilityGapPage';

const d = (number: number, required: number, atSurvey: number | null, now: number | null): CapabilityProgressEmployeeDomain =>
  ({ categoryId: `c${number}`, number, name: `Lĩnh vực ${number}`, required, atSurvey, now });

// An: gained 1 in domain 1 (1 → 2 of 3). Bình: gained 1 in domain 2 (1 → 2 of 2), now meets everything. Chi: no survey.
const progress: CapabilityProgress = {
  surveyedAt: '2026-11-18T10:00:00Z', employees: 3, assessed: 2,
  totals: { gapsAtSurvey: 3, gapsNow: 1, peopleBelowAtSurvey: 2, peopleBelowNow: 1, peopleMet: 1 },
  domains: [1, 2, 3].map((n) => ({ categoryId: `c${n}`, number: n, name: `Lĩnh vực ${n}`, required: null, atSurvey: null, now: null, assessed: 0, belowAtSurvey: 0, belowNow: 0 })),
  // grouped by position, whatever the department; Chi holds no position yet
  positions: [
    { positionId: 'acc', name: 'Kế toán viên', employees: 2, assessed: 2, gapsAtSurvey: 3, gapsNow: 1, peopleBelowNow: 1, domains: [] },
    { positionId: null, name: 'Chưa có vị trí', employees: 1, assessed: 0, gapsAtSurvey: 0, gapsNow: 0, peopleBelowNow: 0, domains: [] },
  ],
  people: [
    { employeeId: 'an', name: 'Trần An', departmentName: 'Kế toán', positionName: 'Kế toán viên', departmentId: 'kt', positionId: 'acc', assessed: true,
      gapsAtSurvey: 2, gapsNow: 1, levelsGained: 1, domains: [d(1, 3, 1, 2), d(2, 2, 2, 2), d(3, 1, 1, 1)] },
    { employeeId: 'binh', name: 'Lê Bình', departmentName: 'Kế toán', positionName: 'Kế toán viên', departmentId: 'kt', positionId: 'acc', assessed: true,
      gapsAtSurvey: 1, gapsNow: 0, levelsGained: 1, domains: [d(1, 3, 3, 3), d(2, 2, 1, 2), d(3, 1, 1, 1)] },
    { employeeId: 'chi', name: 'Lê Chi', departmentName: 'Marketing', positionName: null, departmentId: 'mk', positionId: null, assessed: false,
      gapsAtSurvey: 0, gapsNow: 0, levelsGained: 0, domains: [d(1, 2, null, null)] },
  ],
};

const useCapabilityProgress = vi.fn(() => ({ data: progress, isLoading: false, isError: false, refetch: vi.fn() }));
vi.mock('@/hooks/use-skill-gaps', () => ({ useCapabilityProgress: () => useCapabilityProgress() }));

// An passed data Basic and Intermediate and learns Advanced (40%), the course that closes his gap.
const pc = (code: string, domainNumber: number, level: number): CourseProgressCourse => ({
  courseId: `id-${code}`, code, title: code, domainNumber, level, owned: true,
  required: 2, completed: 0, review: 0, learning: 0, notStarted: 0, learningProgress: 0, beyond: 0,
});
const courseProgress: CourseProgress = {
  employees: 3,
  courses: [pc('M1-F', 1, 1), pc('M1-I', 1, 2), pc('M1-A', 1, 3)],
  learners: ['M1-F', 'M1-I', 'M1-A'].map((courseCode, index) => ({
    employeeId: 'an', name: 'Trần An', positionId: 'acc', positionName: 'Kế toán viên', courseCode,
    stage: index < 2 ? 'COMPLETED' as const : 'LEARNING' as const, progressPercent: index < 2 ? 100 : 40, required: true,
    lastActivityAt: new Date().toISOString(),
  })),
};
const useCourseProgress = vi.fn(() => ({ data: courseProgress, isLoading: false, isError: false }));
vi.mock('@/hooks/use-analytics', () => ({ useCourseProgress: () => useCourseProgress() }));

// An passed the Data Intermediate final (domain 1, the level he went up to) with a high-risk exam; Bình's exam was clean.
const exam = (id: string, employeeId: string, employeeName: string, level: 'HIGH' | 'LOW', domainNumber: number, tier: number, decision: 'PASSED' | null): BehaviorReportItem => ({
  reportId: id, sessionId: `s-${id}`, employeeId, employeeName, positionName: 'Kế toán viên', departmentName: 'Kế toán',
  courseId: `c-${id}`, courseCode: `M${domainNumber}-I`, courseTitle: `Khóa ${domainNumber}.${tier}`, domainNumber, domainName: `Lĩnh vực ${domainNumber}`, tier,
  attemptNo: 1, submittedAt: '2026-11-25T09:42:00Z', durationMs: 18 * 60_000, status: 'READY', riskScore: level === 'HIGH' ? 62 : 3,
  riskLevel: level, aiLevel: level, level, summary: null, findingCount: level === 'HIGH' ? 1 : 0, decision,
  findingTitles: level === 'HIGH' ? ['Sao chép đề, rời tab rồi dán bài'] : [],
  marks: level === 'HIGH' ? [{ startMs: 180_000, endMs: 280_000, severity: 'HIGH' }] : [],
});
const behavior: BehaviorOverview = {
  counts: { all: 2, high: 1, medium: 0, low: 1, analyzing: 0, peopleHigh: 1 },
  employees: [
    { employeeId: 'an', level: 'HIGH', high: 1, medium: 0, low: 0, analyzing: 0, reports: [exam('r-an', 'an', 'Trần An', 'HIGH', 1, 2, 'PASSED')] },
    { employeeId: 'binh', level: 'LOW', high: 0, medium: 0, low: 1, analyzing: 0, reports: [exam('r-binh', 'binh', 'Lê Bình', 'LOW', 2, 2, 'PASSED')] },
  ],
};
const anDetail: BehaviorReportDetail = {
  ...behavior.employees[0]!.reports[0]!,
  summary: 'Sao chép đề, rời tab rồi dán 612 ký tự vào bài tự luận.',
  stats: { attemptNo: 1, essayChars: 660, pasteCount: 1, pastedChars: 612, pastedIntoEssayChars: 612, largePasteCount: 1, copyCount: 1,
    awayCount: 1, awayMs: 74_000, idleMs: 0, faceAlertCount: 0, faceAlertMs: 0, sourceLossCount: 0, secondScreen: false, choiceScore: 17, choiceTotal: 20 },
  risk: { score: 62, level: 'HIGH', faceCheck: 'ON', factors: [], moments: [] },
  findings: [{ startMs: 180_000, endMs: 280_000, severity: 'HIGH', title: 'Sao chép đề, rời tab rồi dán bài', explanation: 'Chuỗi sao chép → rời tab → dán.',
    events: [{ kind: 'PASTE', offsetMs: 280_000, durationMs: null, detail: 'ESSAY:612', flagged: true }] }],
  advice: 'Xem đoạn 03:00–04:40.', model: 'gemini-test', analyzedAt: '2026-11-25T09:43:00Z', errorCode: null, eventsTruncated: false,
  essayText: 'Bài làm.', recording: null,
};
const useBehaviorReport = vi.fn((id: string | undefined) => ({ data: id === 'r-an' ? anDetail : undefined, isLoading: false, isError: id !== 'r-an' }));
vi.mock('@/hooks/use-behavior-reports', () => ({
  useBehaviorOverview: () => ({ data: behavior, isLoading: false, isError: false }),
  useBehaviorReport: (id: string | undefined) => useBehaviorReport(id),
  useAnalyzeBehaviorReport: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/use-permission', async (original) => ({
  ...(await original<typeof import('@/hooks/use-permission')>()),
  usePermission: () => ({ can: () => true, is: () => false, user: null }),
}));

const renderPage = () => render(<MemoryRouter><OwnerCapabilityGapPage /></MemoryRouter>);
afterEach(() => { cleanup(); useCapabilityProgress.mockClear(); });

describe('scopeView', () => {
  it('measures the share of the required level met before and after, and splits the people', () => {
    const company = scopeView(progress);
    expect(company).toMatchObject({ employees: 3, assessed: 2, metAtSurvey: 67, metNow: 83, gapsAtSurvey: 3, gapsNow: 1 });
    expect(company.people.atSurvey).toEqual({ met: 0, small: 2, large: 0, none: 1 });
    expect(company.people.now).toEqual({ met: 1, small: 1, large: 0, none: 1 });
    expect(company.domains.map((x) => [x.number, x.atSurvey, x.now, x.required])).toEqual([[1, 2, 2.5, 3], [2, 1.5, 2, 2], [3, 1, 1, 1]]);
    expect(company.needs.map((p) => p.name)).toEqual(['Trần An']);
    expect(scopeView(progress, 'none')).toMatchObject({ employees: 1, assessed: 0, metNow: null });
  });
});

describe('Khoảng trống năng lực', () => {
  it('opens on charts: share met with its rise, the domains to train first and the survey results chart', () => {
    renderPage();
    const met = screen.getByRole('region', { name: 'Mức đạt chuẩn' });
    expect(met).toHaveTextContent('83%');
    expect(met).toHaveTextContent('▲ 16');
    expect(within(met).getByRole('img', { name: 'Đạt chuẩn: lúc khảo sát 67%, đã xác nhận 83%' })).toBeInTheDocument();
    // the same line chart as the survey results: level now against the required level, per domain
    const results = screen.getByRole('region', { name: 'Kết quả theo lĩnh vực' });
    expect(within(results).getByRole('figure', { name: 'Biểu đồ mức đã xác nhận so với mức cần đạt theo lĩnh vực' })).toBeInTheDocument();
    expect(within(results).getByRole('img', { name: /^Lĩnh vực 1 Lĩnh vực 1: đã xác nhận 2,5, cần đạt 3,0/ })).toBeInTheDocument();
    // beside it, where training pays first: An is below in data (1 of the 2 people compared)
    const priority = screen.getByRole('region', { name: 'Lĩnh vực cần ưu tiên' });
    expect(within(priority).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1Dữ liệu1/2 người chưa đạt']);
    expect(within(priority).getByRole('link', { name: /Xem khóa học/ })).toHaveAttribute('href', '/enterprise/courses');
    // which ring is which level, outside the plot
    expect(screen.getByRole('list', { name: 'Các vòng của biểu đồ' })).toHaveTextContent('Vòng ngoài: Nâng cao');
  });

  it('the radar names every domain; pointing at one shows before, now and required', () => {
    renderPage();
    const radar = screen.getByRole('region', { name: 'Năng lực theo lĩnh vực' });
    const label = within(radar).getByRole('button', { name: /^Lĩnh vực 1: lúc khảo sát 2, đã xác nhận 2,5, cần đạt 3/ });
    fireEvent.mouseEnter(label);
    expect(within(radar).getByRole('status')).toHaveTextContent('Đã xác nhận: Nâng cao (2,5)');
  });

  it('a position scopes every chart to it; again on it goes back to the company', () => {
    renderPage();
    const kt = screen.getByRole('button', { name: 'Kế toán viên: đạt chuẩn 67% lúc khảo sát, 83% đã xác nhận' });
    expect(screen.getByRole('button', { name: 'Chưa có vị trí: chưa có kết quả' })).toBeInTheDocument();
    fireEvent.click(kt);
    expect(kt).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Bỏ lọc Kế toán viên' })).toBeInTheDocument();
    expect(screen.getByText('2/2 có kết quả')).toBeInTheDocument();
    fireEvent.click(kt);
    expect(screen.getByText('2/3 có kết quả')).toBeInTheDocument();
  });

  it('says how much of the gaps is being learned, and who learns what', () => {
    renderPage();
    const card = screen.getByRole('region', { name: 'Tiến độ học để đạt chuẩn' });
    // An is the only one below the required level (data); the one course he has left (Advanced) is being learned
    expect(card).toHaveTextContent('1 người chưa đạt chuẩn');
    expect(card).toHaveTextContent('1 người đang học');
    // the big stage bar is gone: the board and the tabs say it
    expect(within(card).queryByText(/Họ còn tổng cộng/)).toBeNull();
    expect(within(card).queryByText(/bỏ dở/)).toBeNull();
    // one position only: nothing to pick
    expect(within(card).queryByRole('combobox', { name: 'Vị trí' })).toBeNull();
    // on the road of data courses, An stands on Advanced at the share he passed; Basic and Intermediate are behind him
    const road = within(card).getByRole('group', { name: 'Dữ liệu' });
    expect(within(road).getByRole('button', { name: 'Trần An · Dữ liệu Nâng cao: đã học 40%' })).toHaveStyle({ left: '40%' });
    expect(within(road).getByTitle('1/2 người đã đạt mức cần đạt')).toHaveTextContent('1');
    // a course of the board says how many still have to finish it; Basic and Intermediate are done: nobody needs them
    expect(within(road).getAllByText('Không ai cần')).toHaveLength(2);
    const course = within(road).getByRole('button', { name: 'Dữ liệu · Nâng cao: 1 người cần học (1 đang học)' });
    // the tabs of the list count by stage; only the stages someone is at
    const tabs = within(card).getByRole('group', { name: 'Xem theo tiến độ' });
    expect(within(tabs).getAllByRole('button').map((tab) => tab.textContent)).toEqual(['Đang học1']);
    expect(within(tabs).getByRole('button', { name: /^Đang học/ })).toHaveAttribute('aria-pressed', 'true');
    // a course narrows the list to it; people are then told apart by position
    fireEvent.click(course);
    expect(course).toHaveAttribute('aria-pressed', 'true');
    expect(within(within(card).getByRole('list', { name: 'Đang học' })).getByRole('button', { name: /Trần An/ })).toHaveTextContent('Trần AnKế toán viên40%');
    fireEvent.click(within(card).getByRole('button', { name: 'Bỏ lọc Dữ liệu · Nâng cao' }));
    expect(course).toHaveAttribute('aria-pressed', 'false');
    const list = within(card).getByRole('list', { name: 'Đang học' });
    expect(within(list).getByRole('button', { name: /Trần An/ })).toHaveTextContent('Trần AnDữ liệu · Nâng cao40%');
    expect(within(list).getByRole('img', { name: 'Đã qua 40% mô-đun' })).toBeInTheDocument();
  });

  describe('with a second position learning', () => {
    // Dũng sells: below in data (Intermediate, needs Advanced), passed Basic and Intermediate, learns Advanced but has
    // not opened it for 20 days.
    const dung = { employeeId: 'dung', name: 'Phạm Dũng', departmentName: 'Kinh doanh', positionName: 'Nhân viên kinh doanh', departmentId: 'kd',
      positionId: 'sales', assessed: true, gapsAtSurvey: 1, gapsNow: 1, levelsGained: 0, domains: [d(1, 3, 2, 2)] };
    const withDung: CapabilityProgress = {
      ...progress, employees: 4, assessed: 3, people: [...progress.people, dung],
      positions: [...progress.positions, { positionId: 'sales', name: 'Nhân viên kinh doanh', employees: 1, assessed: 1, gapsAtSurvey: 1, gapsNow: 1, peopleBelowNow: 1, domains: [] }],
    };
    const dungRow = (courseCode: string, stage: 'COMPLETED' | 'LEARNING', progressPercent: number, daysAgo: number) => ({
      employeeId: 'dung', name: 'Phạm Dũng', positionId: 'sales', positionName: 'Nhân viên kinh doanh', courseCode, stage, progressPercent,
      required: true, lastActivityAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
    });
    const dungLearning: CourseProgress = {
      ...courseProgress,
      learners: [...courseProgress.learners, dungRow('M1-F', 'COMPLETED', 100, 60), dungRow('M1-I', 'COMPLETED', 100, 40), dungRow('M1-A', 'LEARNING', 10, 20)],
    };
    afterEach(() => {
      useCapabilityProgress.mockImplementation(() => ({ data: progress, isLoading: false, isError: false, refetch: vi.fn() }));
      useCourseProgress.mockImplementation(() => ({ data: courseProgress, isLoading: false, isError: false }));
    });

    it('counts the people who stopped and lets the owner pick a position', () => {
      useCapabilityProgress.mockImplementation(() => ({ data: withDung, isLoading: false, isError: false, refetch: vi.fn() }));
      useCourseProgress.mockImplementation(() => ({ data: dungLearning, isLoading: false, isError: false }));
      renderPage();
      const card = screen.getByRole('region', { name: 'Tiến độ học để đạt chuẩn' });
      expect(card).toHaveTextContent('2 người chưa đạt chuẩn');
      expect(card).toHaveTextContent('2 người đang học');
      expect(within(card).getByText('1 người bỏ dở, hơn 14 ngày chưa vào học')).toBeInTheDocument();
      // Dũng's face on the road is hollow: he stopped
      const face = within(within(card).getByRole('group', { name: 'Dữ liệu' })).getByRole('button', { name: 'Phạm Dũng · Dữ liệu Nâng cao: đã học 10%, 20 ngày chưa vào' });
      expect(face).toHaveAttribute('data-idle');
      // longest idle first
      const rows = () => within(within(card).getByRole('list', { name: 'Đang học' })).getAllByRole('button').map((button) => button.textContent);
      expect(rows()[0]).toContain('Phạm Dũng');
      // picking a position narrows the whole card to it
      fireEvent.click(within(card).getByRole('combobox', { name: 'Vị trí' }));
      fireEvent.click(screen.getByRole('option', { name: 'Kế toán viên · 1 người' }));
      expect(card).toHaveTextContent('1 người chưa đạt chuẩn');
      expect(within(card).queryByText(/bỏ dở/)).toBeNull();
      expect(rows()).toHaveLength(1);
      expect(rows()[0]).toContain('Trần An');
    });

    it('folds a long list back', () => {
      // ten people of the same position learning Advanced
      const many = Array.from({ length: 10 }, (_, i) => ({ ...dung, employeeId: `p${i}`, name: `Người ${i}` }));
      useCapabilityProgress.mockImplementation(() => ({ data: { ...progress, people: many }, isLoading: false, isError: false, refetch: vi.fn() }));
      useCourseProgress.mockImplementation(() => ({
        data: { ...courseProgress, learners: many.flatMap((p) => [dungRow('M1-F', 'COMPLETED', 100, 9), dungRow('M1-I', 'COMPLETED', 100, 5), dungRow('M1-A', 'LEARNING', 30, 1)]
          .map((row) => ({ ...row, employeeId: p.employeeId, name: p.name }))) },
        isLoading: false, isError: false,
      }));
      renderPage();
      const card = screen.getByRole('region', { name: 'Tiến độ học để đạt chuẩn' });
      const list = () => within(card).getByRole('list', { name: 'Đang học' });
      expect(within(list()).getAllByRole('button')).toHaveLength(8);
      expect(within(card).queryByRole('button', { name: 'Thu gọn' })).toBeNull();
      fireEvent.click(within(card).getByRole('button', { name: 'Xem thêm · còn 2' }));
      expect(within(list()).getAllByRole('button')).toHaveLength(10);
      fireEvent.click(within(card).getByRole('button', { name: 'Thu gọn' }));
      expect(within(list()).getAllByRole('button')).toHaveLength(8);
      expect(within(card).queryByRole('button', { name: 'Thu gọn' })).toBeNull();
    });
  });

  it('highlights who needs help; everyone stays behind one button', () => {
    renderPage();
    // no "who moved most" strip: the radar and the people list already show who went up
    expect(screen.queryByRole('region', { name: 'Tiến bộ nhiều nhất' })).toBeNull();
    // in plain words: the most urgent domain, how many domains are still below
    const need = screen.getByRole('region', { name: 'Cần hỗ trợ' });
    // ... and where the learning of that domain stands
    expect(within(need).getByRole('button', { name: /Trần An/ })).toHaveTextContent('Dữ liệu: Trung cấp → cần Nâng caoĐang học Nâng cao · 40%Chưa đạt 1/3 lĩnh vựcThi: rủi ro cao');
    expect(screen.queryByRole('button', { name: /^LC Lê Chi/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tất cả nhân viên \(3\)/ }));
    const people = screen.getByRole('region', { name: 'Tất cả nhân viên' });
    expect(within(people).getByRole('button', { name: /Lê Chi/ })).toHaveTextContent('Chưa có kết quả khảo sát');
    expect(within(people).getByRole('button', { name: /Trần An/ })).toHaveTextContent('Dữ liệu: Trung cấp → cần Nâng caoĐang học Nâng cao · 40%');
    expect(within(people).getByRole('button', { name: /Lê Bình/ })).not.toHaveTextContent('Thi:');
  });

  it('puts exam behavior beside the levels: the strip, then one person with levels, finals and the replay', () => {
    renderPage();
    const strip = screen.getByRole('region', { name: 'Hành vi khi thi' });
    const levels = within(strip).getByRole('group', { name: 'Xem người theo mức' });
    // the three levels always show, a level without exams stays visible but cannot open an empty list
    expect(within(levels).getByRole('button', { name: '0 bài cần xem lại' })).toBeDisabled();
    // one level → the people with a final at that level: their level now and where it looks suspicious
    fireEvent.click(within(levels).getByRole('button', { name: '1 bài rủi ro cao' }));
    const high = within(strip).getByRole('list', { name: 'Người có bài rủi ro cao' });
    const row = within(high).getByRole('button', { name: /Trần An/ });
    expect(within(row).getByRole('img', {
      name: 'Mức đã xác nhận: Dữ liệu Trung cấp, cần Nâng cao, có bài thi đáng ngờ; Giao tiếp Trung cấp, đã đạt mức cần; Sáng tạo Cơ bản, đã đạt mức cần',
    })).toBeInTheDocument();
    expect(row).toHaveTextContent('Đạt 2/3 lĩnh vực');
    // the flagged final names its domain, the level reached there and why it looks suspicious
    expect(row).toHaveTextContent('Dữ liệu · bài Trung cấpđã xác nhận Trung cấp, cần Nâng caoSao chép đề, rời tab rồi dán bài');
    // the tiles explain themselves once, above the list
    expect(strip).toHaveTextContent('Mức đã xác nhận 6 lĩnh vực:đạt mức cầnchưa đạtchưa có kết quảcó bài thi đáng ngờ');
    expect(within(high).queryByRole('button', { name: /Lê Bình/ })).toBeNull();
    fireEvent.click(within(levels).getByRole('button', { name: '1 bài bình thường' }));
    expect(within(strip).getByRole('list', { name: 'Người có bài bình thường' })).toHaveTextContent('Lê Bình');
    fireEvent.click(within(levels).getByRole('button', { name: '1 bài rủi ro cao' }));
    fireEvent.click(within(within(strip).getByRole('list', { name: 'Người có bài rủi ro cao' })).getByRole('button', { name: /Trần An/ }));

    const panel = screen.getByRole('dialog', { name: 'Trần An' });
    expect(within(panel).getByRole('link', { name: /Chi tiết khoảng trống/ })).toHaveAttribute('href', '/enterprise/skill-gap/an');
    expect(within(panel).getByRole('group', { name: 'Đáng ngờ ở' })).toHaveTextContent('Dữ liệu · Trung cấpSao chép đề, rời tab rồi dán bài');
    // the Data level he reached came through the flagged exam
    const data = within(panel).getByRole('img', { name: 'Dữ liệu: lúc khảo sát Cơ bản, đã xác nhận Trung cấp, cần Nâng cao' }).closest('li')!;
    expect(within(data).getByRole('button', { name: 'Thi: rủi ro cao' })).toHaveAttribute('title', 'Mức đã xác nhận qua bài thi rủi ro cao');
    expect(within(panel).getByRole('button', { name: /Khóa 1\.2/ })).toHaveAttribute('aria-pressed', 'true');
    // an exam row says why in words (the AI's main finding) instead of a strip of marks
    expect(within(panel).getByRole('button', { name: /Khóa 1\.2/ })).toHaveTextContent('Sao chép đề, rời tab rồi dán bài · 18 phút 0 giây làm bài');
    expect(useBehaviorReport).toHaveBeenLastCalledWith('r-an');
    expect(within(panel).getByText('Sao chép đề, rời tab rồi dán 612 ký tự vào bài tự luận.')).toBeInTheDocument();
    expect(within(panel).getByText('Dán 612 ký tự · 93% bài tự luận')).toBeInTheDocument();

    const finding = within(panel).getByRole('button', { name: /^1\. Sao chép đề/ });
    fireEvent.click(within(panel).getByRole('button', { name: /Xem đoạn 03:00–04:40/ }));
    expect(finding).toHaveAttribute('aria-current', 'true');

    fireEvent.click(within(panel).getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('without any survey result it says so instead of empty charts', () => {
    useCapabilityProgress.mockReturnValueOnce({ data: { ...progress, people: progress.people.map((p) => ({ ...p, assessed: false })) }, isLoading: false, isError: false, refetch: vi.fn() });
    renderPage();
    expect(screen.getByText('Chưa có kết quả khảo sát để so sánh')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Mức đạt chuẩn' })).toBeNull();
  });
});
