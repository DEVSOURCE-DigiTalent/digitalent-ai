import { FEEDBACK_CRITERIA, type FeedbackItem } from '@/services/feedback.service';
import type { CsvCell } from '@/features/platform/components/csv';

/** What the page knows and this file does not: ticket codes, area names, status labels and the date format. */
export interface FeedbackCsvContext {
  isBug: boolean;
  ticketCode: (item: FeedbackItem) => string;
  moduleLabel: (item: FeedbackItem) => string;
  statusLabel: (status: FeedbackItem['status']) => string;
  formatDateTime: (iso: string) => string;
}

const PERSONAL_ACCOUNT = 'Tài khoản cá nhân';

const BUG_HEADER = [
  'Mã sự cố', 'Thời gian', 'Người gửi', 'Email', 'Tiêu đề', 'Khu vực', 'Mô tả', 'Đường dẫn lỗi', 'Tổ chức', 'Trạng thái',
  'Phản hồi admin',
];

const FEEDBACK_HEADER = [
  'Mã phản hồi', 'Thời gian', 'Người gửi', 'Email', 'Tiêu đề', 'Mô tả', 'Đánh giá (sao)',
  ...FEEDBACK_CRITERIA.map(({ label }) => label), 'Tổ chức', 'Trạng thái', 'Phản hồi admin',
];

/**
 * Header and rows for the feedback / bug export. Cells stay raw values: quoting and the guard against spreadsheet
 * formulas (user text may start with = + - @) belong to `toCsv` / `downloadCsv`, which every export goes through.
 */
export function feedbackCsvTable(
  items: readonly FeedbackItem[],
  context: FeedbackCsvContext,
): { header: string[]; rows: CsvCell[][] } {
  const { isBug, ticketCode, moduleLabel, statusLabel, formatDateTime } = context;

  const rows = items.map((item): CsvCell[] => {
    const who: CsvCell[] = [ticketCode(item), formatDateTime(item.createdAt), item.userName, item.userEmail, item.title];
    const org = item.organizationName ?? PERSONAL_ACCOUNT;
    const tail: CsvCell[] = [org, statusLabel(item.status), item.adminNote];

    const cells = isBug
      ? [...who, moduleLabel(item), item.description, item.pageUrl, ...tail]
      : [...who, item.description, item.rating, ...FEEDBACK_CRITERIA.map(({ key }) => item[key]), ...tail];
    return cells.map((cell) => cell ?? '');
  });

  return { header: isBug ? BUG_HEADER : FEEDBACK_HEADER, rows };
}
