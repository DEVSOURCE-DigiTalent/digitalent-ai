import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import apiClient from '@/services/api-client';
import { resetMockDb } from '@/services/mock/mock-store';
import { mockAdapter } from '@/services/mock/server/mock-adapter';
import { findEnterpriseScreen } from '@/lib/screens/enterprise';
import { postAssessmentService, type AttentionItem } from '@/services/post-assessment.service';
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
  const today = todayInVietnam();
  const draft = await postAssessmentService.create({
    name,
    objective: 'Dùng dữ liệu khách hàng trong công việc.',
    departmentIds: ['dep-kd'],
    startDate: today,
    assignDueDate: addDays(today, 7),
    submitDueDate: addDays(today, 21),
    reviewDueDate: addDays(today, 30),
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

    // step 2 has no courses (v3.23): only the departments, whoever finished their position's courses is assessed
    expect(await screen.findByRole('heading', { name: 'Bộ phận tham gia' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Chọn khóa học' })).not.toBeInTheDocument();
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
    // no criteria, no pass mark (v3.22): the step holds only the dates
    expect(screen.queryByRole('region', { name: 'Tiêu chí chấm' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));

    expect(await screen.findByRole('heading', { name: 'Xem lại' })).toBeInTheDocument();
    expect(screen.getByText('Sẵn sàng mở đợt')).toBeInTheDocument();
    const steps = screen.getByRole('list', { name: 'Các bước' });
    expect(within(steps).getByRole('button', { name: /Thông tin.*đã xong/ })).toHaveTextContent('1'); // the number stays
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và mở đợt' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mở đợt đánh giá?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mở đợt' }));

    expect(await screen.findByRole('heading', { name: 'Áp dụng sau học quý I' })).toBeInTheDocument();
    expect(await screen.findByText('Đang chạy')).toBeInTheDocument();
    const progress = screen.getByRole('region', { name: 'Tiến độ theo bộ phận' });
    expect(within(progress).getByText(/Đã giao bài/)).toHaveTextContent('Đã giao bài 0/2');
    const mine = within(progress).getByRole('list', { name: 'Việc của bạn' });
    expect(within(mine).getByRole('link', { name: 'Các trưởng phòng' })).toBeInTheDocument();
    expect(within(mine).getByRole('link', { name: 'Mở nhiệm vụ' })).toBeInTheDocument();
    const sales = within(progress).getByRole('link', { name: 'Kinh doanh' }).closest('li')!;
    // its head is there and nothing is late: "Tôi làm thay" waits behind "⋯"
    expect(within(sales as HTMLElement).queryByRole('button', { name: 'Tôi làm thay' })).not.toBeInTheDocument();
    fireEvent.click(within(sales as HTMLElement).getByRole('button', { name: 'Thao tác khác cho Kinh doanh' }));
    expect(within(sales as HTMLElement).getByRole('menuitem', { name: 'Tôi làm thay' })).toBeInTheDocument();
    expect(within(sales as HTMLElement).getByRole('img', { name: /^Kinh doanh: \d+ chưa có bài$/ })).toBeInTheDocument();
    expect(within(sales as HTMLElement).queryByRole('link', { name: 'Xem' })).not.toBeInTheDocument();

    // the scope in one line under the title: what only this campaign has — its departments and its period with its length;
    // who is assessed and how papers are graded are the same for every campaign, so not repeated; no course list
    const scope = screen.getByRole('list', { name: 'Phạm vi' });
    expect(scope).toHaveTextContent(/1 bộ phận· Kinh doanh/);
    expect(scope).toHaveTextContent(/\d{2}\/\d{2}\/\d{4} – \d{2}\/\d{2}\/\d{4}· \d+ ngày/);
    expect(within(scope).queryByText(/Đạt \/ Chưa đạt|học xong đủ khóa/)).not.toBeInTheDocument();
    expect(document.querySelector('.pas-scope-courses')).toBeNull();
    // the campaign at a glance: its phases and its people step by step
    expect(screen.getByRole('img', { name: /^Đang ở giai đoạn giao bài, còn \d+ ngày\./ })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Số người theo bước' })).toHaveTextContent(/^Đủ điều kiện\d+người/);
  });

  it('goes step by step: a step ahead cannot be opened, and "Tiếp" waits until the step is filled in', async () => {
    const create = vi.spyOn(postAssessmentService, 'create');
    renderAt(path('OW-49'));
    const steps = await screen.findByRole('list', { name: 'Các bước' });
    expect(within(steps).getByRole('button', { name: /Xem lại/ })).toBeDisabled();
    expect(within(steps).getByRole('button', { name: /Đối tượng/ })).toBeDisabled();
    const name = screen.getByLabelText('Tên đợt');
    const objective = screen.getByLabelText('Mục tiêu');
    expect(name).toHaveAttribute('aria-required', 'true');
    expect(objective).toHaveAttribute('aria-required', 'true');
    expect(screen.queryByText('Nhập tên đợt.')).not.toBeInTheDocument(); // nothing said before the owner tries

    // an empty step 1: it stays, says what is missing under each field and puts the cursor on the first one
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
    expect(await screen.findByText('Nhập tên đợt.')).toBeInTheDocument();
    expect(screen.getByText('Nhập mục tiêu của đợt.')).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription('Nhập tên đợt.');
    await waitFor(() => expect(name).toHaveFocus());
    expect(within(steps).getByRole('button', { name: /Thông tin.*cần sửa/ })).toHaveAttribute('aria-current', 'step');
    expect(within(steps).getByRole('button', { name: /Đối tượng/ })).toBeDisabled();

    // a name that is only spaces or signs is no name; once named, the empty objective still holds the step
    fireEvent.change(name, { target: { value: ' ... ' } });
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
    expect(screen.getByText('Nhập tên đợt.')).toBeInTheDocument();
    fireEvent.change(name, { target: { value: 'Áp dụng sau học quý I' } });
    expect(screen.queryByText('Nhập tên đợt.')).not.toBeInTheDocument(); // goes away as soon as it is filled in
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
    await waitFor(() => expect(objective).toHaveFocus());
    expect(objective).toHaveAccessibleDescription('Nhập mục tiêu của đợt. Trưởng phòng đọc mục tiêu này khi giao bài.');
    fireEvent.change(objective, { target: { value: 'Nhân viên dùng được dữ liệu khách hàng.' } });
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));

    // step 2 without a department: it stays there too, the red line replaces the hint
    expect(await screen.findByRole('heading', { name: 'Bộ phận tham gia' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chọn ít nhất một bộ phận tham gia.');
    expect(screen.queryByText('Chọn bộ phận tham gia.')).not.toBeInTheDocument();
    const firstDepartment = screen.getAllByRole('checkbox')[0]!;
    await waitFor(() => expect(firstDepartment).toHaveFocus());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Kinh doanh' }));
    expect(screen.queryByText('Chọn ít nhất một bộ phận tham gia.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
    expect(await screen.findByLabelText('Bắt đầu')).toBeInTheDocument();

    // back to step 1 and the name cleared: the stepper cannot jump over it either
    fireEvent.click(within(steps).getByRole('button', { name: /Thông tin/ }));
    fireEvent.change(await screen.findByLabelText('Tên đợt'), { target: { value: '' } });
    fireEvent.click(within(steps).getByRole('button', { name: /Thời gian/ }));
    expect(await screen.findByText('Nhập tên đợt.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Bắt đầu')).not.toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it('lets a saved draft use the stepper but not skip an empty step, and still saves it as a draft', async () => {
    const draft = await postAssessmentService.create({
      name: 'Nháp chưa mục tiêu', objective: '', departmentIds: [],
      startDate: todayInVietnam(), assignDueDate: addDays(todayInVietnam(), 7), submitDueDate: addDays(todayInVietnam(), 21), reviewDueDate: addDays(todayInVietnam(), 30),
    });
    renderAt(`/enterprise/post-assessments/${draft.id}/edit`);
    // a saved draft may use the stepper, but not to skip a step still empty
    fireEvent.click(await screen.findByRole('button', { name: /Xem lại/ }));
    expect(await screen.findByText('Nhập mục tiêu của đợt.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Xem lại' })).not.toBeInTheDocument();
    // "Lưu bản nháp" stays free: a draft is saved without an objective
    expect(screen.getByRole('button', { name: 'Lưu bản nháp' })).toBeEnabled();
  });

  it('keeps the start of an opened campaign, deadlines still editable', async () => {
    const campaign = await openedCampaign('Đợt đã mở');
    renderAt(`/enterprise/post-assessments/${campaign.id}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: /Thời gian/ }));

    expect(await screen.findByLabelText('Bắt đầu')).toBeDisabled();
    expect(screen.getByLabelText('Hạn chấm')).toBeEnabled();
    expect(screen.queryByRole('group', { name: 'Thời lượng gợi ý' })).not.toBeInTheDocument();
  });

  it('refuses to save an opened campaign without a department, on the step where it is fixed', async () => {
    const campaign = await openedCampaign('Đợt đang chạy');
    const update = vi.spyOn(postAssessmentService, 'update');
    renderAt(`/enterprise/post-assessments/${campaign.id}/edit`);
    fireEvent.click(await screen.findByRole('button', { name: /Đối tượng/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Kinh doanh/ }));
    // the review cannot be reached without a department: the step says why where it is fixed
    fireEvent.click(screen.getByRole('button', { name: /Xem lại/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Đợt đã mở cần ít nhất một bộ phận tham gia.');
    expect(screen.getByRole('heading', { name: 'Bộ phận tham gia' })).toBeInTheDocument();
    // saving anyway: the list of problems at the top says it too, nothing is sent
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    screen.getAllByRole('alert').forEach((alert) => expect(alert).toHaveTextContent('Đợt đã mở cần ít nhất một bộ phận tham gia.'));
    expect(update).not.toHaveBeenCalled();
  });

  it('names a locked head and leaves only "Tôi làm thay": no other head can be chosen', async () => {
    const campaign = await openedCampaign('Đợt có trưởng phòng bị khóa');
    const task = campaign.tasks.find((t) => t.kind === 'DEPARTMENT')!;
    vi.spyOn(postAssessmentService, 'get').mockResolvedValue({
      ...campaign,
      departments: campaign.departments.map((d) => ({ ...d, hasActiveHead: false })),
      tasks: campaign.tasks.map((t) => (t.id === task.id ? { ...t, handler: { kind: 'NONE' }, flags: ['NO_MANAGER'] } : t)),
    });
    renderAt(`/enterprise/post-assessments/${campaign.id}`);
    expect(await screen.findByText('Tài khoản của Phạm Thị Quản Lý đang bị khóa.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tôi làm thay/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Chọn trưởng phòng/ })).not.toBeInTheDocument();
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

  it('says why a cancelled campaign has no task left, also once it is archived', async () => {
    const campaign = await openedCampaign('Đợt đã hủy rồi lưu trữ');
    await postAssessmentService.cancel(campaign.id, 'Gộp vào đợt quý sau');
    const view = renderAt(`/enterprise/post-assessments/${campaign.id}`);
    expect(await screen.findByText('Nhiệm vụ đã được thu hồi khi hủy đợt.')).toBeInTheDocument();
    expect(screen.getByText(/^Đã hủy ngày .*: Gộp vào đợt quý sau$/)).toBeInTheDocument();
    view.unmount();

    await postAssessmentService.archive(campaign.id);
    renderAt(`/enterprise/post-assessments/${campaign.id}`);
    expect(await screen.findByText(/^Đã hủy ngày .*: Gộp vào đợt quý sau$/)).toBeInTheDocument();
    expect(screen.getByText('Nhiệm vụ đã được thu hồi khi hủy đợt.')).toBeInTheDocument();
    expect(screen.queryByText('Chưa có nhiệm vụ.')).not.toBeInTheDocument();
  });

  it('warns before opening when nobody can be assessed, and reads a wrong address as no filter', async () => {
    const draft = await openedCampaign('Đợt chưa ai học xong');
    const spy = vi.spyOn(postAssessmentService, 'get').mockResolvedValue({
      ...draft, status: 'DRAFT', canOpen: true, tasks: [], managersEligibleCount: 0,
      departments: draft.departments.map((d) => ({ ...d, eligibleCount: 0 })),
    });
    const view = renderAt(`/enterprise/post-assessments/${draft.id}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở đợt' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mở đợt đánh giá?' });
    expect(within(dialog).getByRole('list', { name: 'Lưu ý trước khi mở' })).toHaveTextContent('Chưa ai học xong đủ khóa của vị trí mình.');
    view.unmount();
    spy.mockRestore();

    renderAt(`${path('OW-48')}?status=running&page=abc`);
    expect(await screen.findByRole('link', { name: 'Đợt chưa ai học xong' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Tất cả/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps "Mở đợt" closed on a draft until it has what opening needs', async () => {
    const draft = await postAssessmentService.create({
      ...{ name: 'Bản nháp', objective: '', departmentIds: [] },
      startDate: todayInVietnam(), assignDueDate: addDays(todayInVietnam(), 7), submitDueDate: addDays(todayInVietnam(), 21), reviewDueDate: addDays(todayInVietnam(), 30),
    });
    renderAt(`/enterprise/post-assessments/${draft.id}`);
    expect(await screen.findByText(/Bản nháp\. Để mở đợt còn thiếu: Mục tiêu của đợt/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mở đợt' })).toBeDisabled();
  });

  it('lists the campaigns as cards with status counts, 10 per page, a whole card opening its campaign', async () => {
    await openedCampaign('Đợt đang chạy');
    const today = todayInVietnam();
    for (let i = 1; i <= 11; i += 1) {
      await postAssessmentService.create({
        name: `Nháp ${String(i).padStart(2, '0')}`, objective: '', departmentIds: [],
        startDate: today, assignDueDate: addDays(today, 7), submitDueDate: addDays(today, 21), reviewDueDate: addDays(today, 30),
      });
    }

    renderAt(path('OW-48'));
    const chips = await screen.findByRole('group', { name: 'Lọc theo trạng thái' });
    expect(within(chips).getByRole('button', { name: 'Tất cả 12' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(chips).getByRole('button', { name: 'Đang chạy 1' })).toBeInTheDocument();
    expect(within(chips).getByRole('button', { name: 'Bản nháp 11' })).toBeInTheDocument();
    expect(within(chips).queryByRole('button', { name: /Đã hủy/ })).not.toBeInTheDocument();

    const list = screen.getByRole('list', { name: 'Các đợt đánh giá' });
    const cards = within(list).getAllByRole('listitem').filter((item) => item.parentElement === list);
    expect(cards).toHaveLength(10);
    expect(cards[0]).toHaveTextContent('Đợt đang chạy');
    expect(cards[0]).toHaveTextContent('1 bộ phận'); // and its name under it
    expect(cards[0]).toHaveTextContent(/Hạn giao bài \d{2}\/\d{2}\/\d{4} · còn 7 ngày/);
    expect(within(cards[0]!).getByRole('list', { name: 'Đã qua 1/4 mốc' })).toBeInTheDocument();
    expect(cards[0]).toHaveTextContent('Đã giao bài 0/2'); // its department + "Các trưởng phòng"
    expect(within(cards[1]!).queryByRole('list', { name: /mốc/ })).not.toBeInTheDocument(); // a draft has no dates passed yet
    expect(cards[1]).toHaveTextContent('Chưa chọn bộ phận');
    const pager = screen.getByRole('navigation', { name: 'Phân trang' });
    expect(pager).toHaveTextContent('1–10 trong 12 đợt');

    fireEvent.click(within(pager).getByRole('button', { name: 'Trang 2' }));
    expect(await within(pager).findByText('11–12 trong 12 đợt')).toBeInTheDocument();
    expect(within(pager).getByRole('button', { name: 'Trang 2' })).toHaveAttribute('aria-current', 'page');

    fireEvent.click(within(chips).getByRole('button', { name: 'Bản nháp 11' }));
    expect(await screen.findByText('1–10 trong 11 đợt')).toBeInTheDocument();

    const draft = within(screen.getByRole('list', { name: 'Các đợt đánh giá' })).getAllByRole('listitem')[0]!;
    fireEvent.click(draft.querySelector('.pas-ccard__meta')!);
    expect(await screen.findByRole('heading', { level: 1, name: /^Nháp \d+$/ })).toBeInTheDocument();
  });

  it('folds "Cần xử lý" after its first 4 items, each leading to its department on the campaign page', async () => {
    const items = Array.from({ length: 6 }, (_, i) => ({
      campaignId: `c-${i}`, campaignName: `Đợt ${i + 1}`, taskId: `t-${i}`, departmentId: `d-${i}`,
      departmentName: `Phòng ${i + 1}`, reason: 'NO_MANAGER' as const, assignDueAt: new Date().toISOString(),
    }));
    vi.spyOn(postAssessmentService, 'list').mockResolvedValue({
      campaigns: { items: [], pageIndex: 1, pageSize: 10, totalItems: 0, totalPages: 0 },
      needsAttention: items,
    });
    renderAt(path('OW-48'));
    const strip = await screen.findByRole('region', { name: 'Cần xử lý · 6' });
    expect(within(strip).getAllByRole('listitem')).toHaveLength(4);
    const first = within(strip).getAllByRole('listitem')[0]!;
    expect(first).toHaveTextContent(/Phòng 1.*Chưa có trưởng phòng.*Đợt 1/);
    expect(within(first).getByRole('link', { name: 'Xử lý' }).getAttribute('href')).toMatch(/\/c-0#task-t-0$/);
    fireEvent.click(within(strip).getByRole('button', { name: 'Xem thêm 2 việc' }));
    expect(within(strip).getAllByRole('listitem')).toHaveLength(6);
    expect(within(strip).getByRole('button', { name: 'Thu gọn' })).toHaveAttribute('aria-expanded', 'true');
    // one kind only: no kind chips; 6 rows opened stay in the band without scrolling
    expect(within(strip).queryByRole('group', { name: 'Lọc việc cần xử lý' })).not.toBeInTheDocument();
    expect(within(strip).getByRole('list')).not.toHaveClass('is-scroll');
  });

  it('narrows a long "Cần xử lý" to one kind and scrolls it inside the band once opened', async () => {
    const day = new Date().toISOString();
    const item = (i: number, over: Partial<AttentionItem>): AttentionItem => ({
      campaignId: `c-${i}`, campaignName: `Đợt ${i + 1}`, taskId: `t-${i}`, departmentId: `d-${i}`,
      departmentName: `Phòng ${i + 1}`, reason: 'NO_MANAGER', assignDueAt: day, ...over,
    });
    const items = [
      ...Array.from({ length: 9 }, (_, i) => item(i, {})),
      item(9, { blockedHeadName: 'Lê An' }),
      ...Array.from({ length: 3 }, (_, i) => item(10 + i, { reason: 'ASSIGN_OVERDUE' })),
    ];
    vi.spyOn(postAssessmentService, 'list').mockResolvedValue({
      campaigns: { items: [], pageIndex: 1, pageSize: 10, totalItems: 0, totalPages: 0 },
      needsAttention: items,
    });
    renderAt(path('OW-48'));
    const strip = await screen.findByRole('region', { name: 'Cần xử lý · 13' });
    const kinds = within(strip).getByRole('group', { name: 'Lọc việc cần xử lý' });
    expect(within(kinds).getAllByRole('button').map((b) => b.textContent))
      .toEqual(['Tất cả 13', 'Chưa có trưởng phòng 9', 'Trưởng phòng bị khóa 1', 'Quá hạn giao bài 3']);
    expect(within(kinds).getByRole('button', { name: 'Tất cả 13' })).toHaveAttribute('aria-pressed', 'true');

    // "Xử lý" is a button-looking link that says which row it handles
    const go = within(strip).getAllByRole('link', { name: 'Xử lý' })[0]!;
    expect(go).toHaveClass('pas-btn');
    expect(go).toHaveAccessibleDescription(/Phòng 1.*Chưa có trưởng phòng.*Đợt 1/);

    fireEvent.click(within(strip).getByRole('button', { name: 'Xem thêm 9 việc' }));
    expect(within(strip).getAllByRole('listitem')).toHaveLength(13);
    expect(within(strip).getByRole('list')).toHaveClass('is-scroll');

    fireEvent.click(within(kinds).getByRole('button', { name: 'Quá hạn giao bài 3' }));
    const rows = within(strip).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    rows.forEach((row) => expect(row).toHaveTextContent(/Quá hạn giao bài · hạn \d{2}\/\d{2}\/\d{4}/));
    expect(within(strip).getByRole('list')).not.toHaveClass('is-scroll');
    expect(within(strip).queryByRole('button', { name: /Xem thêm|Thu gọn/ })).not.toBeInTheDocument();

    fireEvent.click(within(kinds).getByRole('button', { name: 'Trưởng phòng bị khóa 1' }));
    expect(within(strip).getByRole('listitem')).toHaveTextContent('Tài khoản của Lê An bị khóa');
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
    // the card: four bars filled by their own share with counts, the next step in one sentence, its button straight to the paper
    const progress = await screen.findByRole('list', { name: 'Tiến độ nhiệm vụ' });
    expect(within(progress).getByRole('progressbar', { name: 'Soạn bài' })).toHaveAttribute('aria-valuenow', '0');
    expect(within(progress).getByText('Soạn bài').closest('li')).toHaveAttribute('aria-current', 'step');
    expect(within(progress).getByText('Chưa soạn')).toBeInTheDocument();
    expect(within(progress).getByText(/^0\/\d+ người có bài$/)).toBeInTheDocument();
    expect(screen.getByText(/^Soạn bài để giao cho \d+ người\.$/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Soạn bài: Đợt Kinh doanh' })).toHaveAttribute('href', expect.stringMatching(/^\/enterprise\/assessment-papers\//));
    // no date on the card: the right column says them
    expect(progress.closest('li')).not.toHaveTextContent(/\d{2}\/\d{2}/);
    // the right column: the deadlines ahead and who is where
    const rail = screen.getByRole('complementary', { name: 'Lịch hạn và người làm bài' });
    expect(within(rail).getByRole('heading', { name: 'Lịch hạn' })).toBeInTheDocument();
    expect(within(rail).getByText('Hạn giao bài')).toBeInTheDocument();
    expect(within(rail).getAllByText('Chưa có bài').length).toBeGreaterThan(0);
    // one task, nothing ended: no filter chips, no pages
    expect(screen.queryByRole('group', { name: 'Lọc nhiệm vụ' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Phân trang' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Đợt Kinh doanh' }));

    expect(await screen.findByRole('heading', { name: 'Kinh doanh' })).toBeInTheDocument();
    // step 1 first: no paper yet, so the people are listed but nothing can be handed out
    expect(screen.getByRole('link', { name: 'Soạn bài' })).toHaveAttribute('href', expect.stringMatching(/^\/enterprise\/assessment-papers\//));
    expect(screen.getByRole('heading', { name: 'Người làm bài' })).toBeInTheDocument();
    const people = screen.getByRole('table');
    const waiting = within(people).getAllByRole('checkbox', { name: /^Chọn / });
    expect(waiting.length).toBeGreaterThan(0);
    waiting.forEach((box) => expect(box).toBeChecked()); // everybody without a paper is ticked
    expect(within(people).getAllByText('Chưa có bài').length).toBe(waiting.length);
    expect(screen.getByText('Cần soạn bài trước.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Giao bài cho \d+ người$/ })).toBeDisabled();
    expect(within(screen.getByRole('list', { name: 'Các bước giao bài' })).getByText('Soạn bài').closest('li')).toHaveAttribute('aria-current', 'step');
    expect(campaign.tasks.some((t) => t.kind === 'MANAGERS')).toBe(true);
    // from MG-15 the back link says "Đánh giá sau học", so the header names the campaign; the due date is in the next step
    expect(document.querySelector('.pas-taskhead__meta')).toHaveTextContent(/^Đợt Kinh doanh$/);
    expect(screen.getByRole('region', { name: 'Việc tiếp theo' })).toHaveTextContent(/Soạn bài rồi giao trước \d{2}\/\d{2}\/\d{4}\./);

    // the campaign in one compact card: its objective, then the facts
    const scope = screen.getByRole('region', { name: 'Phạm vi' });
    expect(within(scope).getByText(/Dùng dữ liệu khách hàng trong công việc\./)).toBeInTheDocument();
    expect(within(scope).getByText('Đạt / Chưa đạt kèm nhận xét')).toBeInTheDocument();
  });

  it('pages the head\'s tasks ten at a time, keeps the ended ones apart and searches them', async () => {
    signInAsMock(MOCK_EMAILS.manager);
    const day = (offset: number) => `${addDays(todayInVietnam(), offset)}T16:59:59Z`;
    const task = (id: string, name: string, over: Record<string, unknown> = {}, campaign: Record<string, unknown> = {}) => ({
      task: {
        id, campaignId: `c-${id}`, kind: 'DEPARTMENT', title: 'Kinh doanh', status: 'OPEN', flags: [], eligibleCount: 2,
        assignedCount: 0, submittedCount: 0, handledByOwner: false, handler: { kind: 'MANAGER', name: 'Phạm Thị Quản Lý' }, ...over,
      },
      campaignName: name, campaignStatus: 'OPEN', objective: '',
      startsAt: day(-3), assignDueAt: day(5), submitDueAt: day(15), reviewDueAt: day(25),
      ...campaign,
    });
    const live = Array.from({ length: 12 }, (_, i) => task(`l${i}`, `Đợt số ${String(i + 1).padStart(2, '0')}`));
    const ended = [
      task('e1', 'Kỹ năng số quý ba', { status: 'PUBLISHED', assignedCount: 3, submittedCount: 3, gradedCount: 3, publishedAt: '2026-10-02T03:00:00Z' }, { campaignStatus: 'CLOSED' }),
      task('e2', 'Dữ liệu khách hàng', { status: 'SKIPPED' }, { campaignStatus: 'CLOSED' }),
    ];
    vi.spyOn(postAssessmentService, 'myTasks').mockResolvedValue([...live, ...ended] as never);
    vi.spyOn(postAssessmentService, 'task').mockReturnValue(new Promise(() => {}));

    renderAt(path('MG-15'));
    const list = await screen.findByRole('list', { name: 'Nhiệm vụ đang chạy' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    const pager = screen.getByRole('navigation', { name: 'Phân trang' });
    expect(pager).toHaveTextContent('1–10 trong 12 nhiệm vụ');
    fireEvent.click(within(pager).getByRole('button', { name: 'Trang 2' }));
    expect(within(screen.getByRole('list', { name: 'Nhiệm vụ đang chạy' })).getAllByRole('listitem')).toHaveLength(2);

    const filters = screen.getByRole('group', { name: 'Lọc nhiệm vụ' });
    fireEvent.click(within(filters).getByRole('button', { name: 'Đã khép lại 2' }));
    const done = screen.getByRole('list', { name: 'Nhiệm vụ đã khép lại' });
    // latest first: the skipped task's campaign ends after the publication of the other one
    expect(within(done).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Dữ liệu khách hàng.*Không giao bài.*Không có bài nào/),
      expect.stringMatching(/Kỹ năng số quý ba.*Công bố 02\/10\/2026.*3\/3 bài đã chấm/),
    ]);
    expect(screen.queryByRole('navigation', { name: 'Phân trang' })).not.toBeInTheDocument();

    fireEvent.change(within(filters).getByRole('searchbox'), { target: { value: 'ky nang' } });
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Nhiệm vụ đã khép lại' })).getAllByRole('listitem')).toHaveLength(1));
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
