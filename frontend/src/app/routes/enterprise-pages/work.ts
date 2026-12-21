import { Navigate } from 'react-router-dom';
import { createElement } from 'react';
import { useCurrentUser } from '@/hooks/use-current-user';
import { primaryRole, ROLES } from '@/lib/roles';
import { POST_ASSESSMENT_PATHS } from '@/features/post-assessment/lib/paths';
import type { PageRegistry } from '../build-routes';
import { lazyPage } from '../lazy-page';

const AccountProfilePage = lazyPage(() => import('../../../features/account/pages/AccountProfilePage'), 'AccountProfilePage');
const MyFeedbacksPage = lazyPage(() => import('../../../features/feedback/pages/MyFeedbacksPage'), 'MyFeedbacksPage');
const MyBugReportsPage = lazyPage(() => import('../../../features/feedback/pages/MyBugReportsPage'), 'MyBugReportsPage');
const DigitalNewsPage = lazyPage(() => import('../../../features/digital-news/pages/DigitalNewsPage'), 'DigitalNewsPage');
const SecuritySettingsPage = lazyPage(() => import('../../../features/account/pages/SecuritySettingsPage'), 'SecuritySettingsPage');
const RoleAwareNotificationsPage = lazyPage(() => import('../../../features/pulse-manager/components/RoleAwarePages'), 'RoleAwareNotificationsPage');

/**
 * MG-08..MG-12 are retired: the old practical tasks became Đánh giá sau học. Their addresses lead to OW-48 for the owner
 * and to MG-15 for a department head.
 */
export function RetiredTaskScreen() {
  const owner = useCurrentUser((s) => primaryRole(s.user) === ROLES.OWNER);
  return createElement(Navigate, { to: owner ? POST_ASSESSMENT_PATHS.list : POST_ASSESSMENT_PATHS.managerTasks, replace: true });
}

/** The retired practical task screens and the shared Topbar / Account pages. */
export const WORK_PAGES: PageRegistry = {
  'MG-08': RetiredTaskScreen,
  'MG-09': RetiredTaskScreen,
  'MG-10': RetiredTaskScreen,
  'MG-11': RetiredTaskScreen,
  'MG-12': RetiredTaskScreen,
  // Shared Account & Notifications
  'SHR-01': AccountProfilePage,
  'SHR-02': SecuritySettingsPage,
  'SHR-03': RoleAwareNotificationsPage,
  'SHR-04': MyFeedbacksPage,
  'SHR-05': MyBugReportsPage,
  'SHR-06': DigitalNewsPage,
};
