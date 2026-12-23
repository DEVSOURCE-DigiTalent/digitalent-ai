import type { CoursePaymentHistoryItem, CoursePaymentMonth } from '@/services/course-payment.service';
import { courseCodeKey } from '@/features/courses/course-code';

/** Pure helpers of the payment history page (OW-53). A payment is dated in Vietnam time, like the server's months. */

const CHART_MONTHS = 6;
const LEVEL_OF_LETTER: Record<string, number> = { F: 1, I: 2, A: 3 };
const VIETNAM_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });

export const PAYMENT_STATUS_LABELS: Record<CoursePaymentHistoryItem['status'], string> = {
  PAID: 'Đã thanh toán',
  PENDING: 'Chờ chuyển khoản',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Hết hạn',
  FAILED: 'Không tạo được mã',
};

export const money = (value: number) => `${value.toLocaleString('vi-VN')} ₫`;

/** Where a course sits on the wheel: domain 1–6, level 1–3. */
export function courseSlot(code: string): { domain: number; level: number } | null {
  const match = /^M([1-6])-([FIA])$/.exec(courseCodeKey(code));
  return match && { domain: Number(match[1]), level: LEVEL_OF_LETTER[match[2]] };
}

export const slotCode = (domain: number, level: number) => `M${domain}-${'FIA'[level - 1]}`;

export function vietnamDay(instant: string | Date) {
  const [year, month, day] = VIETNAM_DATE.format(new Date(instant)).split('-');
  return { day, month: Number(month), year: Number(year), key: `${year}-${month}` };
}

/** "2026-12" → "Tháng 12/2026". */
export function monthTitle(key: string): string {
  const [year, month] = key.split('-');
  return `Tháng ${Number(month)}/${year}`;
}

export interface PaymentGroup { key: string; items: CoursePaymentHistoryItem[] }

/** The page's payments by month, in the order of the list (newest first). */
export function groupByMonth(items: CoursePaymentHistoryItem[]): PaymentGroup[] {
  return items.reduce<PaymentGroup[]>((groups, item) => {
    const { key } = vietnamDay(item.createdAt);
    const last = groups.at(-1);
    return last?.key === key
      ? [...groups.slice(0, -1), { key, items: [...last.items, item] }]
      : [...groups, { key, items: [item] }];
  }, []);
}

function shiftMonth(key: string, by: number): string {
  const [year, month] = key.split('-').map(Number);
  const index = year * 12 + month - 1 + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Six months up to now, the empty ones too; up to the last month paid when nothing was paid in those six. */
export function chartMonths(months: CoursePaymentMonth[], now: Date): CoursePaymentMonth[] {
  if (months.length === 0) return [];
  const current = vietnamDay(now).key;
  const lastPaid = months[months.length - 1].month;
  const end = lastPaid > shiftMonth(current, -CHART_MONTHS) ? current : lastPaid;
  return Array.from({ length: CHART_MONTHS }, (_, index) => {
    const month = shiftMonth(end, index - CHART_MONTHS + 1);
    return months.find((item) => item.month === month) ?? { month, amount: 0, count: 0, courseCodes: [] };
  });
}

/** 399.000 → 399k, 1.098.000 → 1,1tr. */
export function shortMoney(amount: number): string {
  if (amount < 1_000_000) return `${Math.round(amount / 1000)}k`;
  return `${(Math.round(amount / 100_000) / 10).toLocaleString('vi-VN')}tr`;
}

export const minutesLeft = (expiresAt: string, now: number) => Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 60_000));
