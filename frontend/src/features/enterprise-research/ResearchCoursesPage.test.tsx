import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import apiClient from '@/services/api-client';
import type { CatalogCourseDetail } from '@/services/platform-catalog.service';
import { ResearchCoursesPage } from './ResearchCoursesPage';
import type { ResearchCourseContent } from './research-api';

vi.mock('@/hooks/use-current-user', () => ({
  useCurrentUser: (selector: (state: { user: { id: string; roles: string[] } }) => unknown) =>
    selector({ user: { id: 'researcher', roles: ['RND'] } }),
}));

vi.mock('@/services/api-client', () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

// The course update strip has its own tests; here nothing waits for R&D.
vi.mock('@/hooks/use-course-updates', () => ({
  useCourseUpdates: () => ({ data: undefined }),
}));

afterEach(() => vi.clearAllMocks());

// R&D in charge of the company's courses and allowed to edit them.
const ACCESS = { enabled: true, purchased: true, inCharge: 'RND', researchers: 1, canView: true, canEdit: true, reason: null };
// The circulars the AI scans with: the company follows the default (schema v3.14).
const CIRCULARS = {
  items: [{ id: 'tt02', name: 'Thông tư 02/2025/TT-BGDĐT', title: 'Khung năng lực số', status: 'PUBLISHED', isDefault: true, issuedOn: '2025-01-24', effectiveOn: '2025-03-11', changeNote: null }],
  company: true, canChoose: true, chosenId: null, chosenUnavailable: false, defaultId: 'tt02', effectiveId: 'tt02',
};

const detail = (): CatalogCourseDetail => ({
  versionNo: 1, versionStatus: 'CURRENT', editable: true, courseId: 'basic-1', code: 'M1-F', codeEditable: false,
  changeKind: 'UNCHANGED', frameworkId: 'framework', frameworkName: 'Khung năng lực số', domainId: 'domain',
  domainName: 'Khai thác dữ liệu', level: 1, levelName: 'Cơ bản', title: 'Khai thác dữ liệu', outcome: '', price: 0,
  salesStatus: 'OPEN', final: { title: 'Bài cuối khóa', promptHtml: '<p>Lập báo cáo</p>', criteria: ['Đúng số liệu'] },
  modules: [{ moduleId: 'module-1', index: 0, title: 'Nguồn dữ liệu', quizTitle: 'Câu hỏi ôn tập', blocks: [], questions: [] }],
});

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><ResearchCoursesPage /></MemoryRouter>
    </QueryClientProvider>,
  );
}

function serve(problems: string[], access: Partial<typeof ACCESS> = {}) {
  const list = [{ courseId: 'basic-1', code: 'M1-F', tier: 1, title: 'Khai thác dữ liệu', modules: ['Nguồn dữ liệu'], draft: null, applied: null }];
  vi.mocked(apiClient.get).mockImplementation(async (path) => ({
    data: {
      data: path.endsWith('/content-ai/circulars') ? CIRCULARS : path.endsWith('/access') ? { ...ACCESS, ...access }
        : path.endsWith('/editor') ? { course: detail(), revision: 3, hasDraft: false, hasApplied: false, problems }
        : list,
    },
  }));
}

it('saves the information as a draft and applies the company version with one button', async () => {
  serve([]);
  vi.mocked(apiClient.put).mockImplementation(async (_path, content: ResearchCourseContent) => ({
    data: { data: { draft: content, applied: null } },
  }));
  vi.mocked(apiClient.post).mockResolvedValue({
    data: { data: { course: detail(), revision: 4, hasDraft: false, hasApplied: true, problems: [] } },
  });
  renderPage();

  await screen.findByRole('heading', { name: 'Khai thác dữ liệu' });
  await screen.findByText('Đang dùng bản chuẩn');
  // Only the information is typed here; practice and objective are optional.
  const content = { title: '', objective: 'Sử dụng dữ liệu mẫu của công ty', practice: '' };
  fireEvent.change(screen.getByRole('textbox', { name: 'Mục tiêu học tập của doanh nghiệp' }), { target: { value: content.objective } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
  await screen.findByText('Bản nháp chưa áp dụng');
  expect(apiClient.put).toHaveBeenCalledWith('/enterprise/rnd/courses/basic-1/draft', content);
  expect(screen.getAllByRole('button', { name: /Áp dụng cho doanh nghiệp/ })).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: /Áp dụng cho doanh nghiệp/ }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('radio', { name: /30 ngày/ })).toBeChecked();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Áp dụng' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/enterprise/rnd/courses/basic-1/apply', { revision: 3, info: content, graceDays: 30 }));
  await screen.findByText('Đang dùng bản doanh nghiệp');
  expect(screen.getByRole('button', { name: 'Gỡ bản doanh nghiệp' })).toBeInTheDocument();
});

it('lists what must be fixed before applying and opens the module to fix', async () => {
  serve(['Mô đun 1: cần ít nhất 2 câu hỏi ôn tập (đang có 0).']);
  renderPage();

  // The outline marks the module to fix once the editor is loaded.
  await screen.findByText(/0 khối · 0 câu hỏi · cần sửa/);
  fireEvent.click(screen.getByRole('button', { name: /Áp dụng cho doanh nghiệp/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Chưa áp dụng được' });
  expect(within(dialog).queryByRole('button', { name: 'Áp dụng' })).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: /Mô đun 1: cần ít nhất 2 câu hỏi/ }));
  expect(await screen.findByRole('heading', { name: 'Trợ lý soạn nội dung theo thông tư' })).toBeInTheDocument();
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('uses the shared module editor for adding, renaming and removing a module in the enterprise draft', async () => {
  const course: CatalogCourseDetail = {
    versionNo: 1, versionStatus: 'CURRENT', editable: true, courseId: 'basic-1', code: 'M1-F', codeEditable: false,
    changeKind: 'UNCHANGED', frameworkId: 'framework', frameworkName: 'Khung năng lực số', domainId: 'domain',
    domainName: 'Khai thác dữ liệu', level: 1, levelName: 'Cơ bản', title: 'Khóa Basic', outcome: '', price: 0,
    salesStatus: 'OPEN', final: { title: 'Bài cuối khóa', promptHtml: '', criteria: [] }, modules: [],
  };
  let revision = 0;
  vi.mocked(apiClient.get).mockImplementation(async (path) => ({
    data: { data: path.endsWith('/content-ai/circulars') ? CIRCULARS : path.endsWith('/access') ? ACCESS
      : path.endsWith('/editor') ? { course, revision, hasDraft: revision > 0, hasApplied: false, problems: [] }
      : [{ courseId: course.courseId, code: course.code, tier: 1, title: course.title, modules: [], draft: null, applied: null }] },
  }));
  vi.mocked(apiClient.put).mockImplementation(async (path, input: Pick<CatalogCourseDetail, 'modules' | 'final'>) => {
    expect(path).toBe('/enterprise/rnd/courses/basic-1/editor');
    Object.assign(course, { modules: input.modules, final: input.final });
    return { data: { data: { course: structuredClone(course), revision: ++revision, hasDraft: true, hasApplied: false, problems: [] } } };
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><ResearchCoursesPage /></MemoryRouter>
    </QueryClientProvider>,
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Thêm mô đun' }));
  const title = await screen.findByPlaceholderText('Nhập tên mô đun...');
  fireEvent.change(title, { target: { value: 'Quy trình nội bộ' } });
  fireEvent.blur(title);
  await screen.findByRole('button', { name: /Quy trình nội bộ/ });
  await waitFor(() => expect(course.modules[0]?.title).toBe('Quy trình nội bộ'));
  // The course list learns about the draft at once (no reload): it is marked and counted for "apply them all".
  expect(await screen.findByText(/Còn 1 khóa có bản nháp chưa áp dụng: Khóa Basic/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Khóa đang sửa/ }));
  expect(within(screen.getByRole('group', { name: /Chọn khóa học/ })).getByRole('button', { name: /Cơ bản\s*Khóa Basic\s*Bản nháp/ })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  // R&D gets the same AI help as the admin builder on its company draft.
  expect(screen.getByRole('heading', { name: 'Trợ lý soạn nội dung theo thông tư' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Kiểm tra theo Thông tư' })).toBeInTheDocument();
  // The company's circular, chosen for every course: R&D may change it.
  expect(await screen.findByLabelText('AI quét theo')).toHaveValue('');
  expect(screen.getByText('Áp dụng cho cả công ty')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Xóa mô đun', exact: true }));
  const confirmation = await screen.findByRole('dialog');
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Xác nhận xóa', exact: true }));
  await waitFor(() => expect(course.modules).toHaveLength(0));
});

it('lets R&D give employees the sign-language video of a lesson video instead of the original', async () => {
  const video = { assetId: 'video-1', kind: 'VIDEO' as const, fileName: 'bai-giang.mp4', contentType: 'video/mp4', sizeBytes: 1000, url: 'platform/assets/video-1/content' };
  const course = detail();
  course.modules[0]!.blocks = [{
    blockId: 'block-1', index: 0, type: 'VIDEO', bodyHtml: null, asset: video, caption: 'Video bài giảng', altText: null, items: [],
    videoVersion: null, signLanguage: { url: 'platform/assets/signed-1/content', mode: 'OVERLAY', signLanguage: 'VSL', region: 'VN', startsOn: false },
  }];
  let revision = 3;
  vi.mocked(apiClient.get).mockImplementation(async (path) => ({
    data: { data: path.endsWith('/content-ai/circulars') ? CIRCULARS : path.endsWith('/access') ? ACCESS
      : path.endsWith('/editor') ? { course, revision, hasDraft: false, hasApplied: false, problems: [] }
      : [{ courseId: 'basic-1', code: 'M1-F', tier: 1, title: 'Khai thác dữ liệu', modules: ['Nguồn dữ liệu'], draft: null, applied: null }] },
  }));
  vi.mocked(apiClient.put).mockImplementation(async (_path, input: Pick<CatalogCourseDetail, 'modules' | 'final'>) => {
    const block = input.modules[0]!.blocks[0]!;
    // The server keeps the choice and says again what the video has.
    Object.assign(course, { modules: input.modules });
    block.signLanguage = { ...block.signLanguage!, startsOn: block.videoVersion === 'SIGN_LANGUAGE' };
    return { data: { data: { course: structuredClone(course), revision: ++revision, hasDraft: true, hasApplied: false, problems: [] } } };
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/?s=0']}><ResearchCoursesPage /></MemoryRouter>
    </QueryClientProvider>,
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Sửa' }));
  const group = await screen.findByRole('group', { name: 'Nhân viên xem' });
  expect(within(group).getByRole('radio', { name: 'Video gốc' })).toBeChecked();
  // DigiTalent makes the sign-language video; the company only picks it (no platform editor, no platform API call).
  expect(screen.queryByText(/Đang tải video ngôn ngữ ký hiệu/)).toBeNull();
  expect(vi.mocked(apiClient.get).mock.calls.some(([path]) => String(path).includes('/platform/'))).toBe(false);

  fireEvent.click(within(group).getByRole('radio', { name: 'Video cho người khiếm thính' }));

  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/enterprise/rnd/courses/basic-1/editor', expect.objectContaining({
    revision: 3,
    modules: [expect.objectContaining({ blocks: [expect.objectContaining({ blockId: 'block-1', videoVersion: 'SIGN_LANGUAGE' })] })],
  })));
  expect(await within(screen.getByRole('group', { name: 'Nhân viên xem' })).findByRole('radio', { name: 'Video cho người khiếm thính' })).toBeChecked();
  // The preview plays what employees get first.
  expect(screen.getByRole('button', { name: /Ngôn ngữ ký hiệu: Bật/ })).toBeInTheDocument();
  expect(screen.getByLabelText('Video bài giảng có ngôn ngữ ký hiệu: Video bài giảng').getAttribute('src')).toContain('platform/assets/signed-1/content');
  expect(screen.getByText('Video cho người khiếm thính', { selector: '.pa-vv-pill' })).toBeInTheDocument();
});

it('stays locked until the company has bought a course; R&D asks the owner to buy one', async () => {
  serve([], {
    purchased: false, canView: false, canEdit: false,
    reason: 'Tùy chỉnh khóa học mở khi công ty đã mua ít nhất 1 khóa học. Các khóa Cơ bản miễn phí vẫn học bình thường.',
  });
  renderPage();

  expect(await screen.findByText(/mua ít nhất 1 khóa học/)).toBeInTheDocument();
  expect(screen.getByText('Nhờ chủ doanh nghiệp mua khóa học để mở phần này.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Mua khóa học/ })).toBeNull();
  expect(screen.queryByText('Không tải được dữ liệu R&D.')).toBeNull();
});

it('lets the owner of a company with R&D only view what R&D did', async () => {
  serve([], { inCharge: 'RND', researchers: 2, canEdit: false });
  renderPage();

  expect(await screen.findByText(/Công ty đã có R&D \(2 tài khoản\)/)).toBeInTheDocument();
  await screen.findByText('Đang dùng bản chuẩn');
  expect(screen.queryByRole('button', { name: /Áp dụng cho doanh nghiệp/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Lưu nháp' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Thêm mô đun' })).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Mục tiêu học tập của doanh nghiệp' })).toBeDisabled();
});

it('applies every edited course at once, asking only the change size and the time', async () => {
  const list = [
    { courseId: 'basic-1', code: 'M1-F', tier: 1, title: 'Khai thác dữ liệu', modules: ['Nguồn dữ liệu'], draft: null, applied: null },
    { courseId: 'basic-2', code: 'M2-F', tier: 1, title: 'Giao tiếp số', modules: ['Kênh'], draft: null, applied: null,
      hasContentDraft: true, editorRevision: 5, learnersInProgress: 1, learnersFinished: 0 },
  ];
  vi.mocked(apiClient.get).mockImplementation(async (path) => ({
    data: {
      data: path.endsWith('/content-ai/circulars') ? CIRCULARS : path.endsWith('/access') ? ACCESS
        : path.endsWith('/editor') ? { course: detail(), revision: 3, hasDraft: true, hasApplied: false, problems: [] }
        : list,
    },
  }));
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { applied: ['M1-F', 'M2-F'] } } });
  renderPage();

  expect(await screen.findByText(/Còn 1 khóa có bản nháp chưa áp dụng: Giao tiếp số/)).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: /Áp dụng cho doanh nghiệp/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Áp dụng cho doanh nghiệp?' });
  expect(dialog).toHaveTextContent('Áp dụng cùng lúc 2 khóa đã sửa: Khai thác dữ liệu, Giao tiếp số.');
  // The note about who learns what is gone; the choice speaks for itself (its question stays for screen readers).
  expect(dialog).not.toHaveTextContent('Người bắt đầu học từ giờ');
  expect(within(dialog).queryByRole('checkbox')).toBeNull();
  expect(within(dialog).queryByRole('radio', { name: /Nhỏ|Lớn/ })).toBeNull();
  expect(within(dialog).getByRole('radio', { name: /30 ngày/ })).toBeChecked();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Áp dụng' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/enterprise/rnd/apply', expect.objectContaining({
    courses: [expect.objectContaining({ courseId: 'basic-1', revision: 3 }), { courseId: 'basic-2', revision: 5 }],
    graceDays: 30,
  })));
});

function serveWaiting(access: Partial<typeof ACCESS> = {}) {
  // Just bought: nobody could start it yet.
  const course = { courseId: 'inter-1', code: 'M1-I', tier: 2, title: 'Phân tích dữ liệu', modules: ['Nguồn dữ liệu'], draft: null, applied: null,
    reviewPendingSince: '2026-12-07T08:00:00Z', learnersInProgress: 0, learnersFinished: 0 };
  vi.mocked(apiClient.get).mockImplementation(async (path) => ({
    data: {
      data: path.endsWith('/content-ai/circulars') ? CIRCULARS : path.endsWith('/access') ? { ...ACCESS, ...access }
        : path.endsWith('/editor') ? { course: { ...detail(), courseId: 'inter-1', code: 'M1-I', level: 2 }, revision: 1, hasDraft: false, hasApplied: false, problems: [] }
        : [course],
    },
  }));
}

it('lets R&D approve a course just bought with the standard content', async () => {
  serveWaiting();
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: true } });
  renderPage();

  expect(await screen.findByText(/1 khóa vừa mua chờ duyệt/)).toHaveTextContent('1 khóa vừa mua chờ duyệt: Phân tích dữ liệu.');
  expect(screen.getByText('Chờ duyệt')).toBeInTheDocument();
  // Not edited: approving is the only main action, no second button to press by mistake.
  expect(screen.queryByRole('button', { name: /Áp dụng cho doanh nghiệp/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt, dùng bản chuẩn' }));

  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/enterprise/rnd/courses/inter-1/review/approve'));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Duyệt, dùng bản chuẩn' })).toBeNull());
  expect(screen.queryByText(/vừa mua chờ duyệt/)).toBeNull();
});

it('opens on the course waiting for R&D and switches to the other one from the notice', async () => {
  const list = [
    { courseId: 'basic-1', code: 'M1-F', tier: 1, title: 'Khai thác dữ liệu', modules: ['Nguồn dữ liệu'], draft: null, applied: null },
    { courseId: 'inter-3', code: 'M3-I', tier: 2, title: 'Nội dung số', modules: ['Kịch bản'], draft: null, applied: null, reviewPendingSince: '2026-12-07T08:00:00Z' },
    { courseId: 'inter-4', code: 'M4-I', tier: 2, title: 'An toàn số', modules: ['Mật khẩu'], draft: null, applied: null, reviewPendingSince: '2026-12-07T08:00:00Z' },
  ];
  vi.mocked(apiClient.get).mockImplementation(async (path) => ({
    data: {
      data: path.endsWith('/content-ai/circulars') ? CIRCULARS : path.endsWith('/access') ? ACCESS
        : path.endsWith('/editor') ? { course: detail(), revision: 1, hasDraft: false, hasApplied: false, problems: [] }
        : list,
    },
  }));
  renderPage();

  expect(await screen.findByRole('heading', { name: 'Nội dung số' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Duyệt, dùng bản chuẩn' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'An toàn số' }));
  expect(await screen.findByRole('heading', { name: 'An toàn số' })).toBeInTheDocument();
});

it('picks a course from the tree of domains and levels, without course codes', async () => {
  const list = [
    { courseId: 'basic-1', code: 'M1-F', tier: 1, title: 'Tìm kiếm cơ bản', modules: ['Nguồn dữ liệu'], draft: null, applied: null },
    { courseId: 'inter-1', code: 'M1-I', tier: 2, title: 'Chiến lược tìm kiếm', modules: ['Nguồn'], draft: null, applied: null, reviewPendingSince: '2026-12-07T08:00:00Z' },
    { courseId: 'basic-4', code: 'M4-F', tier: 1, title: 'An toàn số cơ bản', modules: ['Mật khẩu'], draft: null, applied: null },
  ];
  vi.mocked(apiClient.get).mockImplementation(async (path) => ({
    data: {
      data: path.endsWith('/content-ai/circulars') ? CIRCULARS : path.endsWith('/access') ? ACCESS
        : path.endsWith('/editor') ? { course: detail(), revision: 1, hasDraft: false, hasApplied: false, problems: [] }
        : list,
    },
  }));
  renderPage();

  expect(await screen.findByRole('heading', { name: 'Chiến lược tìm kiếm' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Cách áp dụng nội dung cho nhân viên' })).toHaveTextContent('Duyệt, dùng bản chuẩn');
  const trigger = screen.getByRole('button', { name: /Khóa đang sửa/ });
  expect(trigger).toHaveTextContent('Khai thác dữ liệu và thông tin · Trung cấp');
  fireEvent.click(trigger);
  const tree = screen.getByRole('group', { name: /Chọn khóa học/ });
  expect(tree).not.toHaveTextContent(/M\d-[FIA]/);
  // The open course's domain is unfolded: its three levels, the one not bought locked.
  expect(within(tree).getByRole('button', { name: /Khai thác dữ liệu và thông tin/ })).toHaveAttribute('aria-expanded', 'true');
  expect(within(tree).getByRole('button', { name: /Trung cấp\s*Chiến lược tìm kiếm\s*Chờ duyệt/ })).toHaveAttribute('aria-current', 'true');
  expect(within(tree).getByText('Chưa mua')).toBeInTheDocument();

  fireEvent.click(within(tree).getByRole('button', { name: 'An toàn' }));
  fireEvent.click(within(tree).getByRole('button', { name: /Cơ bản\s*An toàn số cơ bản/ }));
  expect(await screen.findByRole('heading', { name: 'An toàn số cơ bản' })).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: /Chọn khóa học/ })).toBeNull();
});

it('turns the approve button into Apply once R&D edits a course waiting for review', async () => {
  serveWaiting();
  renderPage();

  expect(await screen.findByRole('button', { name: 'Duyệt, dùng bản chuẩn' })).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Mục tiêu học tập của doanh nghiệp' }), { target: { value: 'Áp dụng vào quy trình của công ty' } });

  expect(screen.queryByRole('button', { name: 'Duyệt, dùng bản chuẩn' })).toBeNull();
  expect(screen.getByRole('button', { name: /Áp dụng cho doanh nghiệp/ })).toBeInTheDocument();
  expect(screen.getByText('Chờ duyệt')).toBeInTheDocument();
});

it('applies an edited course just bought at once: nobody is half-way, so no time to choose', async () => {
  serveWaiting();
  vi.mocked(apiClient.post).mockResolvedValue({
    data: { data: { course: { ...detail(), courseId: 'inter-1', code: 'M1-I', level: 2 }, revision: 2, hasDraft: false, hasApplied: true, problems: [] } },
  });
  renderPage();

  await screen.findByRole('button', { name: 'Duyệt, dùng bản chuẩn' });
  const content = { title: '', objective: 'Áp dụng vào quy trình của công ty', practice: '' };
  fireEvent.change(screen.getByRole('textbox', { name: 'Mục tiêu học tập của doanh nghiệp' }), { target: { value: content.objective } });
  fireEvent.click(screen.getByRole('button', { name: /Áp dụng cho doanh nghiệp/ }));

  const dialog = await screen.findByRole('dialog', { name: 'Áp dụng cho doanh nghiệp?' });
  expect(dialog).toHaveTextContent('Khóa sẽ mở cho nhân viên với nội dung bạn vừa sửa.');
  expect(within(dialog).queryByRole('radio')).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Áp dụng' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/enterprise/rnd/courses/inter-1/apply', { revision: 1, info: content, graceDays: 0 }));
});

it('shows the owner of a company with R&D which bought courses wait, without the approve button', async () => {
  serveWaiting({ canEdit: false });
  renderPage();

  expect(await screen.findByText(/1 khóa vừa mua chờ duyệt/)).toHaveTextContent('bấm Mở ngay');
  expect(screen.queryByRole('button', { name: 'Duyệt, dùng bản chuẩn' })).toBeNull();
});

it('keeps the course being written open when another purchase starts waiting for review', async () => {
  const course = (courseId: string, code: string, title: string, reviewPendingSince: string | null) =>
    ({ courseId, code, tier: 1, title, modules: ['Nguồn dữ liệu'], draft: null, applied: null, reviewPendingSince });
  const open = course('basic-1', 'M1-F', 'Khai thác dữ liệu', null);
  const bought = course('paid-1', 'M2-I', 'Cộng tác trung cấp', '2026-12-23T00:00:00Z');
  let list = [open];
  serve([]);
  const base = vi.mocked(apiClient.get).getMockImplementation()!;
  vi.mocked(apiClient.get).mockImplementation(async (path, config) =>
    path.endsWith('/rnd/courses') ? { data: { data: list } } : base(path, config));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><ResearchCoursesPage /></MemoryRouter></QueryClientProvider>);
  await screen.findByRole('heading', { name: 'Khai thác dữ liệu' });
  const objective = () => screen.getByRole('textbox', { name: 'Mục tiêu học tập của doanh nghiệp' }) as HTMLTextAreaElement;
  fireEvent.change(objective(), { target: { value: 'Đang soạn dở' } });

  list = [bought, open];
  await client.refetchQueries();
  await waitFor(() => expect(screen.getAllByText(/Cộng tác trung cấp/).length).toBeGreaterThan(0));

  expect(objective().value).toBe('Đang soạn dở');
});

it('shows what R&D saves while the owner is watching, and never replaces what is being typed', async () => {
  const course = { courseId: 'basic-1', code: 'M1-F', tier: 1, title: 'Khai thác dữ liệu', modules: ['Nguồn dữ liệu'], draft: null as null | object, applied: null };
  let list = [course];
  serve([], { canEdit: false });
  const base = vi.mocked(apiClient.get).getMockImplementation()!;
  vi.mocked(apiClient.get).mockImplementation(async (path, config) =>
    path.endsWith('/rnd/courses') ? { data: { data: list } } : base(path, config));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><ResearchCoursesPage /></MemoryRouter></QueryClientProvider>);
  await screen.findByRole('heading', { name: 'Khai thác dữ liệu' });
  const objective = () => screen.getByRole('textbox', { name: 'Mục tiêu học tập của doanh nghiệp' }) as HTMLTextAreaElement;

  list = [{ ...course, draft: { title: '', objective: 'R&D vừa lưu mục tiêu này', practice: '' } }];
  await client.refetchQueries();
  await waitFor(() => expect(objective().value).toBe('R&D vừa lưu mục tiêu này'));

  fireEvent.change(objective(), { target: { value: 'Đang gõ' } });
  list = [{ ...course, draft: { title: '', objective: 'Bản lưu khác', practice: '' } }];
  await client.refetchQueries();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(objective().value).toBe('Đang gõ');
});

it('shows module edits to an owner who only watches', async () => {
  let title = 'Nguồn dữ liệu';
  serve([], { canEdit: false });
  const base = vi.mocked(apiClient.get).getMockImplementation()!;
  vi.mocked(apiClient.get).mockImplementation(async (path, config) => {
    if (!path.endsWith('/editor')) return base(path, config);
    const course = detail();
    course.modules[0]!.title = title;
    return { data: { data: { course, revision: 3, hasDraft: true, hasApplied: false, problems: [] } } };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/?s=0']}><ResearchCoursesPage /></MemoryRouter></QueryClientProvider>);
  await screen.findByDisplayValue('Nguồn dữ liệu');

  title = 'Nguồn dữ liệu của công ty';
  await client.refetchQueries();

  expect(await screen.findByDisplayValue('Nguồn dữ liệu của công ty')).toBeInTheDocument();
});

