import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PaymentHistoryPage } from '../pages/PaymentHistoryPage';
import type { CoursePaymentHistory, CoursePaymentHistoryItem } from '@/services/course-payment.service';

const mocks = vi.hoisted(() => ({
  history: vi.fn(),
  refetch: vi.fn(),
  result: { data: undefined as unknown, isLoading: false, isError: false },
}));

vi.mock('@/hooks/use-course-payments', () => ({
  PAYMENT_HISTORY_PAGE_SIZE: 10,
  useCoursePaymentHistory: (...args: unknown[]) => {
    mocks.history(...args);
    return { ...mocks.result, refetch: mocks.refetch };
  },
}));

const item = (over: Partial<CoursePaymentHistoryItem>): CoursePaymentHistoryItem => ({
  id: 'p1', orderCode: 26122300000001, provider: 'PAYOS', status: 'PAID', amount: 699000, paidAmount: 699000,
  description: 'DTK000001', lines: [{ code: 'M6-A', title: 'Ứng dụng AI nâng cao', amount: 699000 }],
  buyerName: 'Nguyễn An', buyerEmail: 'an@example.com', createdByName: 'Trần Chủ',
  createdAt: '2026-12-23T02:00:00Z', expiresAt: '2026-12-23T02:30:00Z', paidAt: '2026-12-23T02:05:00Z', ...over,
});

const page = (items: CoursePaymentHistoryItem[], over: Partial<CoursePaymentHistory> = {}): CoursePaymentHistory => ({
  items, pageIndex: 1, pageSize: 10, totalItems: items.length, totalPages: 1,
  totalPaid: 699000, paidCount: 1, pendingCount: 1, unpaidCount: 0,
  months: [{ month: '2026-12', amount: 699000, count: 1, courseCodes: ['M6-A'] }], otherCourseCodes: ['M1-I'], ...over,
});

const renderPage = (entry = '/enterprise/courses/payments') =>
  render(<MemoryRouter initialEntries={[entry]}><PaymentHistoryPage /></MemoryRouter>);

describe('Payment history page', () => {
  beforeEach(() => {
    mocks.history.mockClear();
    mocks.refetch.mockClear();
    mocks.result = { data: page([item({}), item({ id: 'p2', orderCode: 26122300000002, status: 'PENDING', paidAt: null, paidAmount: null })]), isLoading: false, isError: false };
  });

  it('lists each payment with its courses, amount and status, and the money already paid', () => {
    renderPage();

    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('Ứng dụng AI nâng cao')).toBeInTheDocument();
    expect(within(rows[0]).getByText('699.000 ₫')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Đã thanh toán')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Chờ chuyển khoản')).toBeInTheDocument();
    expect(screen.getByText(/Đã trả 699\.000 ₫ qua 1 giao dịch/)).toBeInTheDocument();
  });

  it('opens a payment to show who started it and, while waiting, the way to pay it', () => {
    renderPage();
    expect(screen.queryByText('Trần Chủ')).not.toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: /Xem chi tiết giao dịch/ });

    fireEvent.click(buttons[1]);

    expect(buttons[1]).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Trần Chủ')).toBeInTheDocument();
    expect(screen.getByText('26122300000002')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tiếp tục thanh toán' }))
      .toHaveAttribute('href', '/enterprise/courses/checkout?payment=p2');
  });

  it('offers to go on paying without opening the receipt', () => {
    renderPage();

    expect(screen.getByRole('link', { name: 'Tiếp tục thanh toán' })).toHaveAttribute('href', '/enterprise/courses/checkout?payment=p2');
  });

  it('groups the receipts by month with the money paid in it', () => {
    mocks.result.data = page([item({}), item({ id: 'p0', createdAt: '2026-11-14T02:00:00Z' })], {
      months: [{ month: '2026-11', amount: 399000, count: 1, courseCodes: ['M1-I'] }, { month: '2026-12', amount: 1098000, count: 1, courseCodes: ['M6-A'] }],
    });
    renderPage();

    expect(within(screen.getByRole('region', { name: /Tháng 12\/2026/ })).getByText('1.098.000 ₫')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: /Tháng 11\/2026/ })).getAllByRole('listitem')).toHaveLength(1);
  });

  it('lights on the wheel the courses of the receipt under the pointer, then goes back to everything paid', () => {
    const { container } = renderPage();
    const lit = () => [...container.querySelectorAll('[data-code][data-on]')].map((path) => path.getAttribute('data-code'));
    const state = (code: string) => container.querySelector(`[data-code="${code}"]`)?.getAttribute('data-state');
    expect([state('M6-A'), state('M1-I'), state('M1-F'), state('M2-A')]).toEqual(['paid', 'owned', 'owned', 'none']);
    expect(lit()).toEqual([]);

    fireEvent.mouseEnter(screen.getAllByRole('listitem')[0]);
    expect(lit()).toEqual(['M6-A']);

    fireEvent.mouseLeave(screen.getAllByRole('listitem')[0]);
    expect(lit()).toEqual([]);
  });

  it('lights the courses bought in a month from its bar', () => {
    const { container } = renderPage();

    fireEvent.focus(screen.getByRole('button', { name: /Tháng 12\/2026: 699\.000 ₫/ }));

    expect(container.querySelector('[data-code][data-on]')).toHaveAttribute('data-code', 'M6-A');
  });

  it('filters by status and keeps the choice in the address', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: /Đang chờ/ }));

    expect(mocks.history).toHaveBeenLastCalledWith('PENDING', 1);
    expect(screen.getByRole('button', { name: /Đang chờ/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('reads the status and the page from the address', () => {
    renderPage('/enterprise/courses/payments?status=UNPAID&page=3');

    expect(mocks.history).toHaveBeenLastCalledWith('UNPAID', 3);
  });

  it('says there is no payment yet and where to buy', () => {
    mocks.result = { data: page([], { totalPaid: 0, paidCount: 0, pendingCount: 0, months: [], otherCourseCodes: [] }), isLoading: false, isError: false };
    renderPage();

    expect(screen.getByText('Chưa có giao dịch nào.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mua khóa học' })).toHaveAttribute('href', '/enterprise/courses');
  });

  it('offers to load again when the history cannot be read', () => {
    mocks.result = { data: undefined, isLoading: false, isError: true };
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Tải lại' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Không tải được lịch sử thanh toán.');
    expect(mocks.refetch).toHaveBeenCalled();
  });
});
