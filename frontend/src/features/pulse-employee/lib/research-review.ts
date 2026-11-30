import { vietnamDay } from '@/lib/vietnam-day';

/**
 * A course the company has just bought waits for its R&D (approve the standard content or apply the company version)
 * before employees learn it; it opens by itself on `reviewOpensAt` at the latest.
 */
export function reviewText(opensAt: string | null | undefined): string {
  const when = opensAt ? new Date(opensAt) : null;
  const day = when && !Number.isNaN(when.getTime()) ? vietnamDay(when) : null;
  return day
    ? `Doanh nghiệp vừa mua khóa này. R&D của công ty đang duyệt nội dung, khóa mở cho bạn muộn nhất ngày ${day}.`
    : 'Doanh nghiệp vừa mua khóa này. R&D của công ty đang duyệt nội dung trước khi mở cho bạn.';
}
