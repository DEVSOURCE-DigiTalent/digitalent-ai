import { isRefreshBlocked } from '@/lib/realtime/blockers';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useCurrentUser } from '@/hooks/use-current-user';
import { ROLES } from '@/lib/roles';
import {
  pulseService,
  type PulseCourseSummary,
  type PulseModuleDetail,
  type PulseModuleQuiz,
  type PulseQuizResult,
  type PulseQuizReview,
} from '@/services/pulse.service';
import { PulseModulePage } from '../pages/PulseModulePage';
import { PULSE_PATHS } from '../lib/paths';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const ok = <T,>(data: T) => ({ data: { success: true, message: 'Success', data } }) as never;

const course: PulseCourseSummary = {
  courseId: 'course-1',
  code: 'M6-F',
  title: 'Ứng dụng AI cơ bản',
  categoryId: 'cat-6',
  domainNumber: 6,
  domainName: 'Ứng dụng trí tuệ nhân tạo',
  tier: 1,
  zone: 'PATH',
  inPath: true,
  access: 'FREE_FULL',
  canWork: true,
  slotStatus: 'IN_PROGRESS',
  finalStatus: 'LEARNING',
  preStatus: 'NOT_YET',
  canStartPreAssessment: false,
  canStartFinal: false,
  approved: false,
  enrollmentId: 'enr-1',
  enrollmentStatus: 'IN_PROGRESS',
  moduleCount: 3,
  modulesPassed: 0,
  progressPercent: 0,
  finalAttempts: 0,
  modules: [],
};

const slides = [
  { lessonId: 'l-1', title: 'Lý thuyết nền tảng', lessonType: 'VIDEO', contentBody: 'Nội dung trang một', estimatedMinutes: 5 },
  { lessonId: 'l-2', title: 'Tình huống thực tế', lessonType: 'CASE_STUDY', contentBody: 'Nội dung trang hai', estimatedMinutes: 5 },
  { lessonId: 'l-3', title: 'Thực hành có hướng dẫn', lessonType: 'GUIDED_PRACTICE', contentBody: 'Nội dung trang ba', estimatedMinutes: 5 },
];

const quiz = (attemptNo: number, ids: string[]): PulseModuleQuiz => ({
  assessmentId: 'qz-1',
  attemptNo,
  questions: ids.map((id) => ({
    questionId: id,
    content: `Câu hỏi ${id}`,
    options: [
      { optionId: `${id}-a`, content: `Phương án A của ${id}` },
      { optionId: `${id}-b`, content: `Phương án B của ${id}` },
    ],
  })),
});

const review = (lessonId: string, index: number, done: boolean): PulseQuizReview => ({
  attemptNo: 1,
  failedAt: '2026-10-15T08:00:00Z',
  done,
  pages: [{ lessonId, index, title: slides[index]!.title, done }],
});

const lastQuiz = { score: 1, total: 2, passed: false, at: '2026-10-15T08:00:00Z' };

const detail = (overrides: Partial<PulseModuleDetail> = {}): PulseModuleDetail => ({
  course,
  module: { moduleId: 'mod-1', index: 0, title: 'Hiểu biết về AI', description: null, estimatedMinutes: 15 },
  modules: [{ moduleId: 'mod-1', index: 0, title: 'Hiểu biết về AI', passed: false, viewable: true }],
  sample: false,
  slides,
  viewed: true,
  quizPassed: false,
  lastQuiz: null,
  quiz: quiz(1, ['q1', 'q2']),
  review: null,
  quizBlockReason: null,
  nextModuleId: null,
  allModulesPassed: false,
  ...overrides,
});

const reviewing = (lessonId = 'l-2', index = 1) =>
  detail({ quiz: null, review: review(lessonId, index, false), quizBlockReason: 'REVIEW_REQUIRED', lastQuiz });

function renderModule() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[PULSE_PATHS.module('course-1', 'mod-1')]}>
        <Routes>
          <Route path="/enterprise/me/courses/:courseId/modules/:moduleId" element={<PulseModulePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const answerAll = (ids: string[]) => {
  for (const id of ids) fireEvent.click(screen.getByLabelText(new RegExp(`Phương án A của ${id}`)));
};

beforeEach(() => {
  vi.restoreAllMocks();
  useCurrentUser.setState({
    user: { id: 'user-1', email: 'employee@digitalent.ai', fullName: 'Nguyễn An', roles: [ROLES.EMPLOYEE], permissions: [], workspace: 'enterprise' },
    isAuthenticated: true,
  });
  vi.spyOn(pulseService, 'getOverview').mockResolvedValue(ok({ person: { positionName: 'Kế toán' } }));
  vi.spyOn(pulseService, 'markModuleViewed').mockResolvedValue(ok({ enrollmentId: 'enr-1', viewed: true, modulePassed: false }));
});

describe('Câu hỏi ôn tập mô đun (§9.2)', () => {
  it('shows all continuous lesson artwork, tracks module view and toggles focus mode', async () => {
    vi.spyOn(pulseService, 'getModule').mockResolvedValue(ok(detail({
      course: { ...course, code: 'A1-F' }, viewed: false,
      slides: [
        { ...slides[0]!, title: 'Biết mình cần tìm gì', media: [{ kind: 'IMAGE', url: '/stored/m1-i-m01.png', alt: 'Minh họa bài một' }] },
        { ...slides[1]!, title: 'Từ khóa thay cho câu hỏi dài', media: [{ kind: 'IMAGE', url: '/stored/m1-f-m01-s02.png', alt: 'Minh họa bài hai' }] },
      ],
    })));
    renderModule();
    const images = await screen.findAllByRole('img');
    expect(images.map((img) => img.getAttribute('src'))).toEqual([
      expect.stringContaining('m1-i-m01.png'),
      expect.stringContaining('m1-f-m01-s02.png'),
    ]);
    await waitFor(() => expect(pulseService.markModuleViewed).toHaveBeenCalledWith('course-1', 'mod-1'));
    fireEvent.click(screen.getByRole('button', { name: 'Tập trung đọc' }));
    expect(screen.getByRole('button', { name: 'Hiện mục lục' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Bài kiểm tra \(2 câu\)/ }));
    expect(screen.getByText('Câu hỏi kiểm tra mô-đun 01')).toBeTruthy();
  });

  it('sends the attempt number and, after a wrong attempt, points to the page to reopen instead of the answer', async () => {
    vi.spyOn(pulseService, 'getModule').mockResolvedValueOnce(ok(detail())).mockResolvedValue(ok(reviewing()));
    const result: PulseQuizResult = {
      score: 1,
      total: 2,
      passed: false,
      wrong: [{ questionId: 'q1', lessonId: 'l-2', pageIndex: 1, pageTitle: 'Tình huống thực tế' }],
      review: review('l-2', 1, false),
      modulePassed: false,
      nextModuleId: null,
      allModulesPassed: false,
    };
    const submit = vi.spyOn(pulseService, 'submitModuleQuiz').mockResolvedValue(ok(result));

    renderModule();
    fireEvent.click(await screen.findByRole('button', { name: /Bắt đầu bài kiểm tra/ }));
    expect(await screen.findByText(/Trả lời đúng từ \d+ câu \(80%\) để hoàn thành mô-đun/)).toBeTruthy();
    expect(isRefreshBlocked()).toBe(false);
    answerAll(['q1', 'q2']);
    // chosen answers would be lost if the quiz were replaced under the learner
    expect(isRefreshBlocked()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Nộp bài kiểm tra \(2\/2 câu\)/ }));

    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith('course-1', 'mod-1', [{ questionId: 'q1', optionId: 'q1-a' }, { questionId: 'q2', optionId: 'q2-a' }], 1),
    );
    expect(await screen.findByRole('heading', { name: 'Xem lại nội dung cần củng cố' })).toBeTruthy();
    expect(isRefreshBlocked()).toBe(false);
    expect(screen.getByText(/Lần làm thứ 1 chưa đạt \(đúng 1\/2 câu\)/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xem lại phần này →' })).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryByText(/Hoàn thành xuất sắc bài kiểm tra/)).toBeNull();
  });

  it('records the page when the learner reopens it, then serves the next attempt with other questions', async () => {
    vi.spyOn(pulseService, 'getModule')
      .mockResolvedValueOnce(ok(reviewing()))
      .mockResolvedValue(ok(detail({ quiz: quiz(2, ['q3', 'q4']), review: review('l-2', 1, true), lastQuiz })));
    const markPage = vi.spyOn(pulseService, 'markPageViewed').mockResolvedValue(ok({ lessonId: 'l-2', viewedAt: '2026-10-15T08:05:00Z', review: review('l-2', 1, true) }));
    const submit = vi.spyOn(pulseService, 'submitModuleQuiz').mockResolvedValue(ok({ score: 2, total: 2, passed: true, wrong: [], review: null, modulePassed: true, nextModuleId: null, allModulesPassed: true }));

    renderModule();
    fireEvent.click(await screen.findByRole('button', { name: /Bắt đầu bài kiểm tra/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xem lại phần này →' }));
    await waitFor(() => expect(markPage).toHaveBeenCalledWith('course-1', 'mod-1', 'l-2'));
    expect(screen.getByText('Nội dung trang hai')).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: /Bắt đầu bài kiểm tra/ }));
    expect(await screen.findByText('Câu hỏi q3')).toBeTruthy();
    expect(screen.queryByText('Câu hỏi q1')).toBeNull();
    answerAll(['q3', 'q4']);
    fireEvent.click(screen.getByRole('button', { name: /Nộp bài kiểm tra \(2\/2 câu\)/ }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith('course-1', 'mod-1', expect.any(Array), 2));
  });

  it('records a review page only when the learner opens it from the review panel', async () => {
    vi.spyOn(pulseService, 'getModule').mockResolvedValue(ok(reviewing('l-1', 0)));
    const markPage = vi.spyOn(pulseService, 'markPageViewed').mockResolvedValue(ok({ lessonId: 'l-1', viewedAt: '2026-10-15T08:05:00Z', review: review('l-1', 0, false) }));

    renderModule();
    expect(await screen.findByText('Nội dung trang một')).toBeTruthy();
    expect(markPage).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu bài kiểm tra/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xem lại phần này →' }));
    await waitFor(() => expect(markPage).toHaveBeenCalledWith('course-1', 'mod-1', 'l-1'));
    expect(markPage).toHaveBeenCalledTimes(1);
  });
});

describe('Mục lục chương theo trang của giáo trình', () => {
  it('names each part after its page and drops the "slides coming soon" notice when the module has a slide deck', async () => {
    vi.spyOn(pulseService, 'getModule').mockResolvedValue(ok(detail({
      slides: [
        { lessonId: 'l-1', title: 'Mục tiêu học tập và căn cứ Thông tư 02/2025', lessonType: 'TEXT', contentBody: 'Mục tiêu của mô đun', estimatedMinutes: 5 },
        { lessonId: 'l-2', title: 'Slide bài giảng · Hiểu biết về AI', lessonType: 'TEXT', contentBody: null, media: [{ kind: 'PDF', url: 'platform/assets/a/content', alt: 'Slide bài giảng · Hiểu biết về AI' }] },
        { lessonId: 'l-3', title: 'Ví dụ trong công việc', lessonType: 'TEXT', contentBody: 'Ví dụ một', estimatedMinutes: 5 },
      ],
    })));
    renderModule();

    const contents = await screen.findByRole('navigation', { name: 'Mục lục các phần trong chương' });
    expect(within(contents).getByText('Mục tiêu học tập và căn cứ Thông tư 02/2025')).toBeTruthy();
    expect(within(contents).getByText('Slide bài giảng')).toBeTruthy();
    expect(within(contents).getByText('Ví dụ trong công việc')).toBeTruthy();
    expect(screen.queryByText(/Tình huống thực tế|Cẩm nang tác nghiệp/)).toBeNull();
    expect(screen.queryByText(/Đang hoàn thiện biên tập/)).toBeNull();
  });
});
