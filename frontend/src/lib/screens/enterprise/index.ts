import { PERMISSIONS } from '../../../hooks/use-permission';
import { ROLES } from '../../roles';
import type { ScreenDef } from '../types';
import { EMPLOYEE_SCREENS } from './employee';
import { MANAGER_SCREENS } from './manager';
import { OWNER_SCREENS } from './owner';
import { WORK_SCREENS } from './work';

export * from './owner';
export * from './work';
export * from './manager';
export * from './employee';

const SHARED_ROLES = [ROLES.OWNER, ROLES.MANAGER, ROLES.RND, ROLES.EMPLOYEE];

export const RND_COURSES_SCREEN: ScreenDef = {
  id: 'RD-01',
  title: 'Tùy chỉnh khóa học',
  path: '/enterprise/rnd/courses',
  roles: [ROLES.RND, ROLES.OWNER],
  permission: 'rnd.course.manage',
  allowUnpaid: true,
  priority: 'P0',
};

/** RD-02: requests to write or grade a post-learning paper, for the company's R&D (G5). */
export const RND_ASSESSMENTS_SCREEN: ScreenDef = {
  id: 'RD-02',
  title: 'Hỗ trợ đánh giá sau học',
  path: '/enterprise/rnd/assessments',
  roles: [ROLES.RND],
  permission: PERMISSIONS.POST_ASSESSMENT_SUPPORT_HANDLE,
  priority: 'P0',
};

/** Topbar and Account screens available to all enterprise users (spec v2.1 §3.6, §9). */
export const ENTERPRISE_SHARED_SCREENS: ScreenDef[] = [
  {
    id: 'SHR-01',
    title: 'Hồ sơ của tôi',
    path: '/enterprise/account',
    roles: SHARED_ROLES,
    allowUnpaid: true,
    priority: 'P1',
  },
  {
    id: 'SHR-02',
    title: 'Bảo mật tài khoản',
    path: '/enterprise/account/security',
    roles: SHARED_ROLES,
    allowUnpaid: true,
    priority: 'P1',
  },
  {
    id: 'SHR-03',
    title: 'Thông báo',
    path: '/enterprise/notifications',
    roles: SHARED_ROLES,
    allowUnpaid: true,
    priority: 'P1',
  },
  {
    id: 'SHR-04',
    title: 'Góp ý của tôi',
    path: '/enterprise/feedbacks',
    roles: SHARED_ROLES,
    permission: PERMISSIONS.FEEDBACK_READ_OWN,
    priority: 'P1',
  },
  {
    id: 'SHR-05',
    title: 'Báo lỗi',
    path: '/enterprise/bug-reports',
    roles: SHARED_ROLES,
    permission: PERMISSIONS.FEEDBACK_READ_OWN,
    priority: 'P1',
  },
  {
    // Employees read the same page in their own portal (EM-16).
    id: 'SHR-06',
    title: 'Bản tin số & AI',
    path: '/enterprise/digital-news',
    roles: [ROLES.OWNER, ROLES.MANAGER, ROLES.RND],
    permission: PERMISSIONS.DIGITAL_NEWS_READ,
    allowUnpaid: true,
    priority: 'P1',
  },
  // Đánh giá sau học: the paper of a task and what people handed in, for whoever runs the task (owner or head).
  // R&D reaches them only for a support request it took (G5); the server checks the request.
  {
    id: 'SHR-08',
    title: 'Soạn bài đánh giá',
    path: '/enterprise/assessment-papers/:taskId',
    roles: [ROLES.OWNER, ROLES.MANAGER, ROLES.RND],
    permission: PERMISSIONS.POST_ASSESSMENT_PAPER_MANAGE,
    priority: 'P0',
  },
  {
    id: 'SHR-09',
    title: 'Chấm bài',
    path: '/enterprise/assessment-grading/:taskId/:assignmentId',
    roles: [ROLES.OWNER, ROLES.MANAGER, ROLES.RND],
    permission: PERMISSIONS.POST_ASSESSMENT_GRADE,
    priority: 'P0',
  },
];

/** Combined enterprise screens driving router and page resolution */
export const ENTERPRISE_SCREENS: ScreenDef[] = [
  ...OWNER_SCREENS,
  ...WORK_SCREENS,
  ...MANAGER_SCREENS,
  ...EMPLOYEE_SCREENS,
  RND_COURSES_SCREEN,
  RND_ASSESSMENTS_SCREEN,
  ...ENTERPRISE_SHARED_SCREENS,
];

import { PLATFORM_SCREENS } from '../platform';

export function findEnterpriseScreen(id: string): ScreenDef | undefined {
  return (
    ENTERPRISE_SCREENS.find((s) => s.id === id || s.aliases?.includes(id)) ??
    PLATFORM_SCREENS.find((s) => s.id === id || s.aliases?.includes(id))
  );
}
