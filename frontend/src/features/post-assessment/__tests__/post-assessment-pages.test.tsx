import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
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
import { addDays, todayInVietnam } from '../lib/post-assessment';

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
    fireEvent.click(within(courses).getByRole('button', { name: 'Cả mức Cơ bản' }));
    expect(within(courses).getAllByRole('button', { pressed: true })).toHaveLength(6);
    fireEvent.click(screen.getByRole('checkbox', { name: /^Kinh doanh/ }));
    expect(await screen.findByText(/người sẽ được đánh giá/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));

    fireEvent.click(await screen.findByRole('button', { name: /Thêm tiêu chí/ }));
    const competency = screen.getByLabelText('Tiêu chí 1 · Năng lực') as HTMLSelectElement;
    const first = [...competency.options].find((o) => o.value)!;
    fireEvent.change(competency, { target: { value: first.value } });
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));

    expect(await screen.findByRole('heading', { name: 'Xem lại' })).toBeInTheDocument();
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
