import { Anchor, BriefcaseBusiness, ClipboardCheck, HandMetal, Scale, Bug, Building2, FlaskConical, Gem, GraduationCap, LayoutDashboard, MessageSquare, ReceiptText, ScrollText, Users } from 'lucide-react';
import type { SidebarConfig } from './types';

/**
 * Platform Admin sidebar — Platform Admin v2 (docs/specs/2026-10-15-platform-admin-v2.md). The console renders its
 * own sidebar (features/platform/PulseAdminLayout.tsx); this config feeds the shared breadcrumb / command palette.
 */
export const PLATFORM_SIDEBAR: SidebarConfig = [
  { label: 'Tổng quan', icon: LayoutDashboard, screenId: 'PA-01', activeFor: ['PLT-01'] },
  { label: 'Khung năng lực số', icon: Gem, screenId: 'PA-02', activeFor: ['PLT-04'] },
  { label: 'Vị trí tham chiếu', icon: BriefcaseBusiness, screenId: 'PA-13' },
  { label: 'Phiên bản khóa học', icon: Anchor, screenId: 'PA-03', activeFor: ['PA-12', 'PA-04', 'PLT-05', 'PLT-06', 'PLT-06E'] },
  { label: 'Từ điển ký hiệu', icon: HandMetal, screenId: 'PA-18' },
  { label: 'Thông tư cho AI', icon: Scale, screenId: 'PA-19' },
  { label: 'Tổ chức', icon: Building2, screenId: 'PA-05', activeFor: ['PA-06', 'PLT-02', 'PLT-03'] },
  { label: 'Đánh giá dùng thử', icon: FlaskConical, screenId: 'PA-14' },
  { label: 'Mentor', icon: GraduationCap, screenId: 'PA-17' },
  { label: 'Hỗ trợ đánh giá', icon: ClipboardCheck, screenId: 'PA-20' },
  { label: 'Người dùng', icon: Users, screenId: 'PA-07', activeFor: ['PA-08'] },
  { label: 'Giá và đơn hàng', icon: ReceiptText, screenId: 'PA-09', activeFor: ['PLT-10', 'PLT-11'] },
  { label: 'Nhật ký hoạt động', icon: ScrollText, screenId: 'PA-10', activeFor: ['PLT-12'] },
  { label: 'Góp ý', icon: MessageSquare, screenId: 'PA-15' },
  { label: 'Báo lỗi', icon: Bug, screenId: 'PA-16' },
];
