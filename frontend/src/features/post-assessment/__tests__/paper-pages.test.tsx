import { isRefreshBlocked } from '@/lib/realtime/blockers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import apiClient from '@/services/api-client';
import { assessmentPaperService, myAssessmentService } from '@/services/assessment-paper.service';
import { gradingService } from '@/services/assessment-grading.service';
import { postAssessmentService } from '@/services/post-assessment.service';
import { resetMockDb } from '@/services/mock/mock-store';
import { mockAdapter } from '@/services/mock/server/mock-adapter';
import { updateOrgData } from '@/services/mock/server/org-store';
import { ACME_ORGANIZATION_ID } from '@/services/mock/server/seed-acme';
import { MOCK_EMAILS, signInAsMock, signOut } from '@/test/session';
import { AssessmentTaskPage } from '../pages/AssessmentTaskPage';
import { GradingPage } from '../pages/GradingPage';
import { MyAssessmentPage } from '../pages/MyAssessmentPage';
import { MyAssessmentsPage } from '../pages/MyAssessmentsPage';
import { PaperBuilderPage } from '../pages/PaperBuilderPage';
import { SubmissionPage } from '../pages/SubmissionPage';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { addDays, todayInVietnam } from '../lib/post-assessment';
import { findEnterpriseScreen } from '@/lib/screens/enterprise';

const path = (id: string) => findEnterpriseScreen(id)!.path;
const EMPLOYEE = 'emp-01';

function renderAt(route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={path('MG-17')} element={<AssessmentTaskPage />} />
          <Route path={path('SHR-08')} element={<PaperBuilderPage />} />
          <Route path={path('SHR-09')} element={<SubmissionPage />} />
          <Route path={path('EM-17')} element={<MyAssessmentsPage />} />
          <Route path={path('EM-18')} element={<MyAssessmentPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** An open campaign over Kinh doanh; the head's task id. */
async function salesTask() {
  signInAsMock(MOCK_EMAILS.owner);
  const today = todayInVietnam();
  const draft = await postAssessmentService.create({
    name: 'Áp dụng sau học',
    objective: 'Dùng dữ liệu khách hàng trong công việc.',
    departmentIds: ['dep-kd'],
    startDate: today,
    assignDueDate: addDays(today, 7),
    submitDueDate: addDays(today, 21),
    reviewDueDate: addDays(today, 30),
  });
  const opened = await postAssessmentService.open(draft.id);
  signInAsMock(MOCK_EMAILS.manager);
  return opened.tasks.find((t) => t.kind === 'DEPARTMENT')!.id;
}

beforeAll(() => { apiClient.defaults.adapter = mockAdapter; });
beforeEach(() => {
  signOut();
  resetMockDb();
  // employee@ finished every course they must learn (v3.23), so the campaign covers them
  updateOrgData(ACME_ORGANIZATION_ID, (data) => {
    const doneAt = new Date(Date.now() - 12 * 86_400_000).toISOString();
    data.assignments = data.assignments.map((a) => (a.employeeId === EMPLOYEE
      ? { ...a, status: 'COMPLETED' as const, progressPercent: 100, completedAt: a.completedAt ?? doneAt } : a));
  });
});
afterEach(() => { vi.restoreAllMocks(); });

describe('Bài đánh giá — trưởng phòng', () => {
  it('starts the paper from a ready-made one, previews it as an employee would, then hands it out', async () => {
    const taskId = await salesTask();
    const view = renderAt(POST_ASSESSMENT_PATHS.paper(taskId));

    expect(await screen.findByRole('heading', { name: 'Soạn bài đánh giá' })).toBeInTheDocument();
    // beside the choices: who the paper is for and by when it must be handed out
    const context = screen.getByRole('complementary', { name: /^Bài cho / });
    expect(await within(context).findByText(/^\d+ người làm bài$/)).toBeInTheDocument();
    expect(within(context).getByText('Giao bài')).toBeInTheDocument();
    // each ready-made paper names the blocks it brings
    const preset = await screen.findByRole('button', { name: /Sản phẩm công việc thật/ });
    expect(within(preset).getByRole('list', { name: 'Các khối' })).toHaveTextContent(/Nộp file.*Tự luận/);
    fireEvent.click(preset);

    // the preset is complete at once: two blocks, no score sheet to fill (v3.22), the campaign's objective beside them
    const outline = await screen.findByRole('complementary', { name: 'Các khối của bài' });
    expect(within(outline).getByRole('heading', { name: '2 khối' })).toBeInTheDocument();
    expect(within(outline).getAllByLabelText('Đã đủ')).toHaveLength(2);
    expect(within(outline).getByText('Dùng dữ liệu khách hàng trong công việc.')).toBeInTheDocument();
    // one main button whatever the state; nothing left to fix, so no "Còn N chỗ cần sửa"
    expect(screen.getByRole('button', { name: 'Giao bài' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /chỗ cần sửa/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Tên bài')).toHaveValue('Áp dụng sau học');

    fireEvent.click(screen.getByRole('button', { name: /Xem như nhân viên/ }));
    expect(await screen.findByRole('button', { name: /Thoát xem thử/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Sản phẩm bạn đã làm/ })).toBeInTheDocument();
    view.unmount();

    // step 2 on the task page: everyone eligible is ticked, the due date is the campaign's
    renderAt(POST_ASSESSMENT_PATHS.managerTask(taskId));
    const steps = await screen.findByRole('list', { name: 'Các bước giao bài' });
    expect(within(steps).getByText('Giao bài').closest('li')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('Đủ để giao')).toBeInTheDocument();
    const go = screen.getByRole('button', { name: /^Giao bài cho \d+ người$/ });
    expect(go).toBeEnabled();
    fireEvent.click(go);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Bài sẽ khóa, không sửa được nữa.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Giao bài' }));

    // handed out: everybody's paper reads "Chưa mở bài" and the paper is locked
    expect(await screen.findByText('Đã giao')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Người làm bài' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem bài' })).toBeInTheDocument();
    expect(screen.getAllByText('Chưa mở bài').length).toBeGreaterThan(0);
  });

  it('does not take the "(Viết …)" line of a preset as a prompt', async () => {
    const taskId = await salesTask();
    const paper = await assessmentPaperService.create(taskId, { source: 'PRESET', presetCode: 'KNOWLEDGE_PRACTICE' });
    expect(paper.problems.map((p) => p.code)).toContain('PROMPT_MISSING');
  });

  it('does not hand out a paper that still misses something', async () => {
    const taskId = await salesTask();
    await assessmentPaperService.create(taskId, { source: 'PRESET', presetCode: 'CUSTOMER_CALL' });
    renderAt(POST_ASSESSMENT_PATHS.managerTask(taskId));
    expect(await screen.findByText('Còn thiếu 1 mục')).toBeInTheDocument();
    expect(screen.getByText('Bài còn thiếu 1 mục.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Giao bài cho \d+ người$/ })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Soạn tiếp' })).toHaveAttribute('href', POST_ASSESSMENT_PATHS.paper(taskId));
  });
});

describe('Bài đánh giá — nhân viên', () => {
  async function handedOut() {
    const taskId = await salesTask();
    const paper = await assessmentPaperService.create(taskId, { source: 'PRESET', presetCode: 'WORK_PRODUCT' });
    await assessmentPaperService.assign(taskId, [EMPLOYEE], addDays(todayInVietnam(), 10));
    signInAsMock(MOCK_EMAILS.employee);
    const [mine] = await myAssessmentService.list();
    return { taskId, paper, assignmentId: mine!.id };
  }

  it('lists the paper, starts it, answers every part and submits once', async () => {
    const { taskId, assignmentId } = await handedOut();
    const { container } = renderAt(POST_ASSESSMENT_PATHS.mine);

    const todo = await screen.findByRole('region', { name: /Cần làm\s*1/ });
    fireEvent.click(within(todo).getByRole('link', { name: /Áp dụng sau học/ }));

    fireEvent.click(await screen.findByRole('button', { name: 'Bắt đầu làm' }));
    const essay = await screen.findByLabelText('Bài làm của bạn');
    // nothing may reload under someone who is answering
    expect(isRefreshBlocked()).toBe(true);

    // nothing is sent while a part is missing: the button points to it
    fireEvent.click(screen.getByRole('button', { name: 'Nộp bài' }));
    // said on the block and in the side panel
    expect(screen.getAllByText('Chưa có file')).toHaveLength(2);
    expect(screen.getAllByText('Chưa viết câu trả lời')).toHaveLength(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.change(essay, { target: { value: 'Báo cáo giúp nhóm rút thời gian tổng hợp từ 2 ngày xuống nửa ngày.' } });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File([new Uint8Array([0x50, 0x4b, 3, 4])], 'bao-cao.docx')] } });
    // the chip of a stored file (the one shown while it goes up is replaced)
    expect(await screen.findByRole('button', { name: 'Bỏ bao-cao.docx' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Nộp bài' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nộp bài?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Nộp bài' }));
    expect(await screen.findByText('Đã nộp')).toBeInTheDocument();
    // handed in: the page follows the server again, so the result appears by itself
    await waitFor(() => expect(isRefreshBlocked()).toBe(false));
    expect(localStorage.getItem(`dt-assessment-draft:v1:mock-employee:${assignmentId}`)).toBeNull();

    // the head reads it
    signInAsMock(MOCK_EMAILS.manager);
    const submission = await assessmentPaperService.submission(taskId, assignmentId);
    expect(submission.assignment.status).toBe('SUBMITTED');

    // a grade not saved yet must not be replaced by a reload
    cleanup();
    const sheet = await gradingService.sheet(assignmentId);
    vi.spyOn(gradingService, 'sheet').mockResolvedValue({
      ...sheet, aiConfigured: true, aiAvailable: true, aiReview: { verdict: 'PASSED', comment: 'Bài tốt.', reasons: ['Nêu rõ nguồn'] },
    } as typeof sheet);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[POST_ASSESSMENT_PATHS.submission(taskId, assignmentId)]}>
          <Routes><Route path={path('SHR-09')} element={<GradingPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const passed = await screen.findByRole('button', { name: 'Đạt' });
    // the grader decides alone: no AI suggestion, even on a server with AI and a paper it read before
    expect(screen.queryByText(/AI gợi ý/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dùng nhận xét này' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tóm tắt bài làm' })).toBeInTheDocument();
    expect(isRefreshBlocked()).toBe(false);
    fireEvent.click(passed);
    expect(isRefreshBlocked()).toBe(true);
  });

  it('keeps what was typed on the device until it is submitted', async () => {
    const { assignmentId } = await handedOut();
    await myAssessmentService.start(assignmentId);
    const view = renderAt(POST_ASSESSMENT_PATHS.myPaper(assignmentId));
    fireEvent.change(await screen.findByLabelText('Bài làm của bạn'), { target: { value: 'Bản nháp đang viết' } });
    view.unmount();

    renderAt(POST_ASSESSMENT_PATHS.myPaper(assignmentId));
    await waitFor(async () => expect(await screen.findByLabelText('Bài làm của bạn')).toHaveValue('Bản nháp đang viết'));
  });

  it('says why a paper was taken back', async () => {
    const { taskId, assignmentId } = await handedOut();
    signInAsMock(MOCK_EMAILS.manager);
    await assessmentPaperService.cancel(taskId, assignmentId, 'Nhân viên đã chuyển bộ phận khác');
    signInAsMock(MOCK_EMAILS.employee);
    renderAt(POST_ASSESSMENT_PATHS.myPaper(assignmentId));
    expect(await screen.findByText('Bài này đã được thu hồi: Nhân viên đã chuyển bộ phận khác')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bắt đầu làm' })).not.toBeInTheDocument();
  });
});
