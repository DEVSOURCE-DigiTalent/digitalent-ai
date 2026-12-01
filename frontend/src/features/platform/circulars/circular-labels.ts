import type { CircularDetail, CircularStatus } from '@/services/platform-circulars.service';

/** How PA-19 names a circular's state: companies choose only the ones "Đang dùng". */
export const CIRCULAR_STATUS: Record<CircularStatus, { label: string; tone: 'draft' | 'live' | 'off' }> = {
  DRAFT: { label: 'Đang soạn', tone: 'draft' },
  PUBLISHED: { label: 'Đang dùng', tone: 'live' },
  ARCHIVED: { label: 'Ngừng dùng', tone: 'off' },
};

/** "dd/mm/yyyy" from "yyyy-mm-dd" (a date without time: no time zone shift). */
export function formatDay(value: string | null | undefined): string {
  if (!value) return '';
  const [y, m, d] = value.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : value;
}

/** "6 miền · 24 năng lực · 421 yêu cầu" */
export function countsLabel(c: { domains: number; competencies: number; outcomes: number }): string {
  return `${c.domains} miền · ${c.competencies} năng lực · ${c.outcomes.toLocaleString('vi-VN')} yêu cầu`;
}

/** Who a save of a published circular reaches. */
export function liveNote(c: Pick<CircularDetail, 'isDefault' | 'companiesChoosing'>): string {
  const chose = c.companiesChoosing > 0 ? `${c.companiesChoosing} công ty đã chọn thông tư này` : null;
  if (c.isDefault) {
    return `Đang dùng và là mặc định: bấm "Lưu" là áp dụng cho lần quét sau của mọi công ty chưa chọn thông tư khác${chose ? ` và ${chose}` : ''}.`;
  }
  return chose
    ? `Đang dùng: bấm "Lưu" là áp dụng cho lần quét sau của ${chose}.`
    : 'Đang dùng: chưa công ty nào chọn thông tư này; bấm "Lưu" là áp dụng ngay.';
}
