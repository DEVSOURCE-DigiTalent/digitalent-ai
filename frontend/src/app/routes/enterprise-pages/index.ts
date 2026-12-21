import type { PageRegistry } from '../build-routes';
import { OWNER_PAGES } from './owner';
import { MANAGER_PAGES } from './manager';
import { EMPLOYEE_PAGES } from './employee';
import { WORK_PAGES } from './work';
import { lazyPage } from '../lazy-page';

export * from './owner';
export * from './manager';
export * from './employee';
export * from './work';

/** Consolidated enterprise page registry covering Owner, Manager, Employee, Work, and Shared. */
export const ENTERPRISE_PAGES: PageRegistry = {
  ...OWNER_PAGES,
  ...WORK_PAGES,
  ...MANAGER_PAGES,
  ...EMPLOYEE_PAGES,
  'SHR-08': lazyPage(() => import('@/features/post-assessment/pages/PaperBuilderPage'), 'PaperBuilderPage'),
  'SHR-09': lazyPage(() => import('@/features/post-assessment/pages/GradingPage'), 'GradingPage'),
  'RD-02': lazyPage(() => import('@/features/post-assessment/pages/SupportDeskPage'), 'SupportDeskPage'),
  'RD-01': lazyPage(() => import('@/features/enterprise-research/ResearchCoursesPage'), 'ResearchCoursesPage'),
};
