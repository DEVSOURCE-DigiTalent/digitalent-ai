import {
  BookOpen,
  Bug,
  Compass,
  ClipboardCheck,
  LayoutDashboard,
  MessageSquare,
  Newspaper,
  TrendingUp,
  Users,
  ListChecks,
  Receipt,
} from 'lucide-react';
import type { SidebarConfig } from './types';

/**
 * Owner sidebar — Pulse prototype flat layout.
 * Two groups: primary owner tasks + secondary tools.
 * Enterprise trial: only the survey, "Khung năng lực số", the courses, "Góp ý" and "Báo lỗi" are open, every other item
 * shows locked; the survey is a trial screen and disappears once the organization uses the platform for real.
 * "Bản tin số & AI" (SHR-06) stays open during the trial: it reads public news, nothing of the organization.
 * "Báo cáo chu kỳ" (OW-40), "Thông báo" (SHR-03) and "Chứng nhận" (OW-46) are not in the owner menu (pages still exist
 * at their address).
 */
export const OWNER_SIDEBAR: SidebarConfig = [
  // ── CHỦ DOANH NGHIỆP ──
  { label: 'Chủ doanh nghiệp' },
  { label: 'Tổng quan', icon: LayoutDashboard, screenId: 'OW-01' },
  { label: 'Khảo sát năng lực số', icon: ClipboardCheck, screenId: 'OW-T1', trial: 'only' },
  { label: 'Khung năng lực số', icon: Compass, screenId: 'OW-05', activeFor: ['OW-14', 'OW-15', 'OW-16', 'OW-17', 'OW-18'], trial: 'open' },
  { label: 'Nhân sự', icon: Users, screenId: 'OW-02', activeFor: ['OW-03', 'OW-06', 'OW-07', 'OW-09', 'OW-10', 'OW-13'] },
  { label: 'Khoảng trống năng lực', icon: TrendingUp, screenId: 'OW-21', activeFor: ['OW-22', 'OW-19', 'OW-20'] },
  { label: 'Đánh giá sau học', icon: ListChecks, screenId: 'OW-48', activeFor: ['OW-49', 'OW-50', 'OW-51', 'OW-52', 'SHR-08', 'SHR-09'] },
  { label: 'Khóa học', icon: BookOpen, screenId: 'OW-23', activeFor: ['OW-24', 'OW-COURSE-UPDATES', 'OW-28', 'OW-29', 'OW-30', 'OW-31', 'OW-32', 'OW-33', 'OW-34'], trial: 'open' },
  { label: 'Lịch sử thanh toán', icon: Receipt, screenId: 'OW-53', trial: 'open' },
  // A company without R&D: the owner customises here; with R&D the owner only views what R&D did.
  { label: 'Tùy chỉnh khóa học', icon: BookOpen, screenId: 'RD-01' },

  // ── CÁC CÔNG CỤ KHÁC ──
  { label: 'Các công cụ khác' },
  { label: 'Bản tin số & AI', icon: Newspaper, screenId: 'SHR-06', trial: 'open' },
  { label: 'Góp ý', icon: MessageSquare, screenId: 'SHR-04', trial: 'open' },
  { label: 'Báo lỗi', icon: Bug, screenId: 'SHR-05', trial: 'open' },
];
