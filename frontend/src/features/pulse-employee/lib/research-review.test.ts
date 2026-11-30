import { describe, expect, it } from 'vitest';
import type { PulseCourseSummary } from '@/services/pulse.service';
import { courseStatusText } from './course-state';
import { SLOT_LABELS, slotTone } from './labels';
import { reviewText } from './research-review';

describe('reviewText', () => {
  it('tells the employee the course waits for R&D and the day it opens at the latest', () => {
    expect(reviewText('2026-12-07T20:00:00Z'))
      .toBe('Doanh nghiệp vừa mua khóa này. R&D của công ty đang duyệt nội dung, khóa mở cho bạn muộn nhất ngày 08/12.');
  });

  it('still explains the wait without a day', () => {
    expect(reviewText(null)).toBe('Doanh nghiệp vừa mua khóa này. R&D của công ty đang duyệt nội dung trước khi mở cho bạn.');
    expect(reviewText('not a date')).not.toContain('ngày');
  });

  it('is a waiting state on the roadmap, not an entry test', () => {
    const course = { slotStatus: 'RND_REVIEW', reviewOpensAt: '2026-12-07T03:00:00Z' } as PulseCourseSummary;
    expect(SLOT_LABELS.RND_REVIEW).toBe('Chờ R&D duyệt');
    expect(slotTone('RND_REVIEW')).toBe('review');
    expect(courseStatusText(course, [course])).toContain('muộn nhất ngày 07/12');
  });
});
