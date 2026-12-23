import { useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCoursePaymentHistory } from '@/hooks/use-course-payments';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import type { CoursePaymentFilter, CoursePaymentHistory, CoursePaymentHistoryItem, CoursePaymentMonth } from '@/services/course-payment.service';
import { courseCodeKey } from '@/features/courses/course-code';
import { PaymentReceipt } from '../components/PaymentReceipt';
import { PaymentWheel } from '../components/PaymentWheel';
import { chartMonths, groupByMonth, money, monthTitle, PAYMENT_STATUS_LABELS, shortMoney, vietnamDay } from '../lib/payment-history';
import { PULSE_TOKENS } from '../owner-theme';
import '../owner.css';
import './payment-history.css';

const FILTERS: { value: CoursePaymentFilter | ''; label: string }[] = [
  { value: '', label: 'Tất cả' },
  { value: 'PAID', label: 'Thành công' },
  { value: 'PENDING', label: 'Đang chờ' },
  { value: 'UNPAID', label: 'Không thành công' },
];

const readFilter = (value: string | null) => FILTERS.find((item) => item.value === value && item.value)?.value || undefined;

/** What the wheel shows while a receipt or a month is pointed at. */
interface Spot { codes: string[]; amount: number; note: string; month?: string; paymentId?: string }

function paymentSpot(payment: CoursePaymentHistoryItem): Spot {
  const { day, month, key } = vietnamDay(payment.createdAt);
  const what = payment.status === 'PAID' ? `${payment.lines.length} khóa` : PAYMENT_STATUS_LABELS[payment.status];
  return {
    codes: payment.lines.map((line) => courseCodeKey(line.code)),
    amount: payment.amount,
    note: `${day}/${month} · ${what}`,
    month: payment.status === 'PAID' ? key : undefined,
    paymentId: payment.id,
  };
}

const monthSpot = (month: CoursePaymentMonth): Spot =>
  ({ codes: month.courseCodes, amount: month.amount, note: `${monthTitle(month.month)} · ${month.count} giao dịch`, month: month.month });

/**
 * OW-53 · Lịch sử thanh toán: every course payment of the company as receipts by month, beside the course wheel; pointing at
 * a receipt or a month lights up the courses it bought.
 */
export function PaymentHistoryPage() {
  useUiLanguage();
  const [params, setParams] = useSearchParams();
  const status = readFilter(params.get('status'));
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const history = useCoursePaymentHistory(status, page);
  const data = history.data;
  const [pointed, setPointed] = useState<Spot | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = data?.items.find((item) => item.id === openId);
  const spot = pointed ?? (opened ? paymentSpot(opened) : null);

  const show = (next: { status?: CoursePaymentFilter; page?: number }) => {
    const query = new URLSearchParams();
    if (next.status) query.set('status', next.status);
    if (next.page && next.page > 1) query.set('page', String(next.page));
    setOpenId(null);
    setPointed(null);
    setParams(query);
  };
  const counts: Record<CoursePaymentFilter | '', number | undefined> = {
    '': data && data.paidCount + data.pendingCount + data.unpaidCount,
    PAID: data?.paidCount,
    PENDING: data?.pendingCount,
    UNPAID: data?.unpaidCount,
  };
  const showsPaid = !status || status === 'PAID';

  return (
    <div className="po-owner pay-page" style={PULSE_TOKENS}>
      <header className="pay-header">
        <h1>{translateUi('Lịch sử thanh toán')}</h1>
        <div className="pay-filters" role="group" aria-label={translateUi('Lọc theo trạng thái')}>
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={(status ?? '') === filter.value}
              onClick={() => show({ status: filter.value || undefined })}
            >
              {translateUi(filter.label)}
              {counts[filter.value] !== undefined && <span>{counts[filter.value]}</span>}
            </button>
          ))}
        </div>
      </header>

      {history.isLoading && <div className="pay-stage pay-skeleton" aria-hidden="true"><i /><div><i /><i /><i /></div></div>}

      {history.isError && !data && (
        <div className="pay-stage pay-stage--note">
          <div className="pay-note" role="alert">
            <p>{translateUi('Không tải được lịch sử thanh toán.')}</p>
            <button type="button" className="pay-btn" onClick={() => void history.refetch()}>{translateUi('Tải lại')}</button>
          </div>
        </div>
      )}

      {data && (
        <div className="pay-stage">
          <PaymentPicture data={data} spot={spot} onPoint={setPointed} />
          <section className="pay-feed" aria-label={translateUi('Giao dịch mua khóa học')}>
            {data.items.length === 0 && (
              <EmptyHistory filtered={Boolean(status)} pastTheEnd={data.totalItems > 0} onFirstPage={() => show({ status })} />
            )}
            {groupByMonth(data.items).map((group) => {
              const paid = data.months.find((month) => month.month === group.key);
              return (
                <section key={group.key} className="pay-month" aria-labelledby={`pay-month-${group.key}`}>
                  <div className="pay-month__head">
                    <h2 id={`pay-month-${group.key}`}>{translateUi(monthTitle(group.key))}</h2>
                    {showsPaid && paid && <span title={translateUi('Đã trả trong tháng')}>{money(paid.amount)}</span>}
                  </div>
                  <ul>
                    {group.items.map((payment) => (
                      <PaymentReceipt
                        key={payment.id}
                        payment={payment}
                        open={payment.id === openId}
                        lit={spot !== null && (spot.paymentId ? spot.paymentId === payment.id : payment.status === 'PAID' && spot.month === group.key)}
                        onToggle={() => setOpenId((id) => (id === payment.id ? null : payment.id))}
                        onPoint={() => setPointed(paymentSpot(payment))}
                        onLeave={() => setPointed(null)}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
            {data.totalPages > 1 && data.items.length > 0 && (
              <nav className="pay-pages" aria-label={translateUi('Phân trang')}>
                <button type="button" className="pay-btn" disabled={page <= 1} onClick={() => show({ status, page: page - 1 })}>
                  <ChevronLeft size={16} aria-hidden="true" />{translateUi('Trang trước')}
                </button>
                <span>{translateUi(`Trang ${page}/${data.totalPages}`)}</span>
                <button type="button" className="pay-btn" disabled={page >= data.totalPages} onClick={() => show({ status, page: page + 1 })}>
                  {translateUi('Trang sau')}<ChevronRight size={16} aria-hidden="true" />
                </button>
              </nav>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/** The wheel of what was bought, the total (or the receipt pointed at) in its hub, and the money of the last months. */
function PaymentPicture({ data, spot, onPoint }: { data: CoursePaymentHistory; spot: Spot | null; onPoint: (spot: Spot | null) => void }) {
  const paidCodes = data.months.flatMap((month) => month.courseCodes);
  const months = chartMonths(data.months, new Date());
  const highest = Math.max(...months.map((month) => month.amount), 1);
  return (
    <div className="pay-side">
      <div className="pay-wheel">
        <PaymentWheel paidCodes={paidCodes} ownedCodes={new Set(data.otherCourseCodes)} lit={spot?.codes ?? null} />
        <div className="pay-hub" aria-hidden="true">
          <b>{money(spot?.amount ?? data.totalPaid)}</b>
          <small>{translateUi(spot?.note ?? (data.paidCount > 0 ? `đã trả · ${data.paidCount} giao dịch` : 'đã trả'))}</small>
        </div>
      </div>
      <p className="pay-sr">{translateUi(`Đã trả ${money(data.totalPaid)} qua ${data.paidCount} giao dịch`)}</p>
      <p className="pay-key" aria-hidden="true">
        <span data-state="paid">{translateUi('Đã thanh toán')}</span>
        <span data-state="owned">{translateUi('Đã có')}</span>
        <span data-state="none">{translateUi('Chưa mua')}</span>
      </p>
      {months.length > 0 && (
        <section className="pay-chart" aria-labelledby="pay-chart-title">
          <h2 id="pay-chart-title">{translateUi('Chi theo tháng')}</h2>
          <div className="pay-bars">
            {months.map((month) => {
              const label = `Th ${Number(month.month.slice(5))}`;
              if (month.amount === 0) return <div key={month.month} className="pay-bar"><span className="pay-bar__plot" /><small>{translateUi(label)}</small></div>;
              return (
                <button
                  key={month.month}
                  type="button"
                  className="pay-bar"
                  data-lit={spot?.month === month.month || undefined}
                  data-dim={(spot && spot.month !== month.month) || undefined}
                  aria-label={translateUi(`${monthTitle(month.month)}: ${money(month.amount)}, ${month.count} giao dịch`)}
                  onMouseEnter={() => onPoint(monthSpot(month))}
                  onMouseLeave={() => onPoint(null)}
                  onFocus={() => onPoint(monthSpot(month))}
                  onBlur={() => onPoint(null)}
                >
                  <span className="pay-bar__plot" style={{ '--share': month.amount / highest } as CSSProperties}>
                    <b>{shortMoney(month.amount)}</b><i />
                  </span>
                  <small>{translateUi(label)}</small>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function EmptyHistory({ filtered, pastTheEnd, onFirstPage }: { filtered: boolean; pastTheEnd: boolean; onFirstPage: () => void }) {
  if (pastTheEnd) {
    return (
      <div className="pay-note">
        <p>{translateUi('Trang này không còn giao dịch.')}</p>
        <button type="button" className="pay-btn" onClick={onFirstPage}>{translateUi('Về trang đầu')}</button>
      </div>
    );
  }
  if (filtered) return <div className="pay-note"><p>{translateUi('Không có giao dịch nào ở trạng thái này.')}</p></div>;
  return (
    <div className="pay-note">
      <p>{translateUi('Chưa có giao dịch nào.')}</p>
      <Link to="/enterprise/courses" className="pay-btn pay-btn--primary">{translateUi('Mua khóa học')}</Link>
    </div>
  );
}
