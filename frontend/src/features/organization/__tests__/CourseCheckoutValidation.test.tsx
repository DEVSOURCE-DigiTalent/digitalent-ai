import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CourseCheckoutPage } from '../pages/CourseCheckoutPage';

// The page re-initializes its cart when the catalog object changes, so the mocks must return stable objects.
const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  toastError: vi.fn(),
  catalog: {
    isLoading: false,
    data: { items: [{ id: 'c-i', code: 'M1-I', title: 'Trung cấp lĩnh vực 1', price: 399000, isPurchased: false, hasLicense: false }] },
  },
  mutation: { mutateAsync: vi.fn(), isPending: false },
  idle: { mutateAsync: vi.fn(), isPending: false },
  noPayment: { data: undefined },
  org: { data: { name: 'Công ty ABC' } },
  state: { user: { fullName: 'Nguyễn Văn A', email: 'owner@digitalent.ai', organization: { name: 'Công ty ABC' } } },
}));
mocks.mutation.mutateAsync = mocks.mutateAsync;

vi.mock('sonner', () => ({
  toast: { error: mocks.toastError, success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/hooks/use-assignments', () => ({ useCourseCatalog: () => mocks.catalog }));
vi.mock('@/hooks/use-course-payments', () => ({
  useCreateCoursePayment: () => mocks.mutation,
  useCancelCoursePayment: () => mocks.idle,
  useCoursePayment: () => mocks.noPayment,
}));
vi.mock('@/hooks/use-organization', () => ({ useOrganization: () => mocks.org }));
vi.mock('@/hooks/use-current-user', () => ({
  useCurrentUser: (select: (state: unknown) => unknown) => select(mocks.state),
}));

const renderPage = () =>
  render(<MemoryRouter initialEntries={['/enterprise/courses/checkout?courses=M1-I']}><CourseCheckoutPage /></MemoryRouter>);

const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const proceed = () => fireEvent.click(screen.getByRole('button', { name: /Ký duyệt & Mở thanh toán/ }));

describe('Checkout buyer form validation', () => {
  beforeEach(() => {
    mocks.mutateAsync.mockReset();
    mocks.toastError.mockReset();
  });

  it('does not ask whether to issue a VAT invoice', async () => {
    renderPage();
    await screen.findByLabelText(/Số điện thoại liên hệ/);
    expect(screen.queryByText(/Hóa đơn điện tử VAT/)).not.toBeInTheDocument();
  });

  it('shows the error under the phone field, marks it invalid and does not create a payment', async () => {
    renderPage();
    const phone = await screen.findByLabelText(/Số điện thoại liên hệ/);
    fireEvent.change(phone, { target: { value: '12345' } });

    proceed();

    expect(await screen.findByText('Số điện thoại không hợp lệ.')).toBeInTheDocument();
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(phone).toHaveAccessibleDescription('Số điện thoại không hợp lệ.');
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('shows the email error under the email field for an address without a dot in the domain', async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText(/Email nhận hợp đồng/), { target: { value: 'a@b' } });
    fireEvent.change(field(/Số điện thoại liên hệ/), { target: { value: '0912345678' } });

    proceed();

    expect(await screen.findByText('Email không hợp lệ.')).toBeInTheDocument();
    expect(field(/Email nhận hợp đồng/)).toHaveAttribute('aria-invalid', 'true');
    expect(field(/Số điện thoại liên hệ/)).not.toHaveAttribute('aria-invalid', 'true');
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('names every empty field at once and focuses the first one', async () => {
    renderPage();
    const name = await screen.findByLabelText(/Họ và tên người đại diện/);
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.change(field(/Số điện thoại liên hệ/), { target: { value: '' } });
    fireEvent.change(field(/Email nhận hợp đồng/), { target: { value: '' } });

    proceed();

    expect(await screen.findByText('Nhập họ và tên người đại diện.')).toBeInTheDocument();
    expect(screen.getByText('Nhập số điện thoại liên hệ.')).toBeInTheDocument();
    expect(screen.getByText('Nhập email nhận hợp đồng.')).toBeInTheDocument();
    expect(name).toHaveFocus();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('refuses a name or email longer than the API accepts', async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText(/Họ và tên người đại diện/), { target: { value: 'A'.repeat(201) } });
    fireEvent.change(field(/Số điện thoại liên hệ/), { target: { value: '0912345678' } });

    proceed();

    expect(await screen.findByText('Họ và tên tối đa 200 ký tự.')).toBeInTheDocument();
  });

  it('clears an error once the value is corrected, and goes on to the next step (signing)', async () => {
    renderPage();
    const phone = await screen.findByLabelText(/Số điện thoại liên hệ/);
    fireEvent.change(phone, { target: { value: '12345' } });
    proceed();
    expect(await screen.findByText('Số điện thoại không hợp lệ.')).toBeInTheDocument();

    fireEvent.change(phone, { target: { value: '0912345678' } });
    expect(screen.queryByText('Số điện thoại không hợp lệ.')).not.toBeInTheDocument();
    expect(phone).not.toHaveAttribute('aria-invalid', 'true');

    proceed();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringMatching(/ký online/));
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });
});
