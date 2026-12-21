import { describe, it, expect } from 'vitest';
import { PLATFORM_SIDEBAR } from '@/lib/sidebars/platform';
import { PLATFORM_SCREENS } from '@/lib/screens/platform';
import { PLATFORM_NAV } from '../platform-nav';

describe('Platform Admin navigation (Pulse)', () => {
  it('lists the console areas in the Platform Admin v2 order', () => {
    expect(PLATFORM_SIDEBAR.map((s) => s.label)).toEqual([
      'Tổng quan',
      'Khung năng lực số',
      'Vị trí tham chiếu',
      'Phiên bản khóa học',
      'Từ điển ký hiệu',
      'Thông tư cho AI',
      'Tổ chức',
      'Đánh giá dùng thử',
      'Mentor',
      'Hỗ trợ đánh giá',
      'Người dùng',
      'Giá và đơn hàng',
      'Nhật ký hoạt động',
      'Góp ý',
      'Báo lỗi',
    ]);
    expect(PLATFORM_NAV.map((n) => n.label)).toEqual(PLATFORM_SIDEBAR.map((s) => s.label));
  });

  it('points every sidebar entry and console link at a real screen', () => {
    const ids = new Set(PLATFORM_SCREENS.map((s) => s.id));
    const paths = new Set(PLATFORM_SCREENS.map((s) => s.path));
    for (const section of PLATFORM_SIDEBAR) {
      expect(ids.has(section.screenId!)).toBe(true);
    }
    for (const link of PLATFORM_NAV) {
      expect(paths.has(link.to)).toBe(true);
    }
  });

  it('guards every console screen with a platform permission', () => {
    for (const screen of PLATFORM_SCREENS.filter((s) => s.id.startsWith('PA-'))) {
      expect(screen.permission, screen.id).toBeTruthy();
      expect(screen.roles).toEqual(['PLATFORM_ADMIN']);
    }
  });
});
