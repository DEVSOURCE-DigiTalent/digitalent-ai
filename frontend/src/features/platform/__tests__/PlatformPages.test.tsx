import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useRoutes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { routes } from '@/app/router';
import { preloadLazyPages } from '@/app/routes/lazy-page';
import { useCurrentUser } from '@/hooks/use-current-user';
import { MOCK_EMAILS, signInAsMock } from '@/test/session';
import type {
  PlatformCourse,
  PlatformOrganization,
  PlatformOrganizationDetail,
  PlatformOverview,
  PlatformUserDetail,
} from '@/services/platform-admin.service';
import type {
  CatalogCourseDetail,
  CatalogCourseRow,
  CatalogVersionDetail,
  CatalogVersionsOutput,
  CatalogVersionSummary,
  FrameworkDetail,
  FrameworksOutput,
  FrameworkSummary,
} from '@/services/platform-catalog.service';

const service = vi.hoisted(() => ({
  getOverview: vi.fn(),
  getCourses: vi.fn(),
  getOrganizations: vi.fn(),
  getOrganization: vi.fn(),
  suspendOrganization: vi.fn(),
  restoreOrganization: vi.fn(),
  getUsers: vi.fn(),
  getUser: vi.fn(),
  lockUser: vi.fn(),
  unlockUser: vi.fn(),
  getCommerce: vi.fn(),
  getAuditLogs: vi.fn(),
}));

const catalog = vi.hoisted(() => ({
  getFrameworks: vi.fn(),
  getFramework: vi.fn(),
  saveFrameworkDraft: vi.fn(),
  publishFramework: vi.fn(),
  addFrameworkDomain: vi.fn(),
  updateDomain: vi.fn(),
  archiveDomain: vi.fn(),
  getVersions: vi.fn(),
  createDraft: vi.fn(),
  discardDraft: vi.fn(),
  getVersion: vi.fn(),
  getPublishCheck: vi.fn(),
  publishVersion: vi.fn(),
  updatePrices: vi.fn(),
  createCourse: vi.fn(),
  getCourse: vi.fn(),
  updateCourse: vi.fn(),
  removeCourse: vi.fn(),
  restoreCourse: vi.fn(),
  updateFinal: vi.fn(),
  addModule: vi.fn(),
  updateModule: vi.fn(),
  removeModule: vi.fn(),
  moveModule: vi.fn(),
  addBlock: vi.fn(),
  updateBlock: vi.fn(),
  removeBlock: vi.fn(),
  moveBlock: vi.fn(),
  addQuestion: vi.fn(),
  updateQuestion: vi.fn(),
  removeQuestion: vi.fn(),
  uploadAsset: vi.fn(),
}));

const refPosService = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@/services/platform-admin.service', () => ({ platformAdminService: service }));
vi.mock('@/services/platform-catalog.service', () => ({
  platformCatalogService: catalog,
  assetUrl: (asset: { url: string }) => `/api/v1/${asset.url}`,
}));
vi.mock('@/services/reference-position-levels.service', () => ({
  referencePositionLevelsService: refPosService,
}));
// The builder's AI bar lists the circulars it can scan with (schema v3.14): one default, nothing chosen.
vi.mock('@/services/content-ai.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/content-ai.service')>();
  return {
    ...actual,
    contentAiService: {
      ...actual.contentAiService,
      circulars: vi.fn().mockResolvedValue({
        items: [{ id: 'tt02', name: 'Thông tư 02/2025/TT-BGDĐT', title: 'Khung năng lực số', status: 'PUBLISHED', isDefault: true, issuedOn: null, effectiveOn: null, changeNote: null }],
        company: false, canChoose: true, chosenId: null, chosenUnavailable: false, defaultId: 'tt02', effectiveId: 'tt02',
      }),
    },
  };
});

function App() {
  return useRoutes(routes);
}

const organization: PlatformOrganization = {
  id: 'org-1',
  code: 'NORTHSTAR',
  name: 'Northstar Studio',
  status: 'ACTIVE',
  stage: 'TRIAL',
  ownerName: 'Lan Nguyễn',
  ownerEmail: 'owner@northstar.vn',
  departmentCount: 2,
  employeeCount: 6,
  managerCount: 2,
  userCount: 9,
  coursesPurchased: 0,
  revenue: 0,
  setupCompleted: true,
  createdAt: '2026-10-01T08:00:00Z',
  planCode: 'BUSINESS',
  planName: 'Gói Doanh nghiệp',
  planStatus: 'ACTIVE',
  planCycle: 'year',
  seatLimit: 50,
  planRenewsAt: '2027-10-01T08:00:00Z',
  coursesInUseByLevel: [3, 1, 0],
  participantCount: 4,
};

const LEVELS = ['Cơ bản', 'Trung cấp', 'Nâng cao'];

const course = (code: string, level: number): PlatformCourse => ({
  id: `c-${code}`,
  code,
  frameworkId: 'fw-1',
  frameworkName: 'Chuẩn năng lực số TT02',
  domainCode: 'TT02_D1',
  domainName: 'Khai thác dữ liệu và thông tin',
  level,
  levelName: LEVELS[level - 1]!,
  versionNo: 3,
  title: `Dữ liệu · ${LEVELS[level - 1]}`,
  outcome: 'Áp dụng dữ liệu và thông tin với minh chứng truy vết được.',
  price: level === 1 ? 0 : level === 2 ? 399000 : 699000,
  salesStatus: 'OPEN',
  isFree: level === 1,
  draftPrice: null,
  draftSalesStatus: null,
  publishedAt: '2026-10-01T08:00:00Z',
  moduleCount: 4,
  questionCount: 24,
  purchaseCount: 0,
  revenue: 0,
});

const overview: PlatformOverview = {
  organizationCount: 2,
  trialOrganizationCount: 1,
  paidOrganizationCount: 1,
  suspendedOrganizationCount: 0,
  conversionRate: 50,
  userCount: 12,
  employeeCount: 9,
  recentUsers7d: 3,
  recentEmployees7d: 2,
  lockedUserCount: 0,
  trialUserCount: 3,
  trialEndingSoonCount: 1,
  frameworkCount: 1,
  draftFrameworkCount: 0,
  frameworkHasDraft: false,
  domainCount: 6,
  currentVersionNo: 3,
  currentVersionPublishedAt: '2026-10-10T08:00:00Z',
  draftVersionNo: 4,
  draftNewCourseCount: 1,
  draftEditedCourseCount: 2,
  courseCount: 18,
  pausedCourseCount: 0,
  questionCount: 432,
  purchaseCount: 1,
  revenue: 1197000,
  recentOrganizations: [organization],
  recentActivity: [],
};

const frameworkSummary: FrameworkSummary = {
  id: 'fw-1',
  code: 'TT02_2025',
  name: 'Chuẩn năng lực số TT02',
  description: 'Sáu lĩnh vực năng lực số theo Thông tư 02/2025.',
  status: 'PUBLISHED',
  currentVersionNo: 1,
  domainCount: 6,
  courseCount: 18,
  coursesByLevel: [6, 6, 6],
  draftCourseCount: 19,
  hasDraft: false,
};

const frameworkDetail: FrameworkDetail = {
  ...frameworkSummary,
  currentCatalogVersionNo: 3,
  draftCatalogVersionNo: 4,
  domains: [
    {
      id: 'd-1',
      code: 'TT02_D1',
      name: 'Khai thác dữ liệu và thông tin',
      sortOrder: 1,
      publishedDescription: 'Tìm, đánh giá và quản lý dữ liệu.',
      draftDescription: 'Tìm, đánh giá và quản lý dữ liệu.',
      hasDraft: false,
      courses: [{ courseId: 'c-A1-F', code: 'A1-F', title: 'Dữ liệu · Cơ bản', level: 1, levelName: 'Cơ bản' }],
      draftNewCourses: [{ courseId: 'c-AI1-F', code: 'AI1-F', title: 'AI cho công việc', level: 1, levelName: 'Cơ bản' }],
    },
  ],
  releases: [],
};

const versionSummary = (versionNo: number, status: CatalogVersionSummary['status']): CatalogVersionSummary => ({
  versionNo,
  status,
  basedOnVersionNo: versionNo > 1 ? versionNo - 1 : null,
  releaseNote: null,
  createdAt: '2026-10-09T08:00:00Z',
  publishedAt: status === 'DRAFT' ? null : '2026-10-10T08:00:00Z',
  publishedByEmail: status === 'DRAFT' ? null : 'platform@digitalent.ai',
  courseCount: status === 'DRAFT' ? 19 : 18,
  frameworkCount: 1,
  newCount: status === 'DRAFT' ? 1 : 0,
  editedCount: 0,
});

const versions: CatalogVersionsOutput = {
  items: [versionSummary(4, 'DRAFT'), versionSummary(3, 'CURRENT'), versionSummary(2, 'RETIRED')],
  currentVersionNo: 3,
  draftVersionNo: 4,
};

const row = (code: string, level: number, changeKind: CatalogCourseRow['changeKind'] = 'UNCHANGED'): CatalogCourseRow => ({
  courseId: `c-${code}`,
  code,
  title: `Khóa ${code}`,
  frameworkId: 'fw-1',
  frameworkName: 'Chuẩn năng lực số TT02',
  domainId: 'd-1',
  domainName: 'Khai thác dữ liệu và thông tin',
  level,
  levelName: LEVELS[level - 1]!,
  moduleCount: 4,
  questionCount: 24,
  price: level === 1 ? 0 : 399000,
  salesStatus: 'OPEN',
  changeKind,
});

const versionDetail = (versionNo: number): CatalogVersionDetail => {
  const summary = versions.items.find((v) => v.versionNo === versionNo)!;
  return {
    version: summary,
    editable: summary.status === 'DRAFT',
    courses: summary.status === 'DRAFT' ? [row('A1-F', 1), row('A1-I', 2), row('AI1-F', 1, 'NEW')] : [row('A1-F', 1), row('A1-I', 2)],
  };
};

const courseDetail = (versionNo: number, overrides: Partial<CatalogCourseDetail> = {}): CatalogCourseDetail => ({
  versionNo,
  versionStatus: versionNo === 4 ? 'DRAFT' : 'CURRENT',
  editable: versionNo === 4,
  courseId: 'c-AI1-F',
  code: 'AI1-F',
  codeEditable: versionNo === 4,
  changeKind: versionNo === 4 ? 'NEW' : 'UNCHANGED',
  frameworkId: 'fw-1',
  frameworkName: 'Chuẩn năng lực số TT02',
  domainId: 'd-1',
  domainName: 'Khai thác dữ liệu và thông tin',
  level: 1,
  levelName: 'Cơ bản',
  title: 'AI cho công việc',
  outcome: '',
  price: 0,
  salesStatus: 'OPEN',
  final: { title: 'Bài cuối khóa', promptHtml: '', criteria: ['Đúng yêu cầu'] },
  modules: [{ moduleId: 'm-1', index: 0, title: 'Viết câu lệnh', quizTitle: 'Ôn tập', blocks: [], questions: [] }],
  ...overrides,
});

describe('Platform Admin console (v2)', () => {
  // Pages and layouts are lazy chunks; load them once so each test only waits for its own render.
  beforeAll(() => preloadLazyPages(), 120_000);
  let queryClient: QueryClient;

  beforeEach(() => {
    localStorage.clear();
    useCurrentUser.getState().clearUser();
    signInAsMock(MOCK_EMAILS.platform);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
    vi.clearAllMocks();
    service.getOverview.mockResolvedValue(overview);
    service.getCourses.mockResolvedValue([course('A1-F', 1), course('A1-I', 2), course('A1-A', 3)]);
    service.getCommerce.mockResolvedValue({
      courses: [course('A1-F', 1), course('A1-I', 2), course('A1-A', 3)],
      purchaseCount: 1,
      buyerCount: 1,
      revenue: 1197000,
      orders: {
        items: [
          {
            id: 'ord-1',
            organizationId: 'org-1',
            organizationName: 'Northstar Studio',
            courseCode: 'A1-I',
            courseTitle: 'Dữ liệu · Trung cấp',
            amount: 1197000,
            reason: null,
            createdByEmail: 'owner@northstar.vn',
            createdAt: '2026-10-12T08:00:00Z',
          },
        ],
        pageIndex: 1,
        pageSize: 100,
        totalItems: 1,
        totalPages: 1,
      },
    });
    catalog.getFrameworks.mockResolvedValue({ items: [frameworkSummary], currentCatalogVersionNo: 3, draftCatalogVersionNo: 4 } satisfies FrameworksOutput);
    catalog.getFramework.mockResolvedValue(frameworkDetail);
    catalog.getVersions.mockResolvedValue(versions);
    catalog.getVersion.mockImplementation(async (no: number) => versionDetail(no));
    refPosService.get.mockResolvedValue({
      data: {
        status: 200,
        message: 'OK',
        data: {
          version: 5,
          levels: {
            CEO: [3, 3, 2, 3, 3, 2],
            HR: [2, 3, 2, 3, 2, 1],
            MARKETING: [3, 3, 3, 2, 3, 3],
            SALES_CRM: [2, 3, 2, 2, 2, 1],
            ACCOUNTANT: [3, 2, 1, 3, 2, 1],
          },
        },
      },
    });
  });

  const renderAt = (path: string) =>
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it('PA-01 shows the version in use, the draft and what needs attention', async () => {
    renderAt('/platform/dashboard');

    expect(await screen.findByRole('heading', { level: 1, name: 'Toàn cảnh nền tảng hôm nay.' })).toBeInTheDocument();
    expect((await screen.findByText('Đang dùng')).nextElementSibling).toHaveTextContent('Phiên bản 3');
    expect(screen.getByText('1 khóa mới, 2 khóa đã sửa')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem bản nháp' })).toHaveAttribute('href', '/platform/versions/4');
    // four numbers with their trend: no revenue last month to compare with, trials of companies and of people
    expect(screen.getByText('Doanh thu tháng này')).toBeInTheDocument();
    expect(screen.getByText(/Tháng trước chưa có doanh thu/)).toBeInTheDocument();
    expect(screen.getByText('Khách trả tiền')).toBeInTheDocument();
    expect(screen.getByText('Người học hoạt động')).toBeInTheDocument();
    expect(screen.getByText('1 doanh nghiệp · 3 cá nhân')).toBeInTheDocument();
    expect(screen.getByText('1 cá nhân sắp hết hạn')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Doanh thu' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Hành trình dùng thử' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'Tình trạng hệ thống' })).not.toBeInTheDocument();
    // the status donut and the bottom queue are gone: what to act on is the strip at the top
    expect(screen.queryByRole('heading', { level: 2, name: 'Tổ chức theo trạng thái' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'Việc cần xử lý' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Nhật ký' }));
    expect(screen.getByText(/Chưa có thao tác quản trị nào được ghi nhận/)).toBeInTheDocument();
    const sidebar = screen.getByRole('complementary', { name: 'Điều hướng quản trị nền tảng' });
    expect(within(sidebar).getByRole('link', { name: /Phiên bản khóa học/ })).toHaveAttribute('href', '/platform/versions');
    expect(within(sidebar).getByRole('link', { name: /Giá và đơn hàng/ })).toHaveAttribute('href', '/platform/commerce');
  });

  it('PA-01 shows matched skeleton loading state while overview data is pending', async () => {
    service.getOverview.mockReturnValue(new Promise(() => {}));
    renderAt('/platform/dashboard');

    expect(await screen.findByRole('status', { name: 'Đang tải dữ liệu tổng quan nền tảng' })).toBeInTheDocument();
  });

  it('puts what to act on first and says how long the companies that bought have not learned', async () => {
    const twentyDaysAgo = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString();
    const buyer = { ...organization, coursesPurchased: 3, purchasedCoursesStarted: 0, revenue: 1197000, firstPurchaseAt: twentyDaysAgo };
    service.getOverview.mockResolvedValue({
      ...overview,
      suspendedOrganizationCount: 1,
      revenueThisMonth: 1500000, revenueLastMonth: 1000000, newPaidOrganizationsThisMonth: 1,
      organizationsWithNoPurchasedCourseStarted: [buyer], organizationsWithNoPurchasedCourseStartedCount: 1,
    });
    renderAt('/platform/dashboard');

    const actions = await screen.findByRole('region', { name: /Cần xử lý/ });
    expect(within(actions).getByRole('link', { name: /tổ chức đang tạm ngưng/ })).toHaveAttribute('href', '/platform/organizations?status=SUSPENDED');
    // not repeated in the strip: the card below says it
    expect(within(actions).queryByRole('link', { name: /đã mua khóa nhưng chưa học/ })).not.toBeInTheDocument();
    // revenue this month against the last one, new paying customers
    expect(screen.getByText('▲ 50%')).toBeInTheDocument();
    expect(screen.getByText('+1 mới tháng này')).toBeInTheDocument();

    // one list of top buyers only (the leaders card), the idle buyers beside it
    expect(screen.queryByRole('region', { name: 'Doanh nghiệp mua nhiều khóa nhất' })).not.toBeInTheDocument();
    const idle = screen.getByRole('region', { name: 'Đã mua, chưa học' });
    expect(within(idle).getByRole('link', { name: buyer.name })).toHaveAttribute('href', `/platform/organizations/${buyer.id}`);
    expect(within(idle).getByText('20 ngày chưa học')).toHaveAttribute('data-long');
    expect(idle).toHaveTextContent('3 khóa · 1.197.000');
    expect(within(idle).getByRole('link', { name: 'Xem toàn bộ doanh nghiệp chưa học' }))
      .toHaveAttribute('href', '/platform/organizations?purchasedNotStarted=true');

  });

  it('PA-02 shows skeleton loader while loading the competency framework', async () => {
    catalog.getFrameworks.mockReturnValue(new Promise(() => {}));
    catalog.getFramework.mockReturnValue(new Promise(() => {}));
    renderAt('/platform/frameworks');

    expect(await screen.findByRole('status', { name: 'Đang tải khung chuẩn năng lực số' })).toBeInTheDocument();
  });

  it('PA-02 shows the one framework with its domains and courses, without adding frameworks', async () => {
    renderAt('/platform/frameworks');

    expect(await screen.findByRole('heading', { level: 1, name: 'Chuẩn năng lực số TT02' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 3, name: 'Khai thác dữ liệu và thông tin' })).toBeInTheDocument();
    expect(screen.getByText('1 khóa trong phiên bản 3 · +1 khóa mới (nháp)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /AI1-F/ })).toHaveAttribute('href', '/platform/versions/4/courses/c-AI1-F');
    expect(screen.getByRole('button', { name: 'Thêm lĩnh vực' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Thêm khung/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sửa khung|Xóa khung/ })).not.toBeInTheDocument();
  });

  it('PA-02 adds and renames a domain', async () => {
    catalog.addFrameworkDomain.mockResolvedValue(frameworkDetail);
    catalog.updateDomain.mockResolvedValue(frameworkDetail);
    renderAt('/platform/frameworks');

    fireEvent.click(await screen.findByRole('button', { name: 'Thêm lĩnh vực' }));
    const addForm = screen.getByRole('form', { name: 'Thêm lĩnh vực' });
    fireEvent.change(within(addForm).getByLabelText('Tên lĩnh vực mới'), { target: { value: 'Dữ liệu khách hàng' } });
    fireEvent.click(within(addForm).getByRole('button', { name: 'Thêm lĩnh vực' }));
    await waitFor(() => expect(catalog.addFrameworkDomain).toHaveBeenCalledWith('fw-1', { name: 'Dữ liệu khách hàng', description: undefined }));

    fireEvent.click(screen.getByRole('button', { name: 'Sửa Khai thác dữ liệu và thông tin' }));
    const editForm = screen.getByRole('form', { name: 'Sửa Lĩnh vực 01' });
    const save = within(editForm).getByRole('button', { name: 'Lưu' });
    expect(save).toBeDisabled();
    fireEvent.change(within(editForm).getByLabelText('Tên lĩnh vực'), { target: { value: 'Dữ liệu và thông tin' } });
    fireEvent.change(within(editForm).getByLabelText(/Mô tả \(bản nháp\)/), { target: { value: 'Tìm, đánh giá và quản lý dữ liệu công việc.' } });
    fireEvent.click(save);

    await waitFor(() =>
      expect(catalog.updateDomain).toHaveBeenCalledWith('fw-1', 'd-1', {
        name: 'Dữ liệu và thông tin',
        description: 'Tìm, đánh giá và quản lý dữ liệu công việc.',
      }),
    );
  });

  it('PA-02 does not delete a domain that has courses', async () => {
    renderAt('/platform/frameworks');

    fireEvent.click(await screen.findByRole('button', { name: 'Xóa Khai thác dữ liệu và thông tin' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Lĩnh vực có 2 khóa học (gồm 1 khóa mới trong bản nháp phiên bản 3.1) nên không xóa được.');
    expect(screen.queryByRole('button', { name: 'Xóa lĩnh vực' })).not.toBeInTheDocument();
    expect(catalog.archiveDomain).not.toHaveBeenCalled();
  });

  it('PA-02 deletes a domain without courses', async () => {
    const empty = {
      id: 'd-2', code: 'TT02_2025_D7', name: 'Dữ liệu khách hàng', sortOrder: 7, publishedDescription: '', draftDescription: '',
      hasDraft: false, courses: [], draftNewCourses: [],
    };
    catalog.getFramework.mockResolvedValue({ ...frameworkDetail, domainCount: 2, domains: [...frameworkDetail.domains, empty] });
    catalog.archiveDomain.mockResolvedValue(frameworkDetail);
    renderAt('/platform/frameworks');

    fireEvent.click(await screen.findByRole('button', { name: 'Xóa Dữ liệu khách hàng' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Xóa lĩnh vực “Dữ liệu khách hàng”?');
    fireEvent.click(screen.getByRole('button', { name: 'Xóa lĩnh vực' }));

    await waitFor(() => expect(catalog.archiveDomain).toHaveBeenCalledWith('fw-1', 'd-2'));
  });

  it('redirects an old framework link to the framework page', async () => {
    renderAt('/platform/frameworks/fw-1');

    expect(await screen.findByRole('heading', { level: 1, name: 'Chuẩn năng lực số TT02' })).toBeInTheDocument();
  });

  it('PA-03 keeps the current anchor visible and opens the working draft by default', async () => {
    renderAt('/platform/versions');

    expect(await screen.findByText('Phiên bản 3')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Khóa học trong phiên bản 3.1' })).toBeInTheDocument();
    expect(screen.getByText('Sao chép từ phiên bản 3. 1 khóa mới, 0 khóa đã sửa.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Công bố phiên bản 3.1' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Sửa' })).toHaveLength(3);
  });

  it('PA-03 shows a course only priced anew apart from content changes, and PA-12 lists the new prices', async () => {
    const draft = { ...versionSummary(4, 'DRAFT'), newCount: 0, editedCount: 0, priceChangedCount: 1 };
    catalog.getVersions.mockResolvedValue({ ...versions, items: [draft, versionSummary(3, 'CURRENT')] });
    catalog.getVersion.mockImplementation(async (no: number) => ({
      version: no === 4 ? draft : versionSummary(3, 'CURRENT'),
      editable: no === 4,
      courses: [row('A1-F', 1), { ...row('A1-I', 2), price: 450000, priceChanged: no === 4, previousPrice: no === 4 ? 399000 : null }],
    }));
    catalog.getPublishCheck.mockResolvedValue({
      versionNo: 4, publishAsVersionNo: 4, basedOnVersionNo: 3, currentVersionNo: 3, canPublish: true, changedCount: 0, items: [],
      priceChanges: [{ courseId: 'c-A1-I', code: 'A1-I', title: 'Khóa A1-I', fromPrice: 399000, toPrice: 450000, fromSalesStatus: 'OPEN', toSalesStatus: 'OPEN' }],
    });
    renderAt('/platform/versions/4');

    expect(await screen.findByText('Sao chép từ phiên bản 3. 0 khóa mới, 0 khóa đã sửa, 1 khóa đổi giá.')).toBeInTheDocument();
    const priced = screen.getByText('A1-I').closest('tr')!;
    expect(within(priced).getByText('Đổi giá')).toBeInTheDocument();
    expect(within(priced).queryByText('Giữ nguyên')).not.toBeInTheDocument();
    expect(within(priced).getByLabelText(/Giá cũ/)).toBeInTheDocument();
    expect(within(screen.getByText('A1-F').closest('tr')!).getByText('Giữ nguyên')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Chỉ khóa đã thay đổi/));
    expect(screen.queryByText('A1-F')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Công bố phiên bản 3.1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Công bố phiên bản 3.1' });
    expect(await within(dialog).findByText('Đổi giá (1)')).toBeInTheDocument();
    expect(within(dialog).getByText(/người học không phải học lại/)).toBeInTheDocument();
    expect(within(dialog).getByText('Không có khóa nào được thêm hay sửa nội dung.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Công bố thành phiên bản 4' })).toBeEnabled();
  });

  it('PA-12 blocks publishing a draft while the publish check has blocking items', async () => {
    catalog.getPublishCheck.mockResolvedValue({
      versionNo: 4,
      canPublish: false,
      changedCount: 1,
      items: [{ level: 'BLOCK', courseId: 'c-AI1-F', courseCode: 'AI1-F', moduleId: 'm-1', message: 'Mô đun 1: chưa có nội dung.' }],
    });
    renderAt('/platform/versions/4');

    expect(await screen.findByRole('heading', { level: 2, name: 'Khóa học trong phiên bản 3.1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bỏ AI1-F khỏi bản nháp' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Công bố phiên bản 3.1' }));

    const dialog = await screen.findByRole('dialog', { name: 'Công bố phiên bản 3.1' });
    expect(await within(dialog).findByText(/Mô đun 1: chưa có nội dung./)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Công bố thành phiên bản 4' })).toBeDisabled();
    expect(catalog.publishVersion).not.toHaveBeenCalled();
  });

  it('PA-03 lists every open draft and deletes one after confirming', async () => {
    const twoDrafts: CatalogVersionsOutput = {
      items: [
        { ...versionSummary(5, 'DRAFT'), basedOnVersionNo: 3, releaseNote: 'Sửa lỗi chính tả' },
        versionSummary(4, 'DRAFT'),
        versionSummary(3, 'CURRENT'),
        versionSummary(2, 'RETIRED'),
      ],
      currentVersionNo: 3,
      draftVersionNo: 5,
      draftVersionNos: [5, 4],
    };
    const deleted = new Set<number>();
    catalog.getVersions.mockImplementation(async () => {
      if (!deleted.size) return twoDrafts;
      await new Promise((resolve) => setTimeout(resolve, 40)); // a real reload takes a moment: the page re-renders meanwhile
      return { ...versions, draftVersionNos: [4] };
    });
    catalog.getVersion.mockImplementation(async (no: number) => {
      // Like the server: a deleted draft is gone (404), so a refetch of the page being left fails.
      if (deleted.has(no)) throw new Error(`Không tìm thấy phiên bản v${no}`);
      const summary = twoDrafts.items.find((v) => v.versionNo === no)!;
      return { version: summary, editable: summary.status === 'DRAFT', courses: [row('A1-F', 1), row('AI1-F', 1, 'NEW')] };
    });
    catalog.discardDraft.mockImplementation(async (no: number) => {
      deleted.add(no);
      return { ...versions, draftVersionNos: [4] };
    });
    renderAt('/platform/versions/5');

    expect(await screen.findByRole('heading', { level: 2, name: 'Khóa học trong phiên bản 3.2' })).toBeInTheDocument();
    const list = screen.getByRole('navigation', { name: 'Các phiên bản' });
    expect(within(list).getByText('Bản nháp (2)')).toBeInTheDocument();
    expect(within(list).getByText('Phiên bản 3.1')).toBeInTheDocument();
    expect(screen.getAllByText('“Sửa lỗi chính tả”').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Tạo bản nháp mới' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xóa phiên bản 3.2' }));
    const dialog = await screen.findByRole('dialog', { name: 'Xóa phiên bản 3.2?' });
    expect(within(dialog).getByText(/1 khóa mới, 0 khóa đã sửa/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Giữ bản nháp' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(catalog.discardDraft).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Xóa phiên bản 3.2' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Xóa phiên bản 3.2' }));
    await waitFor(() => expect(catalog.discardDraft).toHaveBeenCalledWith(5));
    expect(await screen.findByRole('heading', { level: 2, name: 'Khóa học trong phiên bản 3' })).toBeInTheDocument();
  });

  it('PA-03 creates another draft while one is open, with a note', async () => {
    catalog.createDraft.mockResolvedValue({ ...versionDetail(4), version: { ...versionSummary(5, 'DRAFT'), basedOnVersionNo: 3 } });
    catalog.getVersion.mockImplementation(async (no: number) =>
      no === 5 ? { ...versionDetail(4), version: { ...versionSummary(5, 'DRAFT'), basedOnVersionNo: 3 } } : versionDetail(no),
    );
    renderAt('/platform/versions/4');

    fireEvent.click(await screen.findByRole('button', { name: 'Tạo bản nháp mới' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tạo bản nháp mới' });
    expect(within(dialog).getByText(/Đang mở 1 bản nháp: phiên bản 3.1/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Sửa lỗi gấp M1-F' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo phiên bản 3.2' }));

    await waitFor(() => expect(catalog.createDraft).toHaveBeenCalledWith('Sửa lỗi gấp M1-F'));
    expect(await screen.findByRole('heading', { level: 2, name: 'Khóa học trong phiên bản 3.2' })).toBeInTheDocument();
  });

  it('PA-12 tells how a draft copied from an older version is merged when published', async () => {
    catalog.getPublishCheck.mockResolvedValue({
      versionNo: 4,
      publishAsVersionNo: 6,
      basedOnVersionNo: 2,
      currentVersionNo: 3,
      fromCurrent: [{ courseId: 'c-A1-I', code: 'A1-I', title: 'Khóa A1-I' }],
      conflicts: [{ courseId: 'c-A1-F', code: 'A1-F', title: 'Khóa A1-F' }],
      canPublish: true,
      changedCount: 2,
      items: [],
    });
    let published = false;
    catalog.publishVersion.mockImplementation(async () => {
      published = true;
      return { ...versionDetail(3), version: { ...versionSummary(6, 'CURRENT') } };
    });
    catalog.getVersions.mockImplementation(async () => {
      if (!published) {
        return {
          ...versions,
          items: [{ ...versionSummary(4, 'DRAFT'), basedOnVersionNo: 2 }, versionSummary(3, 'CURRENT'), versionSummary(2, 'RETIRED')],
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 40)); // a real reload takes a moment: the page re-renders meanwhile
      return { items: [versionSummary(6, 'CURRENT'), versionSummary(3, 'RETIRED'), versionSummary(2, 'RETIRED')], currentVersionNo: 6 };
    });
    catalog.getVersion.mockImplementation(async (no: number) => {
      // Published as v6, the draft no longer exists as v4 (404 like the server).
      if (no === 4 && published) throw new Error('Không tìm thấy phiên bản v4');
      if (no === 4) return { ...versionDetail(4), version: { ...versionSummary(4, 'DRAFT'), basedOnVersionNo: 2 } };
      if (no === 6) return { ...versionDetail(3), version: versionSummary(6, 'CURRENT') };
      return versionDetail(3);
    });
    renderAt('/platform/versions/4');

    expect(await screen.findByText('Phiên bản 3 đã được công bố sau khi tạo bản nháp này.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Công bố phiên bản 2.2' }));
    const dialog = await screen.findByRole('dialog', { name: 'Công bố phiên bản 2.2' });
    expect(await within(dialog).findByRole('button', { name: 'Công bố thành phiên bản 6' })).toBeInTheDocument();
    expect(within(dialog).getByText('A1-I')).toBeInTheDocument();
    expect(within(dialog).getByText(/1 khóa đã sửa ở cả hai bản/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Công bố thành phiên bản 6' }));
    await waitFor(() => expect(catalog.publishVersion).toHaveBeenCalledWith(4, undefined, false));
    expect(await screen.findByRole('heading', { level: 2, name: 'Khóa học trong phiên bản 6' })).toBeInTheDocument();
  });

  it('PA-04 undoes and redoes an edit of a draft course', async () => {
    const before = courseDetail(4, { contentStamp: 's-0' });
    const renamed = courseDetail(4, {
      contentStamp: 's-1',
      modules: [{ ...before.modules[0]!, title: 'Viết câu lệnh tốt' }],
    });
    catalog.getCourse.mockResolvedValue(before);
    catalog.updateModule.mockResolvedValue(renamed);
    catalog.restoreCourse.mockImplementation(async (_v: number, _c: string, body: { course: { modules: { title: string }[] } }) =>
      body.course.modules[0]!.title === 'Viết câu lệnh' ? courseDetail(4, { contentStamp: 's-0' }) : { ...renamed, contentStamp: 's-2' },
    );
    renderAt('/platform/versions/4/courses/c-AI1-F?s=0');

    const name = await screen.findByRole('textbox', { name: /Tên mô đun/ });
    expect(screen.getByRole('button', { name: 'Hoàn tác' })).toBeDisabled();
    fireEvent.change(name, { target: { value: 'Viết câu lệnh tốt' } });
    fireEvent.blur(name);
    await waitFor(() => expect(catalog.updateModule).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole('button', { name: 'Hoàn tác: Đổi tên mô đun 01' }));
    await waitFor(() => expect(catalog.restoreCourse).toHaveBeenCalledTimes(1));
    const [versionNo, courseId, body] = catalog.restoreCourse.mock.calls[0]!;
    expect([versionNo, courseId]).toEqual([4, 'c-AI1-F']);
    expect(body).toMatchObject({ expectedStamp: 's-1', course: { modules: [{ moduleId: 'm-1', title: 'Viết câu lệnh' }] } });
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Tên mô đun/ })).toHaveValue('Viết câu lệnh'));

    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    await waitFor(() => expect(catalog.restoreCourse).toHaveBeenCalledTimes(2));
    expect(catalog.restoreCourse.mock.calls[1]![2]).toMatchObject({ expectedStamp: 's-0', course: { modules: [{ title: 'Viết câu lệnh tốt' }] } });
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Tên mô đun/ })).toHaveValue('Viết câu lệnh tốt'));
  });

  it('PA-04 adds a content block with the "+" of an empty module', async () => {
    catalog.getCourse.mockResolvedValue(courseDetail(4));
    catalog.addBlock.mockResolvedValue(
      courseDetail(4, {
        modules: [
          {
            moduleId: 'm-1',
            index: 0,
            title: 'Viết câu lệnh',
            quizTitle: 'Ôn tập',
            blocks: [{ blockId: 'b-1', index: 0, type: 'IMAGE', bodyHtml: null, asset: null, caption: null, altText: null, items: [] }],
            questions: [],
          },
        ],
      }),
    );
    renderAt('/platform/versions/4/courses/c-AI1-F?s=0');

    expect(await screen.findByRole('textbox', { name: /Tên mô đun/ })).toHaveValue('Viết câu lệnh');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm khối đầu tiên' }));
    const menu = screen.getByRole('group', { name: 'Chọn loại khối' });
    expect(within(menu).getAllByRole('button').map((b) => b.querySelector('strong')?.textContent)).toEqual(['Chữ', 'Slide', 'Ảnh', 'Video', 'PDF']);
    fireEvent.click(within(menu).getByRole('button', { name: /Ảnh/ }));

    await waitFor(() => expect(catalog.addBlock).toHaveBeenCalledWith(4, 'c-AI1-F', 'm-1', 'IMAGE', 0));
    expect(await screen.findByRole('button', { name: /Chọn ảnh từ máy/ })).toBeInTheDocument();
  });

  it('PA-04 keeps Basic courses free and a published version read-only', async () => {
    catalog.getCourse.mockImplementation(async (no: number) => courseDetail(no));
    renderAt('/platform/versions/3/courses/c-AI1-F');

    expect(await screen.findByText(/Bản công bố chính thức phiên bản 3 \(chế độ chỉ xem\)/)).toBeInTheDocument();
    expect(screen.getAllByText('Miễn phí').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Thêm mô đun' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Chuyển sang phiên bản 3.1' }));

    expect(await screen.findByText('Khối và mô đun tự lưu')).toBeInTheDocument();
    expect(catalog.getCourse).toHaveBeenLastCalledWith(4, 'c-AI1-F');
    expect(screen.getByLabelText(/Giá khóa cho cả doanh nghiệp/)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Thêm mô đun' })).toBeInTheDocument();
  });

  it('PA-06 lists the courses the organization bought and suspends it with a reason', async () => {
    const detail: PlatformOrganizationDetail = {
      organization: { ...organization, stage: 'PAID', coursesPurchased: 1 },
      departments: [],
      people: [],
      purchasedCourses: [{ courseCode: 'M1-I', courseTitle: 'Dữ liệu · Trung cấp', levelName: 'Trung cấp', purchasedAt: '2026-10-12T08:00:00Z' }],
      orders: [{
        id: 'ord-1', organizationId: 'org-1', organizationName: 'Northstar Studio', courseCode: 'A1-I', courseTitle: 'Dữ liệu · Trung cấp',
        amount: 399000, reason: null, createdByEmail: 'owner@northstar.vn', createdAt: '2026-10-12T08:00:00Z',
      }],
      coursesInUse: [{ courseCode: 'M1-F', courseTitle: 'Dữ liệu · Cơ bản', level: 1, levelName: 'Cơ bản', participants: 4, completed: 2 }],
    };
    service.getOrganization.mockResolvedValue(detail);
    service.suspendOrganization.mockResolvedValue({ ...detail, organization: { ...detail.organization, status: 'SUSPENDED' } });
    renderAt('/platform/organizations/org-1');

    expect((await screen.findAllByText('Northstar Studio')).length).toBeGreaterThan(0);
    expect(screen.getByText('Mọi nhân viên đều học được')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Khóa đã mua/ }));
    expect(await screen.findByText('M1-I · Trung cấp')).toBeInTheDocument();
    // The order of the historical A-code is shown under the current M-code, priced once.
    expect(screen.getByText('399.000 ₫')).toBeInTheDocument();
    expect(screen.queryByText(/tặng/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Hỗ trợ/ }));
    expect(screen.queryByRole('option', { name: /Mở khóa/ })).not.toBeInTheDocument();
    const submit = screen.getByRole('button', { name: /Tạm ngưng tổ chức/ });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Lý do'), { target: { value: 'Khách hàng yêu cầu tạm dừng' } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    await waitFor(() => expect(service.suspendOrganization).toHaveBeenCalledWith('org-1', 'Khách hàng yêu cầu tạm dừng'));
  });

  it('PA-08 locks an employee account with a reason', async () => {
    const detail: PlatformUserDetail = {
      user: {
        id: 'u-1',
        email: 'mia@northstar.vn',
        displayName: 'Mia Trần',
        role: 'EMPLOYEE',
        roles: ['EMPLOYEE'],
        organizationId: 'org-1',
        organizationName: 'Northstar Studio',
        departmentName: 'Kế toán',
        positionName: 'Kế toán viên',
        status: 'ACTIVE',
        isManuallyLocked: false,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: '2026-10-01T08:00:00Z',
        planCode: null,
        trialState: null,
        trialStartedAt: null,
        trialEndsAt: null,
      },
      organizationStatus: 'ACTIVE',
      supportHistory: [],
    };
    service.getUser.mockResolvedValue(detail);
    service.lockUser.mockResolvedValue({ ...detail, user: { ...detail.user, status: 'LOCKED', isManuallyLocked: true } });
    renderAt('/platform/users/u-1');

    expect(await screen.findByRole('heading', { level: 1, name: 'Mia Trần' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Bảo mật' }));
    fireEvent.change(screen.getByLabelText('Lý do'), { target: { value: 'Tài khoản bị chia sẻ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Khóa tài khoản' }));

    await waitFor(() => expect(service.lockUser).toHaveBeenCalledWith('u-1', 'Tài khoản bị chia sẻ'));
  });

  it('PA-05 lists the plan, the courses in use by level and who takes part', async () => {
    service.getOrganizations.mockResolvedValue({ items: [organization], pageIndex: 1, pageSize: 20, totalItems: 1, totalPages: 1 });
    renderAt('/platform/organizations');

    expect(await screen.findByRole('heading', { level: 1, name: 'Doanh nghiệp đang dùng nền tảng.' })).toBeInTheDocument();
    const row = (await screen.findByText('Northstar Studio')).closest('tr')!;
    expect(within(row).getByText('Đang dùng thử')).toBeInTheDocument();
    expect(within(row).getByText('Chưa mua')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tạm ngưng/ }));
    await waitFor(() => expect(service.getOrganizations).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'SUSPENDED' })));
  });

  it('PA-07 follows personal trials', async () => {
    const soon = new Date(Date.now() + 36 * 3600 * 1000).toISOString();
    service.getUsers.mockResolvedValue({
      items: [
        {
          id: 'u-9', email: 'trial@gmail.com', displayName: 'Học viên thử', role: 'LEARNER', roles: [], organizationId: null, organizationName: null,
          departmentName: null, positionName: null, status: 'ACTIVE', isManuallyLocked: false, lockedUntil: null, lastLoginAt: null,
          createdAt: '2026-10-10T08:00:00Z', planCode: 'IND_PLUS', trialState: 'ACTIVE', trialStartedAt: '2026-10-10T08:00:00Z', trialEndsAt: soon,
        },
      ],
      pageIndex: 1, pageSize: 20, totalItems: 1, totalPages: 1,
      trials: { active: 3, endingSoon: 1, ended: 2 },
    });
    renderAt('/platform/users');

    expect(await screen.findByText('Học viên thử')).toBeInTheDocument();
    expect(screen.getByText('1 sắp hết hạn')).toBeInTheDocument();
    expect(service.getUsers).toHaveBeenCalledWith(expect.objectContaining({ pageIndex: 1 }));
  });

  it('PA-09 saves draft prices without touching the price in use', async () => {
    service.getCommerce.mockResolvedValue({
      courses: [course('A1-F', 1), course('A1-I', 2)].map((c) => ({ ...c, draftPrice: c.price, draftSalesStatus: 'OPEN' })),
      purchaseCount: 1, buyerCount: 1, revenue: 1197000,
      orders: { items: [], pageIndex: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
    });
    catalog.updatePrices.mockResolvedValue(versionDetail(4));
    renderAt('/platform/commerce');

    const input = await screen.findByRole('spinbutton', { name: 'Giá bản nháp của A1-I' });
    expect(screen.queryByRole('spinbutton', { name: 'Giá bản nháp của A1-F' })).not.toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Lưu vào phiên bản 3.1' });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: '520000' } });
    // Pausing the sale of one course is hidden (levels are learnt in order); the status is sent back unchanged.
    expect(screen.queryByRole('combobox', { name: 'Trạng thái bán của A1-I' })).not.toBeInTheDocument();
    fireEvent.click(save);

    await waitFor(() => expect(catalog.updatePrices).toHaveBeenCalledWith(4, [{ courseId: 'c-A1-I', price: 520000, salesStatus: 'OPEN' }]));
  });

  it('PA-09 edits the prices of the draft picked when several are open', async () => {
    const second = { ...versionSummary(5, 'DRAFT'), basedOnVersionNo: 3 };
    const first = { ...versionSummary(4, 'DRAFT'), basedOnVersionNo: 3 };
    catalog.getVersions.mockResolvedValue({
      items: [second, first, versionSummary(3, 'CURRENT')],
      currentVersionNo: 3, draftVersionNo: 5, draftVersionNos: [5, 4],
    });
    catalog.getVersion.mockImplementation(async (no: number) => ({
      version: no === 5 ? second : first,
      editable: true,
      courses: [row('A1-F', 1), { ...row('A1-I', 2), price: no === 5 ? 450000 : 399000 }],
    }));
    catalog.updatePrices.mockResolvedValue(versionDetail(4));
    renderAt('/platform/commerce');

    // The newest draft first, with its own prices (not the ones the commerce list carries).
    const picker = await screen.findByRole('combobox', { name: /Sửa giá trong/ });
    expect(picker).toHaveDisplayValue('Phiên bản 3.2');
    expect(await screen.findByRole('spinbutton', { name: 'Giá bản nháp của A1-I' })).toHaveValue(450000);

    fireEvent.change(picker, { target: { value: '4' } });
    expect(await screen.findByRole('button', { name: 'Lưu vào phiên bản 3.1' })).toBeDisabled();
    const input = screen.getByRole('spinbutton', { name: 'Giá bản nháp của A1-I' });
    expect(input).toHaveValue(399000);
    // A paid course costs at least 1 000 ₫: under it nothing is saved and the bar says why.
    fireEvent.change(input, { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Lưu vào phiên bản 3.1' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Khóa Trung cấp và Nâng cao cần có giá từ 1.000 ₫ trở lên.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(input, { target: { value: '420000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu vào phiên bản 3.1' }));

    await waitFor(() => expect(catalog.updatePrices).toHaveBeenCalledWith(4, [{ courseId: 'c-A1-I', price: 420000, salesStatus: 'OPEN' }]));
  });

  it('SHR-01 is the Platform Admin profile, opened from the header', async () => {
    renderAt('/platform/account');
    const name = useCurrentUser.getState().user!.fullName;

    expect(await screen.findByRole('heading', { level: 1, name: 'Hồ sơ của tôi' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    // Chỉ hiện việc có thật: các mục dẫn sang trang làm việc đó, không còn số liệu trùng Tổng quan hay lời hứa bảo mật.
    expect(screen.getByRole('heading', { level: 3, name: 'Việc bạn làm được' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Đặt giá cho từng khóa/ })).toHaveAttribute('href', '/platform/commerce');
    expect(screen.getByRole('heading', { level: 3, name: 'Hiển thị' })).toBeInTheDocument();
    expect(screen.queryByText(/Thông tư 02/)).not.toBeInTheDocument();
    expect(screen.queryByText(/bất biến/)).not.toBeInTheDocument();

    // The header menu leads back to this page and signs out.
    fireEvent.click(screen.getByRole('button', { name: `Menu người dùng: ${name}` }));
    expect(screen.getByRole('link', { name: 'Hồ sơ quản trị viên' })).toHaveAttribute('href', '/platform/account');
    expect(screen.getAllByRole('button', { name: 'Đăng xuất hệ thống' }).length).toBeGreaterThanOrEqual(1);
  });

  it('redirects the retired curriculum editor to the catalog versions', async () => {
    renderAt('/platform/curriculum/A1-F');

    expect(await screen.findByRole('heading', { level: 1, name: 'Mỗi lần thêm hoặc sửa khóa là một phiên bản.' })).toBeInTheDocument();
  });

  it('PA-13 shows skeleton loader while reference position levels are pending', async () => {
    refPosService.get.mockReturnValue(new Promise(() => {}));
    renderAt('/platform/reference-positions');

    expect(await screen.findByRole('status', { name: 'Đang tải mẫu vị trí chuẩn' })).toBeInTheDocument();
  });

  it('PA-13 renders enterprise reference positions matrix with 2 KPI cards without regulatory text', async () => {
    renderAt('/platform/reference-positions');

    expect(await screen.findByRole('heading', { level: 1, name: 'Vị trí tham chiếu' })).toBeInTheDocument();
    expect(await screen.findByText('Vị trí')).toBeInTheDocument();
    expect(screen.getByText('Trạng thái')).toBeInTheDocument();
    expect(screen.queryByText(/Thông tư 02/i)).not.toBeInTheDocument();
  });
});
