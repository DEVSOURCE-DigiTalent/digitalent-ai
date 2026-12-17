import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import apiClient from '@/services/api-client';
import { resetMockDb } from '@/services/mock/mock-store';
import { mockAdapter } from '@/services/mock/server/mock-adapter';
import { findEnterpriseScreen } from '@/lib/screens/enterprise';
import { postAssessmentService } from '@/services/post-assessment.service';
import { WORK_PAGES } from '@/app/routes/enterprise-pages/work';
import { MOCK_EMAILS, signInAsMock, signOut } from '@/test/session';
import { AssessmentTaskPage } from '../pages/AssessmentTaskPage';
import { CampaignDetailPage } from '../pages/CampaignDetailPage';
import { CampaignFormPage } from '../pages/CampaignFormPage';
import { CampaignListPage } from '../pages/CampaignListPage';
import { ManagerTasksPage } from '../pages/ManagerTasksPage';
import { addDays, formFromDetail, todayInVietnam } from '../lib/post-assessment';

const path = (id: string) => findEnterpriseScreen(id)!.path;

function renderAt(route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={path('OW-48')} element={<CampaignListPage />} />
          <Route path={path('OW-49')} element={<CampaignFormPage />} />
          <Route path={path('OW-50')} element={<CampaignFormPage />} />
          <Route path={path('OW-51')} element={<CampaignDetailPage />} />
          <Route path={path('OW-52')} element={<AssessmentTaskPage />} />
          <Route path={path('MG-15')} element={<ManagerTasksPage />} />
          <Route path={path('MG-17')} element={<AssessmentTaskPage />} />
          <Route path="/enterprise/tasks" element={(() => { const Page = WORK_PAGES['MG-08']!; return <Page />; })()} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openedCampaign(name: string) {
  const options = await postAssessmentService.formOptions();
  const today = todayInVietnam();
  const draft = await postAssessmentService.create({
    name,
    objective: 'Dùng dữ liệu khách hàng trong công việc.',
    courseCodes: ['M2-F', 'M6-I'],
    completedFrom: null,
    departmentIds: ['dep-kd'],
    startDate: today,
    assignDueDate: addDays(today, 7),
    submitDueDate: addDays(today, 21),
    reviewDueDate: addDays(today, 30),
    passPercent: 70,
    criteria: [{ competencyId: options.domains[1]!.competencies[0]!.id, targetLevel: 1, rubric: { levels: [] } }],
  });
  return postAssessmentService.open(draft.id);
}

beforeAll(() => { apiClient.defaults.adapter = mockAdapter; });
beforeEach(() => { signOut(); resetMockDb(); signInAsMock(MOCK_EMAILS.owner); });
afterEach(() => { vi.restoreAllMocks(); });

describe('Đánh giá sau học — owner', () => {
  it('creates a campaign through the 4 steps and opens it to the department heads', async () => {
    renderAt(path('OW-48'));
    fireEvent.click(await screen.findByRole('link', { name: 'Tạo đợt đầu tiên' }));
    expect(await screen.findByRole('heading', { name: 'Tạo đợt đánh giá' })).toBeInTheDocument();

    // nothing is sent without a name
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
    expect(within(screen.getByRole('alert')).getByText('Nhập tên đợt.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Tên đợt'), { target: { value: 'Áp dụng sau học quý I' } });
    fireEvent.change(screen.getByLabelText('Mục tiêu'), { target: { value: 'Nhân viên dùng được dữ liệu khách hàng.' } });
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));

    const courses = await screen.findByRole('group', { name: 'Chọn khóa học' });
    const basic = within(courses).getByRole('checkbox', { name: 'Chọn cả mức Cơ bản' });
    fireEvent.click(basic);
    expect(basic).toHaveAttribute('aria-checked', 'true');
    const picked = within(courses).getAllByRole('button', { pressed: true });
    expect(picked).toHaveLength(6);
    // taking one course off leaves the level half chosen
    fireEvent.click(picked[0]!);
    expect(basic).toHaveAttribute('aria-checked', 'mixed');
    fireEvent.click(picked[0]!);
    expect(screen.getByText('Chọn bộ phận tham gia.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kinh doanh' }));
    expect(await screen.findByText(/người sẽ được đánh giá/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));

    // a preset fills the deadlines; a new start day moves them all
    const start = await screen.findByLabelText('Bắt đầu') as HTMLInputElement;
    fireEvent.click(screen.getByRole('button', { name: '2 tuần' }));
    expect(screen.getByRole('button', { name: '2 tuần' })).toHaveAttribute('aria-pressed', 'true');
    const assign = screen.getByLabelText('Hạn giao bài') as HTMLInputElement;
    expect(Date.parse(assign.value) - Date.parse(start.value)).toBe(3 * 86_400_000);
    const today = start.value;
    fireEvent.change(start, { target: { value: '2099-03-01' } });
    expect(assign.value).toBe('2099-03-04');
    expect(screen.getByRole('button', { name: '2 tuần' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(start, { target: { value: today } }); // back to today, so opening runs it at once

    // a criterion is one tick: it takes the level of the chosen course
    const criteriaCard = screen.getByRole('region', { name: 'Tiêu chí chấm' });
    fireEvent.click(within(criteriaCard).getAllByRole('checkbox')[0]!);
    expect(within(criteriaCard).getByText('1 tiêu chí')).toBeInTheDocument();
    const level = within(criteriaCard).getAllByRole('group', { name: /^Mức cần đạt/ })[0]!;
    expect(within(level).getByRole('button', { name: 'Cơ bản' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));

    expect(await screen.findByRole('heading', { name: 'Xem lại' })).toBeInTheDocument();
    expect(screen.getByText('Sẵn sàng mở đợt')).toBeInTheDocument();
    const steps = screen.getByRole('list', { name: 'Các bước' });
    expect(within(steps).getByRole('button', { name: /Thông tin.*đã xong/ })).toHaveTextContent('1'); // the number stays
    expect(screen.getByRole('heading', { name: 'Tiêu chí chấm · 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và mở đợt' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mở đợt đánh giá?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mở đợt' }));

    expect(await screen.findByRole('heading', { name: 'Áp dụng sau học quý I' })).toBeInTheDocument();
    expect(await screen.findByText('Đang chạy')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Các trưởng phòng')).toBeInTheDocument();
    expect(within(table).getByText('Kinh doanh')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Tôi làm thay' })).toBeInTheDocument();
  });

  it('lists on the review what opening still needs, each item leading to its step', async () => {
    renderAt(path('OW-49'));
    fireEvent.click(await screen.findByRole('button', { name: /Xem lại/ }));
    expect(await screen.findByText('Còn thiếu 4 mục để mở đợt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lưu và mở đợt' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Mục tiêu của đợt: đến bước Thông tin' }));
    expect(await screen.findByLabelText('Mục tiêu')).toBeInTheDocument();
  });

  it('keeps the start, the criteria and the pass mark of an opened campaign, deadlines still editable', async () => {
    const campaign = await openedCampaign('Đợt đã mở');
    renderAt(`/enterprise/post-assessments/${campaign.id}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: /Thời gian & tiêu chí/ }));

    expect(await screen.findByLabelText('Bắt đầu')).toBeDisabled();
    expect(screen.getByLabelText('Hạn chấm')).toBeEnabled();
    expect(screen.queryByRole('group', { name: 'Thời lượng gợi ý' })).not.toBeInTheDocument();
    const criteriaCard = screen.getByRole('region', { name: 'Tiêu chí chấm' });
    const ticked = within(criteriaCard).getAllByRole('checkbox');
    expect(ticked).toHaveLength(1); // only what the campaign grades, nothing to add
    expect(ticked[0]).toBeChecked();
    expect(ticked[0]).toBeDisabled();
    expect(screen.getByRole('button', { name: '80%' })).toBeDisabled();
  });

  it('refuses to save an opened campaign without a department, on the step where it is fixed', async () => {
    const campaign = await openedCampaign('Đợt đang chạy');
    const update = vi.spyOn(postAssessmentService, 'update');
    renderAt(`/enterprise/post-assessments/${campaign.id}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: /Khóa & đối tượng/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Kinh doanh/ }));
    fireEvent.click(screen.getByRole('button', { name: /Xem lại/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Đợt đã mở cần ít nhất một bộ phận tham gia.')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps what was saved elsewhere: an old page is told, and takes the new version on request', async () => {
    const campaign = await openedCampaign('Đợt sửa ở hai nơi');
    renderAt(`/enterprise/post-assessments/${campaign.id}/edit`);
    const objective = await screen.findByLabelText('Mục tiêu') as HTMLTextAreaElement;
    const other = await postAssessmentService.get(campaign.id);
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    await postAssessmentService.update(campaign.id, { ...formFromDetail(other), objective: 'Mục tiêu sửa ở tab khác' }, other.updatedAt);

    const message = vi.spyOn(toast, 'error');
    fireEvent.change(objective, { target: { value: 'Mục tiêu của tab cũ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(message).toHaveBeenCalled());
    expect(message.mock.calls[0]![0]).toMatch(/^Đợt vừa được sửa ở nơi khác/);
    expect((await postAssessmentService.get(campaign.id)).objective).toBe('Mục tiêu sửa ở tab khác');

    const action = (message.mock.calls[0]![1] as { action: { label: string; onClick: () => void } }).action;
    expect(action.label).toBe('Tải bản mới');
    act(() => { action.onClick(); });
    expect(await screen.findByDisplayValue('Mục tiêu sửa ở tab khác')).toBeInTheDocument();
  });

  it('shows a criterion whose competency left the framework, so the draft can drop it and open', async () => {
    const options = await postAssessmentService.formOptions();
    const campaign = await openedCampaign('Đợt có tiêu chí cũ');
    const gone = campaign.criteria[0]!;
    vi.spyOn(postAssessmentService, 'get').mockResolvedValue({ ...campaign, status: 'DRAFT', fieldsLocked: false, tasks: [] });
    vi.spyOn(postAssessmentService, 'formOptions').mockResolvedValue({
      ...options,
      domains: options.domains.map((d) => ({ ...d, competencies: d.competencies.filter((c) => c.id !== gone.competencyId) })),
    });
    renderAt(`/enterprise/post-assessments/${campaign.id}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: /Xem lại/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Bỏ 1 tiêu chí không còn trong Khung năng lực số/ }));

    expect(await screen.findByText('Bỏ các tiêu chí này để mở được đợt.')).toBeInTheDocument();
    const old = screen.getByRole('list', { name: 'Không còn trong Khung năng lực số' });
    expect(within(old).getByText(gone.competencyName)).toBeInTheDocument();
    fireEvent.click(within(old).getByRole('checkbox'));
    expect(screen.queryByText('Bỏ các tiêu chí này để mở được đợt.')).not.toBeInTheDocument();
  });

  it('asks to drop a department archived since the draft was saved, and lets it go for good', async () => {
    const options = await postAssessmentService.formOptions();
    const campaign = await openedCampaign('Đợt có bộ phận đã lưu trữ');
    const gone = campaign.departments[0]!;
    vi.spyOn(postAssessmentService, 'get').mockResolvedValue({
      ...campaign, status: 'DRAFT', fieldsLocked: false, tasks: [],
      departments: [{ ...gone, archived: true, hasActiveHead: false, headName: null }],
    });
    vi.spyOn(postAssessmentService, 'formOptions').mockResolvedValue({
      ...options, departments: options.departments.filter((d) => d.id !== gone.departmentId),
    });
    vi.spyOn(postAssessmentService, 'previewEligibility').mockResolvedValue({ departments: [], managersEligibleCount: 0, managersNotCompletedCount: 0, totalEligible: 0 });
    renderAt(`/enterprise/post-assessments/${campaign.id}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: /Xem lại/ }));
    expect(await screen.findByText(`${gone.name} (đã lưu trữ)`)).toBeInTheDocument();
    expect(screen.getByText('Cần bỏ khỏi đợt')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Bỏ bộ phận đã lưu trữ \\(${gone.name}\\)`) }));
    const box = await screen.findByRole('checkbox', { name: `${gone.name} (đã lưu trữ)` });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(box).toBeDisabled(); // once out, it cannot come back
    expect(screen.getByText('Đã bỏ khỏi đợt')).toBeInTheDocument();
  });

  it('keeps "Mở đợt" closed on a draft until it has what opening needs', async () => {
    const draft = await postAssessmentService.create({
      ...{ name: 'Bản nháp', objective: '', courseCodes: [], completedFrom: null, departmentIds: [], criteria: [], passPercent: 70 },
      startDate: todayInVietnam(), assignDueDate: addDays(todayInVietnam(), 7), submitDueDate: addDays(todayInVietnam(), 21), reviewDueDate: addDays(todayInVietnam(), 30),
    });
    renderAt(`/enterprise/post-assessments/${draft.id}`);
    expect(await screen.findByText(/Bản nháp\. Để mở đợt còn thiếu: Mục tiêu của đợt/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mở đợt' })).toBeDisabled();
  });

  it('sends the old practical task address to Đánh giá sau học', async () => {
    renderAt('/enterprise/tasks');
    expect(await screen.findByRole('heading', { name: 'Đánh giá sau học' })).toBeInTheDocument();
    expect(await screen.findByText('Chưa có đợt đánh giá nào')).toBeInTheDocument();
  });
});

describe('Đánh giá sau học — department head', () => {
  it('lists the head\'s task and opens who is eligible', async () => {
    const campaign = await openedCampaign('Đợt Kinh doanh');
    signInAsMock(MOCK_EMAILS.manager);

    renderAt(path('MG-15'));
    expect(await screen.findByRole('link', { name: 'Đợt Kinh doanh' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: /Giao bài/ }));

    expect(await screen.findByRole('heading', { name: 'Kinh doanh' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Người làm bài · \d+/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bài đánh giá/ })).toBeDisabled();
    expect(campaign.tasks.some((t) => t.kind === 'MANAGERS')).toBe(true);
  });

  it('says why the page is closed instead of a generic failure (trial without a course)', async () => {
    signInAsMock(MOCK_EMAILS.manager);
    const message = 'Đánh giá sau học mở khi doanh nghiệp mua khóa học đầu tiên.';
    vi.spyOn(postAssessmentService, 'myTasks').mockRejectedValue({ response: { status: 403, data: { success: false, message, errors: [] } } });
    renderAt(path('MG-15'));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('shows an empty list when no campaign covers the department', async () => {
    signInAsMock(MOCK_EMAILS.manager);
    renderAt(path('MG-15'));
    expect(await screen.findByText('Chưa có nhiệm vụ nào')).toBeInTheDocument();
  });
});
