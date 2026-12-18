import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { Ban, Clock3, Copy, ExternalLink, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';
import type { CoursePayment } from '@/services/course-payment.service';
import { bankName, timeLeft } from '../../lib/payos-payment';

const money = (value: number) => `${value.toLocaleString('vi-VN')} ₫`;

const CLOSED_TEXT: Record<'CANCELLED' | 'EXPIRED' | 'FAILED', { title: string; body: string }> = {
  CANCELLED: { title: 'Giao dịch đã hủy', body: 'Mã thanh toán này không dùng được nữa. Chưa có khoản tiền nào được ghi nhận.' },
  EXPIRED: { title: 'Mã thanh toán đã hết hạn', body: 'Chưa nhận được tiền trước khi mã hết hạn. Tạo mã mới để thanh toán.' },
  FAILED: { title: 'Chưa tạo được mã thanh toán', body: 'Cổng payOS chưa tạo được mã. Thử lại sau ít phút.' },
};

function useQrImage(payload?: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setSrc(null);
    if (!payload) return;
    QRCode.toDataURL(payload, { margin: 1, width: 320, errorCorrectionLevel: 'M' })
      .then((url) => { if (active) setSrc(url); })
      .catch(() => { if (active) setSrc(null); });
    return () => { active = false; };
  }, [payload]);
  return src;
}

function useNow(enabled: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return now;
}

interface Props {
  payment: CoursePayment;
  /** Gives up the payment still waiting (cancels the payOS link too). */
  onCancel: () => void;
  cancelling?: boolean;
  /** Makes a new code for the same courses (after a cancel, an expiry or a failure). */
  onRetry: () => void;
  retrying?: boolean;
}

/**
 * The payOS step of the checkout: the VietQR code and transfer details payOS returned, a countdown to the link's
 * expiry and the live status. There is no "I have paid" button: the page moves on by itself when payOS confirms.
 */
export function PayOSPaymentPanel({ payment, onCancel, cancelling, onRetry, retrying }: Props) {
  const waiting = payment.status === 'PENDING';
  const qr = useQrImage(waiting ? payment.qrCode : null);
  const now = useNow(waiting);
  const left = timeLeft(payment.expiresAt, now);

  const copy = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => toast.success(`Đã sao chép ${label}`),
      () => toast.error('Không sao chép được, hãy chọn và sao chép thủ công.'),
    );
  };

  if (!waiting) {
    const closed = CLOSED_TEXT[payment.status as keyof typeof CLOSED_TEXT];
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-5" role="status">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600">
            {payment.status === 'FAILED' ? <TriangleAlert className="size-5" /> : <Ban className="size-5" />}
          </span>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900">{closed?.title ?? 'Giao dịch đã đóng'}</h2>
            <p className="text-sm text-slate-600">{closed?.body}</p>
            {payment.cancelReason && payment.status === 'CANCELLED' && (
              <p className="text-xs text-slate-500">Lý do: {payment.cancelReason}</p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-md hover:brightness-105 disabled:opacity-60"
            style={{ background: 'var(--po-accent)' }}
          >
            {retrying ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            <span>{retrying ? 'Đang tạo mã…' : 'Tạo mã thanh toán mới'}</span>
          </button>
          <Link
            to="/enterprise/courses"
            className="inline-flex items-center rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Về trang Khóa học
          </Link>
        </div>
      </div>
    );
  }

  const bank = bankName(payment.accountBin);
  const rows: { label: string; value: string; copyLabel?: string; strong?: boolean }[] = [
    ...(bank ? [{ label: 'Ngân hàng', value: bank }] : []),
    ...(payment.accountName ? [{ label: 'Chủ tài khoản', value: payment.accountName }] : []),
    ...(payment.accountNumber ? [{ label: 'Số tài khoản', value: payment.accountNumber, copyLabel: 'số tài khoản' }] : []),
    { label: 'Số tiền', value: money(payment.amount), copyLabel: 'số tiền', strong: true },
    { label: 'Nội dung chuyển khoản', value: payment.description, copyLabel: 'nội dung chuyển khoản', strong: true },
  ];

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Quét mã VietQR để thanh toán</h2>
          <p className="text-xs text-slate-500">Mở ứng dụng ngân hàng, chọn Quét mã QR. Số tiền và nội dung đã có sẵn trong mã.</p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800"
          aria-live="polite"
        >
          <Clock3 className="size-3.5" />
          {left ? `Hết hạn sau ${left}` : 'Đang kiểm tra hạn…'}
        </span>
      </div>

      <div className="flex flex-col items-center gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          {qr ? (
            <img src={qr} alt={`Mã VietQR thanh toán ${money(payment.amount)}`} className="size-56 sm:size-64" />
          ) : (
            <div className="grid size-56 sm:size-64 place-items-center text-xs text-slate-400">
              <Loader2 className="size-5 animate-spin" />
            </div>
          )}
        </div>
        {payment.checkoutUrl && (
          <a
            href={payment.checkoutUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:underline"
          >
            <ExternalLink className="size-3.5" />
            Mở trang thanh toán payOS
          </a>
        )}
      </div>

      <dl className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">{row.label}</dt>
            <dd className="flex items-center gap-2 text-right">
              <span className={row.strong ? 'font-mono text-sm font-extrabold text-slate-900' : 'font-semibold text-slate-900'}>
                {row.value}
              </span>
              {row.copyLabel && (
                <button
                  type="button"
                  onClick={() => copy(row.label === 'Số tiền' ? String(payment.amount) : row.value, row.copyLabel!)}
                  className="rounded p-1 text-slate-400 hover:text-slate-800"
                  aria-label={`Sao chép ${row.copyLabel}`}
                >
                  <Copy className="size-3.5" />
                </button>
              )}
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900" role="status">
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
        </span>
        <span>Đang chờ tiền về. Trang tự chuyển sang bước tiếp theo khi payOS báo đã nhận tiền.</span>
      </div>

      <div className="flex justify-start">
        <button
          type="button"
          onClick={onCancel}
          disabled={cancelling}
          className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
        >
          {cancelling ? 'Đang hủy…' : 'Hủy giao dịch, sửa đơn'}
        </button>
      </div>
    </div>
  );
}
