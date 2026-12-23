import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronDown } from 'lucide-react';
import { domainColors, domainIcon, domainShort } from '@/features/pulse-employee/components/domain-identity';
import { translateUi } from '@/lib/i18n';
import { formatDateTime } from '@/lib/utils';
import type { CoursePaymentHistoryItem, CoursePaymentLine } from '@/services/course-payment.service';
import { levelName } from './course-tree';
import { courseSlot, minutesLeft, money, PAYMENT_STATUS_LABELS, vietnamDay } from '../lib/payment-history';

/** Courses shown on a closed receipt; the opened one lists them all with their price. */
const SHOWN_COURSES = 3;
const COUNTDOWN_TICK_MS = 20_000;

/** The stub takes the colours of the domains the payment bought. */
function stubStyle(payment: CoursePaymentHistoryItem): CSSProperties | undefined {
  if (payment.status !== 'PAID') return undefined;
  const domains = [...new Set(payment.lines.map((line) => courseSlot(line.code)?.domain))].filter((d) => d !== undefined);
  if (domains.length === 0) return undefined;
  const tints = domains.map((domain) => `color-mix(in srgb, ${domainColors(domain)[0]} var(--pay-tint), var(--pay-ticket))`);
  return { background: tints.length > 1 ? `linear-gradient(160deg, ${tints.join(', ')})` : tints[0] };
}

/** One payment as a receipt: date stub, courses, amount, status; the arrow (the whole receipt is its target) opens the detail. */
export function PaymentReceipt({ payment, open, lit, onToggle, onPoint, onLeave }: {
  payment: CoursePaymentHistoryItem;
  open: boolean;
  lit: boolean;
  onToggle: () => void;
  onPoint: () => void;
  onLeave: () => void;
}) {
  const detailId = `pay-detail-${payment.id}`;
  const { day, month } = vietnamDay(payment.createdAt);
  const more = payment.lines.length - SHOWN_COURSES;
  return (
    <li
      className={`pay-tk is-${payment.status.toLowerCase()}`}
      data-lit={lit || undefined}
      onMouseEnter={onPoint}
      onMouseLeave={onLeave}
      onFocus={onPoint}
      onBlur={onLeave}
    >
      <time className="pay-tk__stub" dateTime={payment.createdAt} style={stubStyle(payment)}>
        <b>{day}</b><span>{translateUi(`Th ${month}`)}</span>
      </time>
      <div className="pay-tk__body">
        <div className="pay-tk__main">
          <div className="pay-tk__courses">
            {payment.lines.slice(0, SHOWN_COURSES).map((line) => <CourseLine key={line.code} line={line} />)}
            {more > 0 && <small className="pay-tk__more">{translateUi(`+${more} khóa khác`)}</small>}
          </div>
          <div className="pay-tk__money">
            <strong>{money(payment.amount)}</strong>
            <span className="pay-status">
              {payment.status === 'PAID' && <Check size={14} strokeWidth={3} aria-hidden="true" />}
              {translateUi(PAYMENT_STATUS_LABELS[payment.status])}
            </span>
            {payment.status === 'PENDING' && <Countdown expiresAt={payment.expiresAt} />}
          </div>
          <button
            type="button"
            className="pay-toggle"
            aria-expanded={open}
            aria-controls={open ? detailId : undefined}
            aria-label={translateUi(`Xem chi tiết giao dịch ${payment.orderCode}`)}
            onClick={onToggle}
          >
            <ChevronDown size={18} aria-hidden="true" />
          </button>
        </div>
        {payment.status === 'PENDING' && (
          <Link to={`/enterprise/courses/checkout?payment=${payment.id}`} className="pay-btn pay-btn--primary pay-tk__go">
            {translateUi('Tiếp tục thanh toán')}
          </Link>
        )}
        {open && <PaymentDetail id={detailId} payment={payment} />}
      </div>
    </li>
  );
}

function CourseLine({ line }: { line: CoursePaymentLine }) {
  const slot = courseSlot(line.code);
  const Icon = domainIcon(slot?.domain ?? 1);
  const [from, to] = domainColors(slot?.domain ?? 1);
  return (
    <div className="pay-course">
      <span className="pay-course__icon" style={{ '--a': from, '--b': to } as CSSProperties} aria-hidden="true"><Icon size={17} /></span>
      <span>
        <b>{line.title}</b>
        {slot && <small>{`${translateUi(domainShort(slot.domain, ''))} · ${translateUi(levelName(slot.level))}`}</small>}
      </span>
    </div>
  );
}

function Countdown({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), COUNTDOWN_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = minutesLeft(expiresAt, now);
  return <small className="pay-tk__left">{translateUi(minutes > 0 ? `Còn ${minutes} phút` : 'Đã quá hạn')}</small>;
}

function PaymentDetail({ id, payment }: { id: string; payment: CoursePaymentHistoryItem }) {
  const facts: [string, string | number | null | undefined][] = [
    ['Mã đơn', payment.orderCode],
    ['Tạo lúc', formatDateTime(payment.createdAt)],
    ['Thanh toán lúc', payment.paidAt && formatDateTime(payment.paidAt)],
    ['Hạn chuyển khoản', payment.status === 'PENDING' ? formatDateTime(payment.expiresAt) : null],
    ['Hủy lúc', payment.cancelledAt && formatDateTime(payment.cancelledAt)],
    ['Lý do hủy', payment.status === 'CANCELLED' ? payment.cancelReason : null],
    ['Người tạo giao dịch', payment.createdByName],
    ['Người liên hệ', [payment.buyerName, payment.buyerEmail].filter(Boolean).join(' · ')],
    ['Cách thanh toán', translateUi(payment.provider === 'PAYOS' ? 'Chuyển khoản QR qua payOS' : 'Không qua cổng thanh toán')],
    ['Nội dung chuyển khoản', payment.provider === 'PAYOS' ? payment.description : null],
    ['Số tiền đã nhận', payment.paidAmount && payment.paidAmount !== payment.amount ? money(payment.paidAmount) : null],
  ];
  return (
    <div className="pay-detail" id={id}>
      {payment.lines.length > 1 && (
        <table>
          <caption className="pay-sr">{translateUi('Khóa học trong giao dịch')}</caption>
          <tbody>
            {payment.lines.map((line) => (
              <tr key={line.code}>
                <th scope="row">
                  {line.title}
                  {line.boughtWith && <small>{translateUi('Mua kèm khóa Nâng cao')}</small>}
                </th>
                <td>{money(line.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl>
        {facts.filter(([, value]) => value).map(([label, value]) => (
          <div key={label}><dt>{translateUi(label)}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </div>
  );
}
