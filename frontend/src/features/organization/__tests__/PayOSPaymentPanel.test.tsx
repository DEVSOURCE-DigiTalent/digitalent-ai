import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PayOSPaymentPanel } from '../components/checkout/PayOSPaymentPanel';
import { bankName, timeLeft } from '../lib/payos-payment';
import type { CoursePayment } from '@/services/course-payment.service';

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,QR') } }));

const pending: CoursePayment = {
  id: 'pay-1',
  orderCode: 17654321000001,
  provider: 'PAYOS',
  status: 'PENDING',
  amount: 1098000,
  currency: 'VND',
  description: 'DTK000001',
  lines: [
    { code: 'M5-I', title: 'Trung cấp lĩnh vực 5', amount: 399000, boughtWith: 'M5-A' },
    { code: 'M5-A', title: 'Nâng cao lĩnh vực 5', amount: 699000 },
  ],
  checkoutUrl: 'https://pay.payos.vn/web/abc',
  qrCode: '00020101021238570010A000000727',
  accountBin: '970422',
  accountNumber: '0123456789',
  accountName: 'CONG TY DIGITALENT',
  expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  createdAt: new Date().toISOString(),
};

const renderPanel = (payment: CoursePayment, handlers = { onCancel: vi.fn(), onRetry: vi.fn() }) => {
  render(<MemoryRouter><PayOSPaymentPanel payment={payment} {...handlers} /></MemoryRouter>);
  return handlers;
};

describe('PayOSPaymentPanel', () => {
  it('shows the code and transfer details payOS returned, and no "I have paid" button', async () => {
    renderPanel(pending);

    expect(await screen.findByAltText(/Mã VietQR thanh toán/)).toHaveAttribute('src', 'data:image/png;base64,QR');
    expect(screen.getByText('MB Bank')).toBeInTheDocument();
    expect(screen.getByText('0123456789')).toBeInTheDocument();
    expect(screen.getByText('DTK000001')).toBeInTheDocument();
    expect(screen.getByText('1.098.000 ₫')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Mở trang thanh toán payOS/ })).toHaveAttribute('href', 'https://pay.payos.vn/web/abc');
    expect(screen.getByText(/Hết hạn sau/)).toBeInTheDocument();
    expect(screen.queryByText(/đã chuyển khoản thành công/i)).not.toBeInTheDocument();
  });

  it('offers a new code once the payment expired', () => {
    const handlers = renderPanel({ ...pending, status: 'EXPIRED', qrCode: null, checkoutUrl: null });

    expect(screen.getByText('Mã thanh toán đã hết hạn')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tạo mã thanh toán mới/ }));
    expect(handlers.onRetry).toHaveBeenCalledTimes(1);
  });

  it('cancels a payment still waiting', async () => {
    const handlers = renderPanel(pending);
    await screen.findByAltText(/Mã VietQR thanh toán/);

    fireEvent.click(screen.getByRole('button', { name: /Hủy giao dịch/ }));
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('payOS helpers', () => {
  it('names the bank of a BIN and counts down to the expiry', () => {
    expect(bankName('970436')).toBe('Vietcombank');
    expect(bankName('999999')).toBe('Ngân hàng (mã 999999)');
    expect(bankName(null)).toBeNull();
    const now = Date.parse('2026-12-07T10:00:00Z');
    expect(timeLeft('2026-12-07T10:29:05Z', now)).toBe('29:05');
    expect(timeLeft('2026-12-07T11:00:01Z', now)).toBe('1:00:01');
    expect(timeLeft('2026-12-07T09:59:59Z', now)).toBeNull();
  });
});
