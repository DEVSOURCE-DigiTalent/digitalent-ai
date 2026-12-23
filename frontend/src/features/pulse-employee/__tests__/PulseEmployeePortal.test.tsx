import { isRefreshBlocked } from '@/lib/realtime/blockers';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useCurrentUser } from '@/hooks/use-current-user';
import { ROLES } from '@/lib/roles';
import { MANAGER_SIDEBAR, sidebarFor } from '@/lib/sidebars';
import { EMPLOYEE_SCREENS } from '@/lib/screens/enterprise/employee';
import { PulseTodayPage } from '../pages/PulseTodayPage';
import { PulsePathPage } from '../pages/PulsePathPage';
import { PulseOutcomeDetailPage, PulseOutcomesPage } from '../pages/PulseOutcomesPage';
import {
  pulseService,
  type PulseCourseSummary,
  type PulseDomain,
  type PulseFinal,
  type PulseOutcome,
  type PulseOverview,
  type PulsePreAssessment,
} from '@/services/pulse.service';
import { PulseFinalPage } from '../pages/PulseFinalPage';
import { PulsePreAssessmentPage } from '../pages/PulsePreAssessmentPage';
import { PulseHeader } from '../components/PulseHeader';
import { PulseSidebar } from '../components/PulseSidebar';
import { trialProgramService } from '@/services/trial-program.service';
import { PULSE_PATHS } from '../lib/paths';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/use-platform', () => ({ useNotifications: () => ({ data: [] }) }));

const ok = <T,>(data: T) => ({ data: { success: true, message: 'Success', data } }) as never;

const person = {
  employeeId: 'emp-1',
  fullName: 'Nguyễn An',
  departmentName: 'Operations',
  positionName: 'Kế toán',
  organizationName: 'DigiTalent Demo',
};

const reviewer = { name: 'Trần Quản Lý', role: 'Quản lý phòng Operations' };

const domain = (overrides: Partial<PulseDomain> = {}): PulseDomain => ({
  categoryId: 'cat-1',
  number: 1,
  code: 'TT02_D1',
  name: 'Khai thác dữ liệu và thông tin',
  target: 3,
  ceiling: 3,
  pathTop: 3,
  requiredByPosition: false,
  verified: 0,
  source: 'NONE',
  status: 'GAP',
  gap: 3,
  competencies: [{ code: '1.1', name: 'Tìm kiếm dữ liệu', requiredLevel: 3, core: false }],
  ...overrides,
});

const course = (overrides: Partial<PulseCourseSummary> = {}): PulseCourseSummary => ({
  courseId: 'course-1',
  code: 'A1-F',
  title: 'Tìm kiếm và lưu trữ thông tin cơ bản',
  categoryId: 'cat-1',
  domainNumber: 1,
  domainName: 'Khai thác dữ liệu và thông tin',
  tier: 1,
  zone: 'PATH',
  inPath: true,
  access: 'FREE_FULL',
  canWork: true,
  slotStatus: 'IN_PROGRESS',
  finalStatus: 'LEARNING',
  preStatus: 'NOT_YET',
  preAssessment: null,
  canStartPreAssessment: false,
  canStartFinal: false,
  approved: false,
  approvedVia: null,
  approvedAt: null,
  enrollmentId: 'enr-1',
  enrollmentStatus: 'IN_PROGRESS',
  moduleCount: 3,
  modulesPassed: 1,
  progressPercent: 40,
  finalAttempts: 0,
  modules: [],
  ...overrides,
});

const stats: PulseOverview['stats'] = {
  gapCount: 1,
  pendingCount: 0,
  targetDomainCount: 1,
  metCount: 0,
  requiredCompetencies: 1,
  pathCourses: 3,
  approvedPathCourses: 0,
  optionalCourses: 0,
  aboveCeilingCourses: 0,
  learningCourses: 1,
  preAssessmentsOpen: 0,
  assignedCourses: 1,
  approvedCourses: 0,
  inReview: 0,
};

const overview = (overrides: Partial<PulseOverview> = {}): PulseOverview => ({
  person,
  reviewer,
  hasPosition: true,
  hasTargets: true,
  domains: [domain()],
  courses: [course()],
  nextCourse: course(),
  nextSteps: [course()],
  latestOutcome: null,
  stats,
  ...overrides,
});

const criteria = [
  { number: '01', title: 'Nguồn có thể truy vết', description: 'Nêu nguồn dữ liệu.' },
  { number: '02', title: 'Hành động có thể kiểm tra', description: 'Trình bày cách làm.' },
  { number: '03', title: 'Kết luận có căn cứ', description: 'Kết luận và bước tiếp theo.' },
];

const final = (overrides: Partial<PulseFinal> = {}): PulseFinal => ({
  course: course({ finalStatus: 'READY', slotStatus: 'FINAL_READY', modulesPassed: 3, progressPercent: 100, canStartFinal: true }),
  domain: domain(),
  positionName: 'Kế toán',
  reviewer,
  criteria,
  choiceCount: 10,
  choicePassMark: 7,
  status: 'READY',
  canSubmit: true,
  closedMessage: null,
  blockReason: null,
  modulesPassed: 3,
  moduleCount: 3,
  firstOpenModuleId: null,
  maxAttempts: 2,
  attempts: [],
  cooldownHours: 24,
  deadlineDays: 7,
  ...overrides,
});

const preAssessment = (overrides: Partial<PulsePreAssessment> = {}): PulsePreAssessment => ({
  course: course({ slotStatus: 'PRE_ASSESSMENT', preStatus: 'REQUIRED', canStartPreAssessment: true, enrollmentId: null, progressPercent: 0 }),
  domain: domain(),
  positionName: 'Kế toán',
  reviewer,
  criteria,
  choiceCount: 10,
  choicePassMark: 7,
  status: 'REQUIRED',
  canStart: true,
  closedMessage: null,
  submission: null,
  ...overrides,
});

function renderAt(path: string, element: ReactNode, extraRoutes: ReactNode = null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/enterprise/me" element={element} />
          <Route path="/enterprise/me/courses/:courseId" element={element} />
          <Route path="/enterprise/me/courses/:courseId/pre-assessment" element={element} />
          <Route path="/enterprise/me/courses/:courseId/final" element={element} />
          {extraRoutes}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function signIn(overrides: Record<string, unknown> = {}) {
  useCurrentUser.setState({
    user: { id: 'user-1', email: 'employee@digitalent.ai', fullName: 'Nguyễn An', roles: [ROLES.EMPLOYEE], permissions: [], workspace: 'enterprise', ...overrides },
    isAuthenticated: true,
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubGlobal('IntersectionObserver', class {
    observe = vi.fn();
    disconnect = vi.fn();
  });
  signIn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
  // Exam drafts are kept on the device between visits; one test's draft must not fill the next exam.
  Object.keys(localStorage).filter((key) => key.startsWith('dt-exam-draft')).forEach((key) => localStorage.removeItem(key));
});

describe('Pulse employee routes', () => {
  it('serves every employee screen under /enterprise/me for employees and managers, without the old baseline', () => {
    expect(EMPLOYEE_SCREENS.map((s) => s.id)).toEqual(['EM-01', 'EM-02', 'EM-05', 'EM-06', 'EM-07', 'EM-12', 'EM-15', 'EM-T1', 'EM-T2', 'EM-08', 'EM-09', 'EM-10', 'EM-11', 'EM-13', 'EM-14', 'EM-17', 'EM-18', 'EM-16']);
    for (const screenDef of EMPLOYEE_SCREENS) {
      expect(screenDef.path.startsWith(PULSE_PATHS.today)).toBe(true);
      expect(screenDef.roles).toEqual(expect.arrayContaining([ROLES.EMPLOYEE, ROLES.MANAGER]));
    }
  });

  it('marks Lộ trình active on the course and on its exam pages', () => {
    for (const path of [PULSE_PATHS.course('course-1'), PULSE_PATHS.final('course-1'), PULSE_PATHS.preAssessment('course-1')]) {
      const view = renderAt(path, <PulseHeader />);
      expect(screen.getByRole('link', { name: 'Lộ trình' }).className).toContain('active');
      expect(screen.getByRole('link', { name: 'Tổng quan' }).className).not.toContain('active');
      expect(screen.queryByRole('link', { name: 'Đánh giá' })).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('shows overview, roadmap and their assessment papers in the manager learning sidebar', () => {
    signIn({ roles: [ROLES.MANAGER] });
    renderAt(PULSE_PATHS.today, <PulseSidebar manager />);

    const nav = screen.getByRole('navigation', { name: 'Điều hướng học tập' });
    expect(within(nav).getAllByRole('link').map((link) => link.textContent?.trim())).toEqual([
      'Tổng quan', 'Lộ trình năng lực', 'Bài đánh giá',
    ]);
  });

  it('gives a manager the shared roadmap and a way back to the team workspace', async () => {
    signIn({ roles: [ROLES.MANAGER] });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview()));

    renderAt(PULSE_PATHS.path, null, (
      <Route path={PULSE_PATHS.path} element={<><PulseHeader /><PulseSidebar manager /><PulsePathPage /></>} />
    ));

    fireEvent.click(await screen.findByRole('tab', { name: 'Bảng ma trận' }));
    expect(screen.getByRole('heading', { name: 'Bảng ma trận lộ trình năng lực số · Kế toán' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về không gian quản lý' })).toHaveAttribute('href', '/enterprise/team');
    expect(screen.getByRole('link', { name: 'Hoạt động' })).toHaveAttribute('href', '/enterprise/notifications');
    const nav = screen.getByRole('navigation', { name: 'Điều hướng học tập' });
    expect(within(nav).getByRole('link', { name: 'Lộ trình năng lực' })).toHaveAttribute('href', PULSE_PATHS.path);
    expect(within(nav).queryByRole('link', { name: 'Hồ sơ cá nhân' })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Góp ý' })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Báo lỗi' })).not.toBeInTheDocument();
  });
});

describe('enterprise trial detection', () => {
  it('treats the null trial status of the real backend as no trial', async () => {
    signIn({ enterpriseTrialStatus: null });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview()));

    renderAt(PULSE_PATHS.today, <PulseTodayPage />);

    expect(await screen.findByRole('link', { name: /Xem lộ trình chi tiết/ })).toHaveAttribute('href', PULSE_PATHS.path);
    expect(sidebarFor({ id: 'm', email: 'm@x.test', fullName: 'M', roles: [ROLES.MANAGER], permissions: [], enterpriseTrialStatus: null })).toBe(MANAGER_SIDEBAR);
  });
});

describe('enterprise trial learning', () => {
  // Doanh nghiệp dùng thử: chỉ khóa Cơ bản mở, cao hơn vượt trần (= 1).
  const trialOverview = () => overview({
    hasTargets: false,
    courses: [
      course({ courseId: 'f1', code: 'M1-F', slotStatus: 'COMPLETED', finalStatus: 'APPROVED', approved: true, approvedVia: 'FINAL', progressPercent: 100 }),
      course({ courseId: 'f2', code: 'M2-F', title: 'Giao tiếp số cơ bản nơi công sở', categoryId: 'cat-2', domainNumber: 2, slotStatus: 'TO_LEARN', progressPercent: 0 }),
      course({ courseId: 'i1', code: 'M1-I', title: 'Chiến lược tìm kiếm', tier: 2, zone: 'ABOVE_CEILING', slotStatus: 'ABOVE_CEILING', canWork: false }),
    ],
  });
  const routes = (
    <>
      <Route path={PULSE_PATHS.path} element={<PulsePathPage />} />
    </>
  );

  it('shows the owner the Basic courses only, with the buy button', async () => {
    signIn({ roles: [ROLES.OWNER, ROLES.EMPLOYEE], enterpriseTrialStatus: 'trial_active' });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(trialOverview()));

    renderAt(PULSE_PATHS.path, null, routes);

    expect(await screen.findByRole('heading', { name: '2 khóa Cơ bản để trải nghiệm.' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Khóa học thử' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).queryByText('Chiến lược tìm kiếm')).not.toBeInTheDocument();
    expect(within(list).getByRole('link', { name: /Bắt đầu học/ })).toHaveAttribute('href', PULSE_PATHS.course('f2'));
    expect(screen.getByRole('link', { name: /Mua khóa học/ })).toHaveAttribute('href', '/enterprise/courses?level=2');
  });

  it('sends trial employees from Hôm nay to the one learning page, without the buy button', async () => {
    signIn({ enterpriseTrialStatus: 'trial_active' });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(trialOverview()));

    renderAt(PULSE_PATHS.today, <PulseTodayPage />, routes);

    expect(await screen.findByRole('heading', { name: /khóa Cơ bản để trải nghiệm/ })).toBeInTheDocument();
    expect(screen.getByText(/Trung cấp, Nâng cao mở khi doanh nghiệp mua khóa/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Mua khóa học/ })).not.toBeInTheDocument();
  });

  it('gives trial employees the Học thử / Bài đánh giá header', () => {
    signIn({ enterpriseTrialStatus: 'trial_active' });

    renderAt(PULSE_PATHS.today, <PulseHeader />);

    const nav = screen.getByRole('navigation', { name: 'Học tập của tôi' });
    expect(within(nav).getAllByRole('link').map((l) => l.textContent)).toEqual(['Học thử', 'Bài đánh giá']);
  });

  it('locks the Basic courses with a warning until the mentor publishes the result', async () => {
    signIn({ enterpriseTrialStatus: 'trial_active' });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(trialOverview()));
    const mine = { organizationName: 'Demo', testDeadline: '2026-10-31T10:00:00Z', canStart: true, choiceCount: 18, domains: [], essays: [], reportPublished: false };
    const getMine = vi.spyOn(trialProgramService, 'getMine').mockResolvedValue(ok({ ...mine, status: 'NOT_STARTED' }));

    const view = renderAt(PULSE_PATHS.path, null, routes);

    expect(await screen.findByRole('status', { name: 'Làm bài đánh giá trước khi học' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Làm bài đánh giá/ })).toHaveAttribute('href', PULSE_PATHS.trialTest);
    const locked = screen.getByRole('list', { name: 'Khóa học thử (chưa mở)' });
    expect(within(locked).getAllByText('Chưa mở')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: /Bắt đầu học/ })).not.toBeInTheDocument();
    view.unmount();

    getMine.mockResolvedValue(ok({ ...mine, status: 'SUBMITTED', submittedAt: '2026-10-29T03:00:00Z' }));
    renderAt(PULSE_PATHS.path, null, routes);
    expect(await screen.findByRole('status', { name: 'Đang chờ công bố kết quả' })).toBeInTheDocument();
  });
});

describe('PulsePathPage roadmap', () => {
  // Phòng Operations: Khai thác dữ liệu cần Trung cấp (đang ở Cơ bản), Giao tiếp cần Cơ bản (đã đạt).
  // Doanh nghiệp đã mua M1-A và M2-I (học vượt), chưa mua M2-A.
  const roadmapOverview = () => {
    const learning = course({ courseId: 'i1', code: 'M1-I', title: 'Chiến lược tìm kiếm', tier: 2, slotStatus: 'IN_PROGRESS' });
    return overview({
      domains: [
        domain({ pathTop: 2, requiredByPosition: true, verified: 1, status: 'GAP', gap: 1 }),
        domain({ categoryId: 'cat-2', number: 2, code: 'TT02_D2', name: 'Giao tiếp và hợp tác', target: 2, pathTop: 1, requiredByPosition: true, verified: 1, status: 'MET', gap: 0, competencies: [] }),
      ],
      courses: [
        course({ courseId: 'f1', code: 'M1-F', slotStatus: 'COMPLETED', finalStatus: 'APPROVED', approved: true, approvedVia: 'FINAL', progressPercent: 100 }),
        learning,
        course({ courseId: 'a1', code: 'M1-A', title: 'Quản trị dữ liệu nâng cao', tier: 3, zone: 'OPTIONAL', inPath: false, access: 'PURCHASED', slotStatus: 'AFTER_PRIOR_LEVEL', enrollmentId: null }),
        course({ courseId: 'f2', code: 'M2-F', title: 'Giao tiếp số cơ bản', categoryId: 'cat-2', domainNumber: 2, slotStatus: 'COMPLETED', approved: true, approvedVia: 'FINAL' }),
        course({ courseId: 'i2', code: 'M2-I', title: 'Hợp tác trực tuyến', categoryId: 'cat-2', domainNumber: 2, tier: 2, zone: 'OPTIONAL', inPath: false, access: 'PURCHASED', slotStatus: 'TO_LEARN', enrollmentId: null }),
        course({ courseId: 'x2', code: 'M2-A', title: 'Lãnh đạo cộng tác số', categoryId: 'cat-2', domainNumber: 2, tier: 3, zone: 'ABOVE_CEILING', inPath: false, access: 'PREVIEW', slotStatus: 'ABOVE_CEILING', canWork: false, enrollmentId: null }),
      ],
      nextCourse: learning,
      nextSteps: [learning],
    });
  };

  it('flags the unmet domain and opens every bought course above it', async () => {
    signIn({ enterpriseTrialStatus: null });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(roadmapOverview()));

    renderAt(PULSE_PATHS.path, null, <Route path={PULSE_PATHS.path} element={<PulsePathPage />} />);

    // Không còn thẻ nhiệm vụ ưu tiên / tóm tắt mức tối thiểu ở đầu trang, tiêu chí chi tiết hay dải yêu cầu trong lĩnh vực:
    // lĩnh vực chưa đạt hiện bằng viền vàng + nhãn "Bắt buộc" trên khóa còn thiếu.
    const data = await screen.findByRole('article', { name: /Lĩnh vực 01/ });
    // Bố cục thẻ cũ team chọn: tiêu đề "Lĩnh vực 0X: tên" trên một dòng, các khóa nối bằng mũi tên.
    expect(within(data).getByRole('heading', { level: 2, name: /^Lĩnh vực 01: / })).toBeInTheDocument();
    expect(data.querySelectorAll('.pu-pr-arrow').length).toBe(within(data).getAllByText(/^Khóa (Cơ bản|Trung cấp|Nâng cao)/).length - 1);
    expect(screen.queryByText('Nhiệm vụ ưu tiên tiếp theo')).not.toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Lĩnh vực chưa đạt mức tối thiểu' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Mục tiêu:/)).not.toBeInTheDocument();
    // Không còn nhãn / chú giải "Lĩnh vực ưu tiên" và chú giải "Học vượt".
    expect(screen.queryByText('Lĩnh vực ưu tiên')).not.toBeInTheDocument();
    expect(screen.queryByText(/Tiêu chuẩn năng lực chi tiết/)).not.toBeInTheDocument();
    expect(screen.queryByText(/yêu cầu tối thiểu/)).not.toBeInTheDocument();
    expect(screen.queryByText(/học vượt được/)).not.toBeInTheDocument();
    // Không hiện mã khóa / mã lĩnh vực (M1-I, M1…): nhân viên chỉ thấy tên khóa và cấp độ.
    expect(within(data).queryByText(/\bM1(-[FIA])?\b/)).not.toBeInTheDocument();
    expect(within(data).getAllByText(/^Khóa Trung cấp/).length).toBeGreaterThan(0);
    expect(within(data).getByText('Bắt buộc')).toBeInTheDocument();
    expect(within(data).getByText('Quản trị dữ liệu nâng cao')).toBeInTheDocument();
    expect(within(data).getByText('Mở khi đạt Trung cấp')).toBeInTheDocument();

    const communication = screen.getByRole('article', { name: /Lĩnh vực 02/ });
    expect(within(communication).getByText('Đạt mức yêu cầu')).toBeInTheDocument();
    expect(within(communication).getByRole('link', { name: /Học vượt/ })).toHaveAttribute('href', PULSE_PATHS.course('i2'));
    expect(within(communication).queryByText('Lãnh đạo cộng tác số')).not.toBeInTheDocument();

    // Lối tắt ở đầu trang: một huy hiệu mỗi lĩnh vực, nói lĩnh vực đang ở đâu; khóa đang học là việc tiếp theo.
    const jumps = within(screen.getByRole('navigation', { name: 'Đi tới lĩnh vực' })).getAllByRole('link');
    expect(jumps.map((link) => link.getAttribute('href'))).toEqual(['#pu-domain-cat-1', '#pu-domain-cat-2']);
    expect(jumps[0]).toHaveTextContent(/Đang học/);
    expect(jumps[1]).toHaveTextContent('Đạt chuẩn');
    expect(within(data).getByText('Việc tiếp theo')).toBeInTheDocument();
  });

  it('suggests learning beyond the requirement once every minimum is met', async () => {
    signIn({ enterpriseTrialStatus: null });
    const base = roadmapOverview();
    const beyond = base.courses.find((c) => c.code === 'M2-I')!;
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok({
      ...base,
      domains: base.domains.map((d) => ({ ...d, verified: d.pathTop, status: 'MET' as const, gap: 0 })),
      courses: base.courses.map((c) => (c.code === 'M1-I' ? { ...c, approved: true, slotStatus: 'COMPLETED' as const } : c)),
      nextCourse: beyond,
      nextSteps: [beyond],
    }));

    renderAt(PULSE_PATHS.path, null, <Route path={PULSE_PATHS.path} element={<PulsePathPage />} />);

    const communication = await screen.findByRole('article', { name: /Lĩnh vực 02/ });
    expect(within(screen.getByRole('article', { name: /Lĩnh vực 01/ })).getByText('Đạt mức yêu cầu')).toBeInTheDocument();
    expect(within(communication).getByText('Đạt mức yêu cầu')).toBeInTheDocument();
    expect(within(communication).getByRole('link', { name: /Học vượt/ })).toHaveAttribute('href', PULSE_PATHS.course('i2'));
    expect(screen.queryByText('Gợi ý học vượt')).not.toBeInTheDocument();
  });
});

describe('PulseTodayPage', () => {
  const ladder = () => [
    course({
      courseId: 'c-f', code: 'A1-F', tier: 1, slotStatus: 'COMPLETED', finalStatus: 'APPROVED', preStatus: 'PASSED',
      approved: true, approvedVia: 'PRE_ASSESSMENT', approvedAt: '2026-10-10T08:00:00Z', progressPercent: 0,
    }),
    course({ courseId: 'c-i', code: 'A1-I', title: 'Đánh giá độ tin cậy của nguồn dữ liệu', tier: 2, slotStatus: 'IN_PROGRESS', progressPercent: 40 }),
    course({ courseId: 'c-a', code: 'A1-A', title: 'Quản trị dữ liệu nâng cao', tier: 3, zone: 'ABOVE_CEILING', slotStatus: 'ABOVE_CEILING', finalStatus: 'NOT_STARTED', preStatus: 'LOCKED', enrollmentId: null, progressPercent: 0 }),
  ];

  it('shows the position hero, the journey progress and hides above-ceiling course codes', async () => {
    const courses = ladder();
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview({
      domains: [domain({ ceiling: 2, pathTop: 2, verified: 1 })],
      courses,
      nextSteps: [courses[1]!],
      stats: { ...stats, pathCourses: 2, approvedPathCourses: 1, aboveCeilingCourses: 1 },
    })));

    renderAt(PULSE_PATHS.today, <PulseTodayPage />);

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Nguyễn An');
    expect(screen.getByText('Phòng Operations')).toBeTruthy();
    expect(screen.getByText('Kế toán')).toBeTruthy();
    expect(screen.getByText('Khai thác dữ liệu và thông tin')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Đã đạt 1/2 khóa bắt buộc' })).toBeTruthy();
    expect(screen.getByText('Đang học · 40%')).toBeTruthy();
    expect(screen.queryByText('A1-A')).toBeNull();
    expect(screen.queryByText('Ngoài trần')).toBeNull();
  });

  it('shows the waiting exams by name, without stat cards, quick links or course codes', async () => {
    const waiting = course({ courseId: 'course-2', code: 'A2-F', title: 'Giao tiếp số cơ bản', slotStatus: 'IN_REVIEW' });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview({ courses: [course(), waiting] })));

    renderAt(PULSE_PATHS.today, <PulseTodayPage />);

    const queue = await screen.findByRole('region', { name: 'Bài đang chờ chấm' });
    expect(within(queue).getByRole('link', { name: /Giao tiếp số cơ bản/ })).toHaveAttribute('href', PULSE_PATHS.final('course-2'));
    expect(screen.queryByRole('region', { name: 'Tiến độ của bạn' })).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Truy cập nhanh' })).toBeNull();
    expect(screen.queryByText(/\bA[12]-F\b/)).toBeNull();
  });

  it('puts the next step first: the course, why, the action and what comes after', async () => {
    const entry = course({
      courseId: 'course-3', code: 'A2-F', title: 'Giao tiếp số cơ bản', domainName: 'Giao tiếp và hợp tác',
      slotStatus: 'PRE_ASSESSMENT', finalStatus: 'NOT_STARTED', enrollmentId: null, progressPercent: 0,
    });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview({ courses: [course(), entry], nextSteps: [course(), entry] })));

    renderAt(PULSE_PATHS.today, <PulseTodayPage />);

    const next = await screen.findByRole('region', { name: 'Việc tiếp theo' });
    expect(within(next).getByRole('heading', { level: 2 })).toHaveTextContent('Tìm kiếm và lưu trữ thông tin cơ bản');
    expect(within(next).getByText('Đã qua 1/3 mô đun.')).toBeInTheDocument();
    expect(within(next).getByRole('link', { name: /Học tiếp/ })).toHaveAttribute('href', PULSE_PATHS.course('course-1'));
    expect(within(next).getByRole('link', { name: /Giao tiếp số cơ bản/ })).toHaveAttribute('href', PULSE_PATHS.skipTest('course-3'));
  });

  it('says who grades when nothing is left but waiting, and opens the domain on the path', async () => {
    const waiting = course({ courseId: 'course-2', title: 'Giao tiếp số cơ bản', slotStatus: 'IN_REVIEW' });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview({ courses: [waiting], nextSteps: [], nextCourse: null })));

    renderAt(PULSE_PATHS.today, <PulseTodayPage />);

    const next = await screen.findByRole('region', { name: 'Việc tiếp theo' });
    expect(within(next).getByRole('heading', { level: 2 })).toHaveTextContent('1 bài đang chờ chấm');
    expect(within(next).getByText(/Trần Quản Lý sẽ chấm/)).toBeInTheDocument();
    const domainLinks = screen.getAllByRole('link', { name: /Khai thác dữ liệu và thông tin/ });
    expect(domainLinks.map((link) => link.getAttribute('href'))).toContain(`${PULSE_PATHS.path}#pu-domain-cat-1`);
  });

  it('draws one road per domain on the same Cơ bản → Nâng cao scale, each opening the domain on the path', async () => {
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview()));

    renderAt(PULSE_PATHS.today, <PulseTodayPage />);

    const journey = await screen.findByRole('region', { name: 'Hành trình tới chuẩn vị trí' });
    const lane = within(journey).getByRole('link', { name: /^Khai thác dữ liệu và thông tin: Đang học · 40%, cần đạt Nâng cao/ });
    expect(lane).toHaveAttribute('href', `${PULSE_PATHS.path}#pu-domain-cat-1`);
    // the course of "Việc tiếp theo" is in this domain: you stand under it
    expect(within(lane).getByText('Bạn ở đây')).toBeInTheDocument();
    expect(within(journey).getByText('Còn', { exact: false })).toHaveTextContent('Còn 3 khóa để đạt chuẩn');
    expect(within(journey).getByRole('list', { name: 'Lĩnh vực đạt chuẩn 0/1' })).toBeInTheDocument();
    expect(within(journey).getByRole('link', { name: /Xem lộ trình chi tiết/ })).toHaveAttribute('href', PULSE_PATHS.path);
  });

  it('turns a met domain into a won medal and a trophy, without "you are here"', async () => {
    const met = domain({ verified: 2, pathTop: 2, status: 'MET', gap: 0 });
    const done = course({ approved: true, slotStatus: 'COMPLETED', finalStatus: 'APPROVED' });
    const intermediate = course({ courseId: 'course-i', code: 'A1-I', tier: 2, approved: true, slotStatus: 'COMPLETED', finalStatus: 'APPROVED' });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview({
      domains: [met], courses: [done, intermediate], nextSteps: [], nextCourse: null,
      stats: { ...stats, pathCourses: 2, approvedPathCourses: 2 },
    })));

    renderAt(PULSE_PATHS.today, <PulseTodayPage />);

    const journey = await screen.findByRole('region', { name: 'Hành trình tới chuẩn vị trí' });
    expect(within(journey).getByRole('link', { name: /Khai thác dữ liệu và thông tin: Đã đạt chuẩn/ })).toBeInTheDocument();
    expect(within(journey).getByRole('listitem', { name: 'Khai thác dữ liệu và thông tin: đã đạt chuẩn' })).toBeInTheDocument();
    expect(within(journey).getByText('Bạn đã đạt chuẩn vị trí')).toBeInTheDocument();
    expect(within(journey).queryByText('Bạn ở đây')).toBeNull();
  });

  it('explains a missing position instead of an empty path', async () => {
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview({ hasPosition: false, hasTargets: false, domains: [], courses: [], nextCourse: null, nextSteps: [] })));

    renderAt(PULSE_PATHS.today, <PulseTodayPage />);

    expect(await screen.findByText('Bạn chưa được gán vị trí công việc')).toBeTruthy();
  });
});

describe('PulseOutcomesPage', () => {
  const outcome = (over: Partial<PulseOutcome> = {}): PulseOutcome => ({
    id: 'o1', kind: 'COURSE', title: 'Tìm kiếm và lưu trữ thông tin cơ bản', subtitle: 'Khai thác dữ liệu và thông tin',
    level: 1, issuedAt: '2026-11-20T08:00:00Z', source: 'COURSE', reference: 'DT-0001', reviewerName: 'Trần Quản Lý',
    holderName: 'Nguyễn An', organizationName: 'DigiTalent Demo', courseId: 'course-1', ...over,
  });

  it('shows the position progress and filters only when there is more than one kind', async () => {
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview({ stats: { ...stats, pathCourses: 3, approvedPathCourses: 1 } })));
    vi.spyOn(pulseService, 'getOutcomes').mockResolvedValue(ok({ items: [outcome(), outcome({ id: 'o2', kind: 'CERTIFICATE' })] }));

    renderAt(PULSE_PATHS.outcomes, null, <Route path={PULSE_PATHS.outcomes} element={<PulseOutcomesPage />} />);

    expect(await screen.findByRole('heading', { name: 'Đã đạt 1/3 khóa bắt buộc' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Xem khóa còn lại/ })).toHaveAttribute('href', PULSE_PATHS.path);
    expect(await screen.findAllByRole('link', { name: 'Tìm kiếm và lưu trữ thông tin cơ bản' })).toHaveLength(2);
    // a course certificate and a course completion are the same kind for the employee: no filter, no search for 2 items
    expect(screen.queryByRole('group', { name: 'Lọc theo loại kết quả' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Tìm kiếm chứng nhận' })).toBeNull();
  });

  it('counts each kind in the filter once two kinds exist', async () => {
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overview()));
    vi.spyOn(pulseService, 'getOutcomes').mockResolvedValue(ok({ items: [outcome(), outcome({ id: 'o2', kind: 'PRACTICAL_TASK', title: 'Báo cáo thực tế' })] }));

    renderAt(PULSE_PATHS.outcomes, null, <Route path={PULSE_PATHS.outcomes} element={<PulseOutcomesPage />} />);

    const filters = await screen.findByRole('group', { name: 'Lọc theo loại kết quả' });
    expect(within(filters).getAllByRole('button').map((b) => b.textContent)).toEqual(['Tất cả2', 'Khóa học1', 'Minh chứng thực tế1']);
    fireEvent.click(within(filters).getByRole('button', { name: /Minh chứng thực tế/ }));
    expect(screen.queryByRole('link', { name: 'Tìm kiếm và lưu trữ thông tin cơ bản' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Báo cáo thực tế' })).toBeInTheDocument();
  });

  it('prints the certificate with its code and the person who confirmed it, without a QR or a public link', async () => {
    vi.spyOn(pulseService, 'getOutcome').mockResolvedValue(ok(outcome()));

    renderAt(PULSE_PATHS.outcome('o1'), null, <Route path="/enterprise/me/outcomes/:outcomeId" element={<PulseOutcomeDetailPage />} />);

    expect(await screen.findByText('DT-0001')).toBeInTheDocument();
    expect(screen.getByText('Trần Quản Lý')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /In chứng nhận/ })).toBeInTheDocument();
    expect(screen.queryByText(/QR|tra cứu|verify/i)).toBeNull();
    expect(screen.queryByText('TS. Nguyễn Minh Triết')).toBeNull();
  });
});

describe('PulsePreAssessmentPage', () => {
  it('sends a required entry test to the auto-graded multiple-choice test instead of the proctored essay', async () => {
    vi.spyOn(pulseService, 'getPreAssessment').mockResolvedValue(ok(preAssessment()));

    renderAt(
      PULSE_PATHS.preAssessment('course-1'),
      <PulsePreAssessmentPage />,
      <Route path="/enterprise/me/courses/:courseId/skip-test" element={<p>Trang kiểm tra đầu vào</p>} />,
    );

    expect(await screen.findByText('Trang kiểm tra đầu vào')).toBeTruthy();
    expect(screen.queryByText('4 bước để bắt đầu')).toBeNull();
    expect(screen.queryByText('10 câu trắc nghiệm + tự luận')).toBeNull();
  });

  it('shows the waiting state once submitted', async () => {
    vi.spyOn(pulseService, 'getPreAssessment').mockResolvedValue(ok(preAssessment({
      status: 'PENDING',
      canStart: false,
      submission: { preAssessmentId: 'pa-1', evidenceText: 'Đối chiếu 120 hóa đơn với sổ cái tháng 9.', submittedAt: '2026-10-15T08:00:00Z' },
    })));

    renderAt(PULSE_PATHS.preAssessment('course-1'), <PulsePreAssessmentPage />);

    expect(await screen.findByText('Bài của bạn đang chờ đánh giá.')).toBeTruthy();
    expect(screen.getByText('Đối chiếu 120 hóa đơn với sổ cái tháng 9.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bắt đầu làm bài/ })).toBeNull();
    expect(screen.getByText(/Đề gồm 10 câu trắc nghiệm \(đúng từ 7 câu\) và một bài tự luận/)).toBeTruthy();
    // Kết quả trắc nghiệm chỉ có sau khi người chấm quyết định.
    expect(screen.queryByText(/Trắc nghiệm: đúng/)).toBeNull();
  });

  it('sends the employee to learn the course after a NOT_YET decision', async () => {
    vi.spyOn(pulseService, 'getPreAssessment').mockResolvedValue(ok(preAssessment({
      status: 'NOT_YET',
      canStart: false,
      submission: {
        preAssessmentId: 'pa-1', evidenceText: 'Bài làm', submittedAt: '2026-10-15T08:00:00Z',
        decision: 'NOT_YET', decisionReason: 'Chưa nêu nguồn dữ liệu.', reviewerName: 'Trần Quản Lý',
        choice: { score: 6, total: 10, passMark: 7, passed: false },
      },
    })));

    renderAt(PULSE_PATHS.preAssessment('course-1'), <PulsePreAssessmentPage />);

    expect(await screen.findByText('Chưa đạt — hãy học khóa này.')).toBeTruthy();
    expect(screen.getByText('Trắc nghiệm: đúng 6/10 câu')).toBeTruthy();
    expect(screen.getByText('Chưa đạt · cần từ 7 câu')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Bắt đầu học →' }).getAttribute('href')).toBe(PULSE_PATHS.course('course-1'));
    expect(screen.getByText(/Chưa nêu nguồn dữ liệu\./)).toBeTruthy();
  });
});

describe('PulseFinalPage', () => {
  it('runs the final as a proctored test when it is open', async () => {
    vi.spyOn(pulseService, 'getFinal').mockResolvedValue(ok(final()));

    renderAt(PULSE_PATHS.final('course-1'), <PulseFinalPage />);

    expect(await screen.findByText('4 bước để bắt đầu')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Thoát' })).toBeTruthy();
    const start = screen.getByRole('button', { name: /Bắt đầu làm bài/ }) as HTMLButtonElement;
    expect(start.disabled).toBe(false);
    fireEvent.click(start);
    expect(screen.getByRole('region', { name: 'Điều kiện bắt đầu làm bài' }).classList.contains('is-nudged')).toBe(true);
  });

  it('points to the entry test while the course still needs it', async () => {
    vi.spyOn(pulseService, 'getFinal').mockResolvedValue(ok(final({ canSubmit: false, status: 'NOT_STARTED', blockReason: 'PRE_ASSESSMENT_REQUIRED' })));

    renderAt(PULSE_PATHS.final('course-1'), <PulseFinalPage />);

    const link = await screen.findByRole('link', { name: 'Làm bài kiểm tra đầu vào →' });
    expect(link.getAttribute('href')).toBe(PULSE_PATHS.skipTest('course-1'));
  });

  it('shows the retry window after a first NOT_YET decision', async () => {
    const opensAt = new Date(Date.now() + 47 * 3_600_000).toISOString();
    const dueAt = new Date(Date.now() + 9 * 24 * 3_600_000).toISOString();
    vi.spyOn(pulseService, 'getFinal').mockResolvedValue(ok(final({
      status: 'RETRY_WAIT',
      canSubmit: false,
      attempts: [{
        submissionId: 's1', attemptNo: 1, evidenceText: 'Bản nộp đầu tiên của tôi', submittedAt: '2026-10-12T08:00:00Z',
        decision: 'NOT_YET', decisionReason: 'Cần nêu rõ phép tính kiểm tra được.', reviewerName: 'Trưởng phòng', reviewedAt: '2026-10-13T08:00:00Z',
        retryOpensAt: opensAt, retryDueAt: dueAt,
        choice: { score: 8, total: 10, passMark: 7, passed: true },
      }],
    })));

    renderAt(PULSE_PATHS.final('course-1'), <PulseFinalPage />);

    expect(await screen.findByText('Lần nộp đầu chưa đạt.')).toBeTruthy();
    expect(screen.getByText('Trắc nghiệm: đúng 8/10 câu')).toBeTruthy();
    expect(screen.getByText('còn 47 giờ')).toBeTruthy();
    expect(screen.getByText('còn 9 ngày')).toBeTruthy();
    expect(screen.getByText(/Cần nêu rõ phép tính kiểm tra được\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bắt đầu làm bài/ })).toBeNull();
  });

  it('shows the support flag and the manager’s support action after two NOT_YET decisions', async () => {
    vi.spyOn(pulseService, 'getFinal').mockResolvedValue(ok(final({
      status: 'FLAGGED',
      canSubmit: false,
      attempts: [
        { submissionId: 's1', attemptNo: 1, evidenceText: 'Lần một', submittedAt: '2026-10-01T08:00:00Z', decision: 'NOT_YET', decisionReason: 'Thiếu nguồn rõ ràng.' },
        { submissionId: 's2', attemptNo: 2, evidenceText: 'Lần hai', submittedAt: '2026-10-05T08:00:00Z', decision: 'NOT_YET', decisionReason: 'Vẫn thiếu kết luận.', supportAction: 'COACHING', supportNote: 'Kèm cặp 2 buổi' },
      ],
    })));

    renderAt(PULSE_PATHS.final('course-1'), <PulseFinalPage />);

    expect(await screen.findByText('Hai lần nộp chưa đạt tiêu chí.')).toBeTruthy();
    expect(screen.getByText('Quản lý sắp xếp kèm cặp: Kèm cặp 2 buổi')).toBeTruthy();
  });

  it('displays weighted criteria and Gate badge on final view and blocks copied prompt during exam input', async () => {
    const weightedCriteria = [
      { number: '01', title: 'Nguồn & bối cảnh', description: 'Nêu nguồn thực tế.', weightPercent: 20, isRequired: false },
      { number: '02', title: 'Quy trình kiểm chứng', description: 'Kiểm tra lại được.', weightPercent: 20, isRequired: false },
      { number: '03', title: 'Kết luận & bàn giao', description: 'Nêu bước tiếp theo.', weightPercent: 20, isRequired: false },
      { number: '04', title: 'Truy xuất nguồn chéo', description: 'Đối chiếu ít nhất 2 nguồn.', weightPercent: 40, isRequired: true },
    ];
    vi.spyOn(pulseService, 'getFinal').mockResolvedValue(ok(final({
      status: 'PENDING',
      canSubmit: false,
      criteria: weightedCriteria,
    })));

    const view = renderAt(PULSE_PATHS.final('course-1'), <PulseFinalPage />);
    expect(await screen.findByText(/theo 4 tiêu chí dưới đây/)).toBeTruthy();
    expect(screen.getByText('40%')).toBeTruthy();
    expect(screen.getByText('Bắt buộc')).toBeTruthy();
    view.unmount();

    window.history.replaceState(null, '', '/enterprise/me/courses/course-1/final?stage=work');
    vi.spyOn(pulseService, 'getFinal').mockResolvedValue(ok(final({
      canSubmit: true,
      choiceCount: 0,
      criteria: weightedCriteria,
      assignment: {
        title: 'Phân tích dữ liệu',
        promptHtml: '<p>Mô tả một nhiệm vụ thực tế của vị trí Sales / CRM thuộc lĩnh vực khai thác dữ liệu.</p>',
        criteria: weightedCriteria.map((c) => c.title),
      },
    })));

    renderAt('/enterprise/me/courses/course-1/final?stage=work', <PulseFinalPage />);

    expect(await screen.findByRole('heading', { name: 'Bài làm tự luận' })).toBeTruthy();
    const textarea = screen.getByLabelText('Bài làm của bạn');
    const submitBtn = screen.getByRole('button', { name: 'Nộp bài' }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    // Nothing written yet: the reason says where to write, and its button puts the cursor in the essay field.
    expect(screen.getByText('Chưa viết bài tự luận: viết vào ô "Bài làm của bạn" ngay dưới đề.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Viết bài tự luận' }));
    expect(textarea).toHaveFocus();

    fireEvent.change(textarea, {
      target: {
        value: 'Mô tả một nhiệm vụ thực tế của vị trí Sales / CRM thuộc lĩnh vực khai thác dữ liệu và thông tin: nêu nguồn, hành động hoặc phép tính người khác kiểm tra lại được, kết luận và bước tiếp theo.',
      },
    });
    expect(
      screen.getByText('Phần tự luận đang chép lại đề bài. Hãy viết bằng lời của bạn: việc thực tế đã làm, nguồn, cách kiểm tra và kết luận.'),
    ).toBeInTheDocument();
    expect(submitBtn.disabled).toBe(true);

    fireEvent.change(textarea, {
      target: {
        value: 'Từ báo cáo doanh thu Q3 xuất trên HubSpot CRM và đối chiếu bảng công nợ ERP MISA, tôi dùng Pivot Table lọc ra 14 mã đơn trùng và gửi danh sách đã làm sạch cho kế toán đối soát chiều thứ Sáu.',
      },
    });
    expect(submitBtn.disabled).toBe(false);
    expect(screen.queryByText(/Chưa nộp được/)).toBeNull();
  });

  it('holds reloads while the final is being written, and shows the decision once the reviewer gives it', async () => {
    window.history.replaceState(null, '', '/enterprise/me/courses/course-1/final?stage=work');
    const getFinal = vi.spyOn(pulseService, 'getFinal').mockResolvedValue(ok(final({ canSubmit: true, choiceCount: 0 })));
    const view = renderAt('/enterprise/me/courses/course-1/final?stage=work', <PulseFinalPage />);
    await screen.findByLabelText('Bài làm của bạn');
    expect(isRefreshBlocked()).toBe(true);

    getFinal.mockResolvedValue(ok(final({
      status: 'FLAGGED',
      canSubmit: false,
      attempts: [{ submissionId: 's1', attemptNo: 1, evidenceText: 'Lần một', submittedAt: '2026-10-01T08:00:00Z', decision: 'NOT_YET', decisionReason: 'Thiếu nguồn rõ ràng.' }],
    })));
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    focusManager.setFocused(undefined);

    expect(await screen.findByText(/Thiếu nguồn rõ ràng/)).toBeTruthy();
    expect(screen.queryByLabelText('Bài làm của bạn')).toBeNull();
    view.unmount();
    expect(isRefreshBlocked()).toBe(false);
    window.history.replaceState(null, '', '/');
  });

  it('keeps the essay being written through a failed reload and a page reload', async () => {
    const essay = 'Tôi đối chiếu báo cáo doanh thu Q3 trên CRM với bảng công nợ ERP, lọc ra 14 đơn trùng và gửi kế toán đối soát.';
    window.history.replaceState(null, '', '/enterprise/me/courses/course-1/final?stage=work');
    const getFinal = vi.spyOn(pulseService, 'getFinal').mockResolvedValue(ok(final({ canSubmit: true, choiceCount: 0 })));

    const view = renderAt('/enterprise/me/courses/course-1/final?stage=work', <PulseFinalPage />);
    fireEvent.change(await screen.findByLabelText('Bài làm của bạn'), { target: { value: essay } });

    // Back on the tab, the reload fails: the exam stays open with the essay, no "could not load" page.
    getFinal.mockRejectedValue(new Error('offline'));
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(getFinal).toHaveBeenCalledTimes(2));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    focusManager.setFocused(undefined);
    expect(screen.queryByText('Không tải được bài cuối khóa.')).toBeNull();
    expect((screen.getByLabelText('Bài làm của bạn') as HTMLTextAreaElement).value).toBe(essay);

    // The page is opened again in this tab: the essay comes back.
    view.unmount();
    getFinal.mockResolvedValue(ok(final({ canSubmit: true, choiceCount: 0 })));
    renderAt('/enterprise/me/courses/course-1/final?stage=work', <PulseFinalPage />);
    expect(((await screen.findByLabelText('Bài làm của bạn')) as HTMLTextAreaElement).value).toBe(essay);
  });
});
