import { describe, expect, it } from 'vitest';
import type { FeedbackItem } from '@/services/feedback.service';
import { toCsv } from '@/features/platform/components/csv';
import { feedbackCsvTable, type FeedbackCsvContext } from '../lib/feedback-csv';

const item = (overrides: Partial<FeedbackItem> = {}): FeedbackItem => ({
  id: 'f1',
  type: 'FEEDBACK',
  title: 'Tiêu đề',
  description: 'Mô tả',
  status: 'OPEN',
  createdAt: '2026-12-01T03:00:00Z',
  userName: 'An',
  userEmail: 'an@example.com',
  organizationName: 'Công ty A',
  ...overrides,
});

const context = (isBug: boolean): FeedbackCsvContext => ({
  isBug,
  ticketCode: () => 'FB-0001',
  moduleLabel: () => 'Học tập',
  statusLabel: (status) => (status === 'OPEN' ? 'Chờ xử lý' : status),
  formatDateTime: () => '01/12/2026 10:00',
});

describe('feedbackCsvTable', () => {
  it('builds a feedback row with ratings and the status label', () => {
    const { header, rows } = feedbackCsvTable(
      [item({ rating: 4, usabilityRating: 5, learningContentRating: null, reportingRating: 3, adminNote: 'Đã ghi nhận' })],
      context(false),
    );

    expect(header).toEqual([
      'Mã phản hồi', 'Thời gian', 'Người gửi', 'Email', 'Tiêu đề', 'Mô tả', 'Đánh giá (sao)',
      'Mức độ dễ sử dụng', 'Chất lượng nội dung học', 'Theo dõi và báo cáo', 'Tổ chức', 'Trạng thái', 'Phản hồi admin',
    ]);
    expect(rows[0]).toEqual([
      'FB-0001', '01/12/2026 10:00', 'An', 'an@example.com', 'Tiêu đề', 'Mô tả', 4, 5, '', 3, 'Công ty A', 'Chờ xử lý', 'Đã ghi nhận',
    ]);
  });

  it('builds a bug row with module, page and a personal-account fallback', () => {
    const { header, rows } = feedbackCsvTable(
      [item({ type: 'BUG', pageUrl: '/enterprise/me', organizationName: null })],
      context(true),
    );

    expect(header[0]).toBe('Mã sự cố');
    expect(header).toContain('Khu vực');
    expect(rows[0]).toContain('Học tập');
    expect(rows[0]).toContain('/enterprise/me');
    expect(rows[0]).toContain('Tài khoản cá nhân');
  });

  it('leaves empty text as an empty cell', () => {
    const { rows } = feedbackCsvTable([item({ userName: null, userEmail: undefined, adminNote: null })], context(false));

    expect(rows[0][2]).toBe('');
    expect(rows[0][3]).toBe('');
    expect(rows[0][12]).toBe('');
  });

  it('does not let user text run as a spreadsheet formula once written as CSV', () => {
    const { header, rows } = feedbackCsvTable(
      [item({ title: '=HYPERLINK("http://x.test","bấm")', description: '+cmd|calc', userName: '@SUM(A1)', adminNote: '-2+3' })],
      context(false),
    );

    const lines = toCsv(header, rows).split('\r\n');
    const data = lines[1];

    expect(data).toContain(`"'=HYPERLINK(""http://x.test"",""bấm"")"`);
    expect(data).toContain(`'+cmd|calc`);
    expect(data).toContain(`'@SUM(A1)`);
    expect(data).toContain(`'-2+3`);
    expect(data).not.toMatch(/(^|,)"?[=+\-@]/);
  });

  it('keeps commas, quotes and line breaks inside one cell', () => {
    const { header, rows } = feedbackCsvTable([item({ description: 'Dòng 1, "trích"\nDòng 2' })], context(false));

    const csv = toCsv(header, rows);

    expect(csv).toContain(`"Dòng 1, ""trích""\nDòng 2"`);
    expect(csv.split('\r\n')).toHaveLength(2);
  });
});
