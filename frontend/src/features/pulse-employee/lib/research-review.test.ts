import { describe, expect, it } from 'vitest';
import type { PulseCourseSummary } from '@/services/pulse.service';
import { courseStatusText } from './course-state';
import { SLOT_LABELS, slotTone } from './labels';
import { reviewText } from './research-review';

describe('reviewText', () => {
  it('tells the employee the course waits for a review and opens once approved, with no day', () => {
    expect(reviewText()).toBe('Doanh nghiệp vừa mua khóa này và đang duyệt nội dung. Khóa mở cho bạn ngay khi được duyệt.');
    expect(reviewText()).not.toMatch(/\d{2}\/\d{2}/);
  });

  it('is a waiting state on the roadmap, not an entry test', () => {
    const course = { slotStatus: 'RND_REVIEW', reviewPendingSince: '2026-12-01T03:00:00Z' } as PulseCourseSummary;
    expect(SLOT_LABELS.RND_REVIEW).toBe('Chờ duyệt nội dung');
    expect(slotTone('RND_REVIEW')).toBe('review');
    expect(courseStatusText(course, [course])).toBe(reviewText());
  });
});
