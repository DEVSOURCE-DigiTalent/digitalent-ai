import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { toast } from 'sonner';
import { useCurrentUser } from '@/hooks/use-current-user';
import { ROLES } from '@/lib/roles';
import { platformService, type LoginHistoryEntry } from '@/services/platform.service';
import {
  pulseService,
  type PulseCourseSummary,
  type PulseDomain,
  type PulseOutcome,
  type PulseOverview,
} from '@/services/pulse.service';
import { PulseProfilePage } from '../pages/PulseProfilePage';
import { PULSE_PATHS } from '../lib/paths';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const ok = <T,>(data: T) => ({ data: { success: true, message: 'Success', data } }) as never;

const makeDomain = (overrides: Partial<PulseDomain> = {}): PulseDomain => ({
  categoryId: 'cat-1',
  number: 1,
  code: 'TT02_D1',
  name: 'Khai thác dữ liệu và thông tin',
  target: 2,
  ceiling: 2,
  pathTop: 2,
  requiredByPosition: false,
  verified: 2,
  source: 'COURSE',
  status: 'MET',
  gap: 0,
  competencies: [{ code: '1.1', name: 'Tìm kiếm dữ liệu', requiredLevel: 2, core: true }],
  ...overrides,
});

const makeCourse = (overrides: Partial<PulseCourseSummary> = {}): PulseCourseSummary => ({
  courseId: 'course-1',
  code: 'D1-L1',
  title: 'Khai thác dữ liệu cơ bản',
  categoryId: 'cat-1',
  domainNumber: 1,
  domainName: 'Khai thác dữ liệu và thông tin',
  tier: 1,
  zone: 'PATH',
  inPath: true,
  access: 'FREE_FULL',
  canWork: true,
  slotStatus: 'COMPLETED',
  finalStatus: 'APPROVED',
  preStatus: 'NOT_NEEDED',
  preAssessment: null,
  canStartPreAssessment: false,
  canStartFinal: false,
  approved: true,
  approvedVia: 'FINAL',
  approvedAt: '2026-10-01T00:00:00Z',
  enrollmentId: 'enr-1',
  enrollmentStatus: 'COMPLETED',
  moduleCount: 3,
  modulesPassed: 3,
  progressPercent: 100,
  finalAttempts: 1,
  modules: [],
  ...overrides,
});

const makeOverview = (overrides: Partial<PulseOverview> = {}): PulseOverview => ({
  person: {
    employeeId: 'cbb187bb-1234-5678-90ab-cdef01234567',
    fullName: 'Trần Minh Châu',
    workEmail: 'chau.tran@example.com',
    departmentName: 'Phòng Kế toán',
    positionName: 'Chuyên viên Tài chính',
    organizationName: 'Công ty ABC',
  },
  reviewer: { name: 'Lê Quản Lý', role: 'Trưởng phòng Kế toán' },
  hasPosition: true,
  hasTargets: true,
  domains: [makeDomain()],
  courses: [makeCourse()],
  nextCourse: null,
  nextSteps: [],
  latestOutcome: null,
  stats: {
    gapCount: 0,
    pendingCount: 0,
    targetDomainCount: 1,
    metCount: 1,
    requiredCompetencies: 1,
    pathCourses: 5,
    approvedPathCourses: 4,
    optionalCourses: 0,
    aboveCeilingCourses: 0,
    learningCourses: 0,
    preAssessmentsOpen: 0,
    assignedCourses: 5,
    approvedCourses: 4,
    inReview: 2,
  },
  ...overrides,
});

const makeOutcome = (overrides: Partial<PulseOutcome> = {}): PulseOutcome => ({
  id: 'out-1',
  kind: 'CERTIFICATE',
  title: 'Khai thác dữ liệu và thông tin (L2)',
  subtitle: 'Lĩnh vực 01 · Khai thác dữ liệu và thông tin',
  level: 2,
  issuedAt: '2026-10-05T08:00:00Z',
  source: 'COURSE',
  reference: 'CERT-2026-001',
  reviewerName: 'Lê Quản Lý',
  reviewNote: null,
  holderName: 'Trần Minh Châu',
  organizationName: 'Công ty ABC',
  courseId: 'course-1',
  ...overrides,
});

function signIn(overrides: Record<string, unknown> = {}) {
  useCurrentUser.setState({
    user: {
      id: 'user-1',
      email: 'chau.tran@example.com',
      fullName: 'Trần Minh Châu',
      roles: [ROLES.EMPLOYEE],
      permissions: [],
      workspace: 'enterprise',
      ...overrides,
    },
    isAuthenticated: true,
  });
}

function renderProfile() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[PULSE_PATHS.profile]}>
        <Routes>
          <Route path={PULSE_PATHS.profile} element={<PulseProfilePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  signIn();
  vi.spyOn(platformService, 'getLoginHistory').mockResolvedValue(ok<LoginHistoryEntry[]>([]));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PulseProfilePage', () => {
  it('syncs KPI counts and lists the recognized level of each domain with its highest outcome link', async () => {
    const overviewData = makeOverview({
      domains: [
        makeDomain({
          categoryId: 'cat-1',
          number: 1,
          code: 'TT02_D1',
          name: 'Khai thác dữ liệu và thông tin',
          target: 2,
          ceiling: 2,
          pathTop: 2,
          verified: 2,
          status: 'MET',
          gap: 0,
        }),
        makeDomain({
          categoryId: 'cat-2',
          number: 2,
          code: 'TT02_D2',
          name: 'Giao tiếp và hợp tác trong môi trường số',
          target: 3,
          ceiling: 2,
          pathTop: 2,
          verified: 2,
          status: 'MET',
          gap: 0,
        }),
        makeDomain({
          categoryId: 'cat-3',
          number: 3,
          code: 'TT02_D3',
          name: 'Sáng tạo nội dung số',
          target: 3,
          ceiling: 3,
          pathTop: 3,
          verified: 1,
          status: 'GAP',
          gap: 2,
        }),
        makeDomain({
          categoryId: 'cat-4',
          number: 4,
          code: 'TT02_D4',
          name: 'An toàn và bảo mật thông tin số',
          target: 0,
          ceiling: 0,
          pathTop: 0,
          verified: 0,
          status: 'OUTSIDE_PATH',
          gap: 0,
        }),
      ],
      courses: [
        makeCourse({ courseId: 'course-1', categoryId: 'cat-1', tier: 1 }),
        makeCourse({ courseId: 'course-1b', categoryId: 'cat-1', tier: 2 }),
        makeCourse({ courseId: 'course-2', categoryId: 'cat-2', domainNumber: 2, tier: 2 }),
        makeCourse({
          courseId: 'course-3',
          categoryId: 'cat-3',
          domainNumber: 3,
          tier: 2,
          approved: false,
          slotStatus: 'IN_PROGRESS',
        }),
      ],
    });

    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(overviewData));
    vi.spyOn(pulseService, 'getOutcomes').mockResolvedValue(
      ok({
        items: [
          makeOutcome({ id: 'out-l1', courseId: 'course-1', level: 1, reference: 'REF-L1' }),
          makeOutcome({ id: 'out-l2', courseId: 'course-1b', level: 2, reference: 'REF-L2' }),
        ],
      }),
    );

    renderProfile();

    expect(await screen.findByRole('heading', { name: 'Trần Minh Châu' })).toBeInTheDocument();
    expect(screen.getByText('EMP-CBB187BB')).toBeInTheDocument();
    expect(screen.getByText('4/5 chuyên đề')).toBeInTheDocument();
    expect(screen.getByText('80%')).toBeInTheDocument();

    const kpiRegion = screen.getByRole('region', { name: 'Chỉ số năng lực' });
    expect(within(kpiRegion).getByText('2 lĩnh vực')).toBeInTheDocument();
    expect(within(kpiRegion).getByText('1 lĩnh vực')).toBeInTheDocument();
    expect(within(kpiRegion).getByText('2 bài làm')).toBeInTheDocument();
    expect(within(kpiRegion).getByText('Quản lý đang đánh giá')).toBeInTheDocument();

    // The comparison matrix is gone (it lives on the roadmap): the profile lists the recognized level per domain.
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('Ma trận đối sánh năng lực số doanh nghiệp')).not.toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Năng lực số theo lĩnh vực' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(4);

    // Row 1: recognized Trung cấp, links to the highest-level outcome of the domain (out-l2)
    expect(within(rows[0]).getByText('Lĩnh vực 01')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Trung cấp')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Qua khóa học')).toBeInTheDocument();
    const certLink = await within(rows[0]).findByRole('link', { name: /Xem chứng nhận/i });
    expect(certLink).toHaveAttribute('href', PULSE_PATHS.outcome('out-l2'));

    // Row 3: recognized Cơ bản, no outcome of its own -> no certificate link, no gap wording
    expect(within(rows[2]).getByText('Cơ bản')).toBeInTheDocument();
    expect(within(rows[2]).queryByRole('link')).not.toBeInTheDocument();
    expect(within(rows[2]).queryByText(/Thiếu/i)).not.toBeInTheDocument();

    // Row 4: nothing recognized yet -> no invented level
    expect(within(rows[3]).getByText('Chưa được công nhận')).toBeInTheDocument();
    expect(within(rows[3]).queryByText(/Cơ bản|Trung cấp|Nâng cao/)).not.toBeInTheDocument();
  });

  it('uses neutral person fallbacks and shows an empty domain state cleanly', async () => {
    signIn({ fullName: 'Employee', email: '', organization: undefined });
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(
      ok(
        makeOverview({
          person: {
            employeeId: '',
            fullName: 'Employee',
            workEmail: null,
            departmentName: null,
            positionName: null,
            organizationName: null,
          },
          domains: [],
          courses: [],
          stats: {
            ...makeOverview().stats,
            pathCourses: 0,
            approvedPathCourses: 0,
            inReview: 0,
          },
        }),
      ),
    );
    vi.spyOn(pulseService, 'getOutcomes').mockResolvedValue(ok({ items: [] }));

    renderProfile();

    expect(await screen.findByRole('heading', { name: 'Nhân viên' })).toBeInTheDocument();
    expect(screen.getByText('Chưa phân bổ phòng ban')).toBeInTheDocument();
    expect(screen.getByText('Chưa gán vị trí công việc')).toBeInTheDocument();
    expect(screen.getByText('Chưa cập nhật')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sao chép mã định danh/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Chưa có dữ liệu lĩnh vực năng lực cho vị trí hiện tại\./)).toBeInTheDocument();
  });

  it('copies employee code safely and handles clipboard failures', async () => {
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(makeOverview()));
    vi.spyOn(pulseService, 'getOutcomes').mockResolvedValue(ok({ items: [] }));

    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Denied'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderProfile();

    const copyBtn = await screen.findByRole('button', { name: /Sao chép mã định danh/i });
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('EMP-CBB187BB');
      expect(toast.success).toHaveBeenCalledWith('Đã sao chép mã định danh: EMP-CBB187BB');
    });
    expect(screen.getByRole('button', { name: /Đã sao chép mã/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Đã sao chép mã/i }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'Không thể sao chép tự động. Vui lòng chọn và sao chép mã thủ công.',
      );
    });
  });

  it('renders the login history rows with fallbacks for missing details', async () => {
    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(makeOverview()));
    vi.spyOn(pulseService, 'getOutcomes').mockResolvedValue(ok({ items: [] }));
    vi.spyOn(platformService, 'getLoginHistory').mockResolvedValue(
      ok<LoginHistoryEntry[]>([
        { id: 'lh-1', timestamp: '2026-10-08T10:30:00Z', ip: '10.0.1.5', browser: 'Chrome', os: 'Windows 11', status: 'SUCCESS' },
        { id: 'lh-2', timestamp: '2026-10-07T09:15:00Z', ip: '', browser: '', os: '', status: 'FAILED' },
      ]),
    );

    renderProfile();
    fireEvent.click(await screen.findByRole('tab', { name: /Bảo mật & đổi mật khẩu/i }));

    expect(screen.getByRole('tabpanel', { name: /Bảo mật & đổi mật khẩu/i })).toBeInTheDocument();
    const browserLabel = await screen.findByText('Chrome');
    expect(browserLabel.closest('td')).toHaveTextContent('Chrome (Windows 11)');
    expect(screen.getByText('Thành công')).toBeInTheDocument();
    expect(screen.getByText('Thất bại')).toBeInTheDocument();
    expect(screen.getAllByText('Không rõ')).toHaveLength(2);
  });

  describe('security tab password card', () => {
    const openSecurityTab = async () => {
      vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(makeOverview()));
      vi.spyOn(pulseService, 'getOutcomes').mockResolvedValue(ok({ items: [] }));
      renderProfile();
      fireEvent.click(await screen.findByRole('tab', { name: /Bảo mật & đổi mật khẩu/i }));
    };
    const fill = (current: string, next: string, confirm = next) => {
      fireEvent.change(screen.getByLabelText('Mật khẩu hiện tại'), { target: { value: current } });
      fireEvent.change(screen.getByLabelText('Mật khẩu mới', { exact: true }), { target: { value: next } });
      fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), { target: { value: confirm } });
    };

    it('shows the shared card and none of the old 12-character form or strength meter', async () => {
      await openSecurityTab();

      expect(screen.getAllByRole('heading', { name: 'Đổi mật khẩu' })).toHaveLength(1);
      expect(screen.queryByText(/Độ mạnh/)).not.toBeInTheDocument();
      expect(screen.queryByText(/từ 12 đến 128/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Lưu mật khẩu mới/ })).not.toBeInTheDocument();
    });

    it('accepts a 9-character password, which the old 12-character rule refused', async () => {
      const changePasswordSpy = vi.spyOn(platformService, 'changePassword').mockResolvedValue(ok(null));
      await openSecurityTab();

      fill('OldPass12345!', 'Kx7!mQ2zr');
      fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));

      await waitFor(() => expect(changePasswordSpy).toHaveBeenCalledWith(
        expect.objectContaining({ currentPassword: 'OldPass12345!', newPassword: 'Kx7!mQ2zr' }),
      ));
      expect(await screen.findByRole('status')).toHaveTextContent('Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.');
    });

    it('refuses a short, reused or mismatched password before any request', async () => {
      const changePasswordSpy = vi.spyOn(platformService, 'changePassword');
      await openSecurityTab();
      const submit = screen.getByRole('button', { name: 'Đổi mật khẩu' });

      fill('OldPass12345!', 'Short1!');
      expect(submit).toBeDisabled();
      fill('OldPass12345!', 'OldPass12345!');
      expect(submit).toBeDisabled();
      fill('OldPass12345!', 'StrongNewPass#2026', 'Different#2026');
      fireEvent.blur(screen.getByLabelText('Nhập lại mật khẩu mới'));
      expect(screen.getByText('Mật khẩu xác nhận không khớp.')).toBeInTheDocument();
      expect(submit).toBeDisabled();
      expect(changePasswordSpy).not.toHaveBeenCalled();
    });

    it('shows the API code WRONG_CURRENT_PASSWORD under the current password field', async () => {
      vi.spyOn(platformService, 'changePassword').mockRejectedValueOnce(
        new AxiosError('Request failed with status code 400', '400', undefined, undefined, {
          status: 400,
          statusText: 'Bad Request',
          headers: {},
          config: {} as never,
          data: { success: false, message: 'Validation', errors: [{ field: 'currentPassword', message: 'WRONG_CURRENT_PASSWORD' }] },
        }),
      );
      await openSecurityTab();

      fill('OldPass12345!', 'StrongNewPass#2026');
      fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));

      const current = screen.getByLabelText('Mật khẩu hiện tại');
      expect(await screen.findByText('Mật khẩu hiện tại không đúng.')).toBeInTheDocument();
      expect(current).toHaveAttribute('aria-invalid', 'true');
      expect(toast.error).not.toHaveBeenCalled();
    });
  });

  it('loads and saves preferences in localStorage and shows error toast when storage fails', async () => {
    localStorage.setItem(
      'digitalent_user_preferences',
      JSON.stringify({
        reviews: false,
        reminders: true,
        newCourses: false,
        language: 'en',
        focusMode: false,
      }),
    );

    vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok(makeOverview()));
    vi.spyOn(pulseService, 'getOutcomes').mockResolvedValue(ok({ items: [] }));

    renderProfile();
    fireEvent.click(await screen.findByRole('tab', { name: /Tùy chọn & thông báo/i }));

    expect(screen.getByRole('tabpanel', { name: /Tùy chọn & thông báo/i })).toBeInTheDocument();

    const reviewsCheckbox = document.getElementById('pref-reviews') as HTMLInputElement;
    const focusCheckbox = document.getElementById('pref-focus') as HTMLInputElement;
    const languageSelect = screen.getByLabelText('Ngôn ngữ hiển thị') as HTMLSelectElement;

    expect(reviewsCheckbox.checked).toBe(false);
    expect(focusCheckbox.checked).toBe(false);
    expect(languageSelect.value).toBe('en');

    fireEvent.click(reviewsCheckbox);
    fireEvent.change(languageSelect, { target: { value: 'vi' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu tùy chọn thông báo/i }));

    expect(toast.success).toHaveBeenCalledWith('Đã lưu tùy chọn cá nhân.');
    const saved = JSON.parse(localStorage.getItem('digitalent_user_preferences') ?? '{}');
    expect(saved).toMatchObject({ reviews: true, language: 'vi', focusMode: false });

    // Simulate QuotaExceededError / storage failure
    vi.mocked(toast.success).mockClear();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('QuotaExceededError');
    });

    fireEvent.click(screen.getByRole('button', { name: /Lưu cấu hình trải nghiệm/i }));
    expect(toast.error).toHaveBeenCalledWith(
      'Không thể lưu tùy chọn trên trình duyệt này. Vui lòng kiểm tra quyền lưu trữ.',
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});
