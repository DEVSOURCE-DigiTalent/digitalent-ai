import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Scene7RegistrationCta } from '@/features/public/pulse-landing/Scene7RegistrationCta';
import { TrialRegisterPage } from '../enterprise-trial/PublicTrialPages';

const api = vi.hoisted(() => ({ readiness: vi.fn(), register: vi.fn() }));
vi.mock('@/services/enterprise-trial.service', () => ({ enterpriseTrialService: api }));

const COMPANY = {
  organizationName: 'Công ty Sao Bắc',
  ownerName: 'Lê Minh',
  email: 'minh@saobac.test',
  industry: 'Giáo dục',
  customIndustry: '',
  size: '21-100',
};

function Address() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{pathname + search}</output>;
}

function mount(entry: string | { pathname: string; state: unknown }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Address />
        <Routes>
          <Route path="/business" element={<Scene7RegistrationCta />} />
          <Route path="/business/try" element={<TrialRegisterPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = (label: string, option: string) => {
  fireEvent.click(screen.getByRole('button', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));

describe('company details typed on the landing page', () => {
  beforeEach(() => {
    cleanup();
    vi.resetAllMocks();
    api.readiness.mockResolvedValue({ data: { success: true, data: { canRegister: true, missingReasons: [] }, message: '', errors: [] } });
  });

  it('go on to the password step, are kept for editing and never show in the address', async () => {
    mount('/business');
    type('Tên doanh nghiệp', COMPANY.organizationName);
    type('Người liên hệ', COMPANY.ownerName);
    type('Email công việc', COMPANY.email);
    pick('Ngành', 'Khác');
    type('Ngành nghề cụ thể', 'Thủ công mỹ nghệ');
    pick('Quy mô', '21-100 nhân sự');
    next();

    expect(await screen.findByLabelText('Mật khẩu')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent(/^\/business\/try$/);
    expect(screen.getByText(COMPANY.organizationName)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sửa' }));
    expect(screen.getByLabelText('Người liên hệ')).toHaveValue(COMPANY.ownerName);
    expect(screen.getByLabelText('Email công việc')).toHaveValue(COMPANY.email);
    expect(screen.getByLabelText('Ngành nghề cụ thể')).toHaveValue('Thủ công mỹ nghệ');
    expect(screen.getByRole('button', { name: 'Quy mô' })).toHaveTextContent('21-100 nhân sự');
  });

  it('are checked there with the same rules, starting at the first field to fix', () => {
    mount('/business');
    type('Tên doanh nghiệp', COMPANY.organizationName);
    type('Email công việc', 'minh@saobac');
    next();
    expect(screen.getByTestId('address')).toHaveTextContent('/business');
    expect(screen.getAllByRole('alert').map((item) => item.textContent)).toEqual([
      'Nhập họ và tên người liên hệ.',
      'Email công việc chưa đúng định dạng.',
      'Chọn ngành hoạt động.',
      'Chọn quy mô nhân sự.',
    ]);
    expect(screen.getByLabelText('Người liên hệ')).toHaveFocus();
  });

  it('show the same steps as the sign-up page, on the first one', () => {
    mount('/business');
    const steps = within(screen.getByRole('navigation', { name: 'Tiến trình tạo tài khoản dùng thử' })).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual(['1Thông tin', '2Mật khẩu', '3Xác minh']);
    expect(steps[0]).toHaveAttribute('aria-current', 'step');
  });

  it('stay on the first step of the sign-up page when something is missing or not a known choice', async () => {
    mount({ pathname: '/business/try', state: { trialCompany: { ...COMPANY, size: '50-200' } } });
    expect(await screen.findByLabelText('Tên doanh nghiệp')).toHaveValue(COMPANY.organizationName);
    expect(screen.getByRole('button', { name: 'Quy mô' })).toHaveTextContent('Chọn quy mô');
  });

  it.each([null, 'x', { trialCompany: 5 }, { trialCompany: { email: { a: 1 } } }])('ignores a route state that is not its own: %j', async (state) => {
    mount({ pathname: '/business/try', state });
    expect(await screen.findByLabelText('Tên doanh nghiệp')).toHaveValue('');
    expect(screen.getByLabelText('Email công việc')).toHaveValue('');
  });
});
