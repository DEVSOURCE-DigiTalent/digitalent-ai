import { PERMISSIONS } from '../../../hooks/use-permission';
import { ROLES } from '../../roles';
import type { ScreenDef } from '../types';

const P = PERMISSIONS;
const MANAGER_ROLES = [ROLES.MANAGER];

/**
 * MANAGER screens according to UI/UX spec v2.1 (§7, §3.3).
 * The retired practical task screens (MG-08..12) live in work.ts and lead to Đánh giá sau học (MG-15 / OW-48).
 */
export const MANAGER_SCREENS: ScreenDef[] = [
  // ── Tổng quan ──
  {
    id: 'MG-01',
    title: 'Tổng quan nhóm',
    path: '/enterprise/team',
    roles: MANAGER_ROLES,
    permission: P.DASHBOARD_DEPARTMENT_READ,
    priority: 'P0',
  },

  // ── Nhóm của tôi ──
  {
    id: 'MG-02',
    title: 'Nhân viên',
    path: '/enterprise/team/members',
    roles: MANAGER_ROLES,
    permission: P.EMPLOYEE_READ,
    priority: 'P0',
  },
  {
    id: 'MG-03',
    title: 'Chi tiết thành viên nhóm',
    path: '/enterprise/team/members/:id',
    roles: MANAGER_ROLES,
    permission: P.EMPLOYEE_READ,
    priority: 'P0',
  },
  {
    id: 'MG-04',
    title: 'Ma trận năng lực nhóm',
    path: '/enterprise/team/competency',
    roles: MANAGER_ROLES,
    permission: P.EMPLOYEE_COMPETENCY_PROFILE_READ,
    priority: 'P0',
  },
  {
    id: 'MG-05',
    title: 'Khoảng trống năng lực nhóm',
    path: '/enterprise/team/skill-gap',
    roles: MANAGER_ROLES,
    permission: P.SKILL_GAP_READ,
    priority: 'P0',
  },
  // ── Kết quả đánh giá trước khi học và bài cuối khóa của phòng ban ──
  {
    id: 'MG-13',
    title: 'Kết quả bài làm',
    path: '/enterprise/team/final-reviews',
    roles: MANAGER_ROLES,
    permission: P.DASHBOARD_DEPARTMENT_READ,
    priority: 'P0',
  },
  // ── Pulse mock #/report: báo cáo chu kỳ khóa học của phòng ban (OW-40 là báo cáo toàn doanh nghiệp) ──
  {
    id: 'MG-14',
    title: 'Báo cáo chu kỳ',
    path: '/enterprise/team/reports',
    roles: MANAGER_ROLES,
    permission: P.DASHBOARD_DEPARTMENT_READ,
    priority: 'P1',
  },
  // ── Đánh giá sau học: nhiệm vụ của trưởng phòng (MG-16 là Report Studio) ──
  {
    id: 'MG-15',
    title: 'Đánh giá sau học',
    path: '/enterprise/team/assessments',
    roles: MANAGER_ROLES,
    permission: P.POST_ASSESSMENT_TASK_MANAGE,
    priority: 'P0',
  },
  {
    id: 'MG-17',
    title: 'Giao bài đánh giá',
    path: '/enterprise/team/assessments/:taskId',
    roles: MANAGER_ROLES,
    permission: P.POST_ASSESSMENT_TASK_MANAGE,
    priority: 'P0',
  },
  {
    id: 'MG-16',
    title: 'Report Studio',
    path: '/enterprise/team/report-studio',
    roles: MANAGER_ROLES,
    permission: P.DASHBOARD_DEPARTMENT_READ,
    priority: 'P1',
  },
];
