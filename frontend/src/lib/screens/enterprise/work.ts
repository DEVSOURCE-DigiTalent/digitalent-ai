import { ROLES } from '../../roles';
import type { ScreenDef } from '../types';

/** Retired: the old practical task screens now open Đánh giá sau học (MG-15 for a head, OW-48 for the owner). */
const RETIRED_ROLES = [ROLES.OWNER, ROLES.MANAGER];

/** The old practical task and evidence screens, kept only so their addresses lead to Đánh giá sau học. */
export const WORK_SCREENS: ScreenDef[] = [
  {
    id: 'MG-08',
    title: 'Nhiệm vụ thực tế',
    path: '/enterprise/tasks',
    roles: RETIRED_ROLES,
    priority: 'P2',
    status: 'RETIRED',
  },
  {
    id: 'MG-09',
    title: 'Giao nhiệm vụ thực tế',
    path: '/enterprise/tasks/new',
    roles: RETIRED_ROLES,
    priority: 'P2',
    status: 'RETIRED',
  },
  {
    id: 'MG-10',
    title: 'Chi tiết nhiệm vụ thực tế',
    path: '/enterprise/tasks/:id',
    roles: RETIRED_ROLES,
    priority: 'P2',
    status: 'RETIRED',
  },
  {
    id: 'MG-11',
    title: 'Hàng đợi đánh giá',
    path: '/enterprise/reviews',
    roles: RETIRED_ROLES,
    priority: 'P2',
    status: 'RETIRED',
  },
  {
    id: 'MG-12',
    title: 'Đánh giá minh chứng',
    path: '/enterprise/reviews/:submissionId',
    roles: RETIRED_ROLES,
    priority: 'P2',
    status: 'RETIRED',
  },
];
