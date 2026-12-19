import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import apiClient from '@/services/api-client';
import { resetMockDb } from '@/services/mock/mock-store';
import { mockAdapter } from '@/services/mock/server/mock-adapter';
import { findEnterpriseScreen } from '@/lib/screens/enterprise';
import { postAssessmentService } from '@/services/post-assessment.service';
import { MOCK_EMAILS, signInAsMock, signOut } from '@/test/session';
import { renderToStaticMarkup } from 'react-dom/server';
import { reportService } from '@/services/assessment-grading.service';
import { ReportDocument } from '../components/ReportDocument';
import { AssessmentTaskPage } from '../pages/AssessmentTaskPage';
import { CampaignDetailPage } from '../pages/CampaignDetailPage';
import { addDays, todayInVietnam } from '../lib/post-assessment';

const path = (id: string) => findEnterpriseScreen(id)!.path;

function renderAt(route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={path('OW-51')} element={<CampaignDetailPage />} />
          <Route path={path('MG-17')} element={<AssessmentTaskPage />} />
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

describe('Báo cáo đánh giá sau học', () => {
  it('shows the company report on OW-51 without inventing figures, and says why the demo has no Excel file', async () => {
    const campaign = await openedCampaign('Đợt có báo cáo');
    const error = vi.spyOn(toast, 'error').mockImplementation(() => '');

    renderAt(`${path('OW-51').replace(':id', campaign.id)}?tab=report`);

    expect(await screen.findByRole('tab', { name: 'Báo cáo' })).toHaveAttribute('aria-selected', 'true');
    const panel = await screen.findByRole('tabpanel', { name: 'Báo cáo' });
    // C1: the department's task is there, nothing handed out yet
    const progress = await within(panel).findByRole('region', { name: 'Tiến độ theo bộ phận' });
    expect(within(progress).getAllByText('Chưa giao bài').length).toBeGreaterThan(0);
    // no grade yet: the result charts stay empty instead of drawing zeros
    expect(within(panel).getByRole('region', { name: 'Phân bố điểm' })).toHaveTextContent('Chưa có kết quả đã công bố');
    expect(within(panel).getByRole('region', { name: 'Người cần hỗ trợ' })).toHaveTextContent('Không ai cần hỗ trợ trong phạm vi này.');
    expect(within(panel).getByText(/Toàn công ty · Không lọc · cập nhật \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/)).toBeInTheDocument();

    // the unpublished switch is a filter like the others
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Gồm kết quả chưa công bố' }));
    expect(await within(panel).findByText(/Gồm kết quả chưa công bố · cập nhật/)).toBeInTheDocument();
    expect(within(panel).getByRole('region', { name: 'Phân bố điểm' })).toHaveTextContent('Chưa có bài nào được chấm xong.');

    fireEvent.click(within(panel).getByRole('button', { name: 'Tải Excel' }));
    await waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('Bản demo không tạo file Excel')));

    // back to the progress tab
    fireEvent.click(screen.getByRole('tab', { name: 'Tiến độ' }));
    expect(await screen.findByRole('heading', { name: 'Tiến độ theo bộ phận' })).toBeInTheDocument();
    expect(screen.queryByRole('tabpanel', { name: 'Báo cáo' })).not.toBeInTheDocument();
  });

  it('gives the head a report of their own departments on MG-17', async () => {
    const campaign = await openedCampaign('Đợt Kinh doanh');
    const task = campaign.tasks.find((t) => t.kind === 'DEPARTMENT')!;
    signInAsMock(MOCK_EMAILS.manager);

    renderAt(path('MG-17').replace(':taskId', task.id));
    fireEvent.click(await screen.findByRole('tab', { name: 'Báo cáo' }));

    const panel = await screen.findByRole('tabpanel', { name: 'Báo cáo' });
    expect(await within(panel).findByRole('region', { name: 'Tiến độ theo bộ phận' })).toBeInTheDocument();
    expect(within(panel).queryByText(/Toàn công ty/)).not.toBeInTheDocument();
    // the task itself is one click away
    fireEvent.click(screen.getByRole('tab', { name: 'Nhiệm vụ' }));
    expect(await screen.findByRole('tabpanel', { name: 'Nhiệm vụ' })).toBeInTheDocument();
  });

  it('prints the same report as plain markup: header with scope, filters and time, charts without buttons', async () => {
    const campaign = await openedCampaign('Đợt in báo cáo');
    const report = await reportService.get(campaign.id, { includeUnpublished: true });

    const html = renderToStaticMarkup(<ReportDocument report={report} />);
    expect(html).toContain('Đợt in báo cáo');
    expect(html).toContain('Toàn công ty');
    expect(html).toContain('Gồm kết quả chưa công bố');
    expect(html).toMatch(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2} \(giờ Việt Nam\)/);
    for (const title of ['Tiến độ theo bộ phận', 'Mức năng lực trước – sau', 'Phân bố điểm', 'Điểm theo tiêu chí', 'Sau khóa so với sau đánh giá', 'Người cần hỗ trợ']) {
      expect(html).toContain(title);
    }
    expect(html).not.toContain('<button');
  });
});
