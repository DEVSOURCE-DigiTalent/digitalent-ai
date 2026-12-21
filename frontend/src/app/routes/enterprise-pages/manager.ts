import type { PageRegistry } from '../build-routes';
import { lazyPage } from '../lazy-page';

const ManagerOverviewPage = lazyPage(() => import('../../../features/pulse-manager/pages/ManagerOverviewPage'), 'ManagerOverviewPage');
const TeamMembersPage = lazyPage(() => import('../../../features/manager/pages/team/TeamMembersPage'), 'TeamMembersPage');
const TeamMemberDetailPage = lazyPage(() => import('../../../features/manager/pages/team/TeamMemberDetailPage'), 'TeamMemberDetailPage');
const TeamCompetencyMatrixPage = lazyPage(() => import('../../../features/manager/pages/team/TeamCompetencyMatrixPage'), 'TeamCompetencyMatrixPage');
const PulseFinalReviewsPage = lazyPage(() => import('../../../features/pulse-manager/pages/PulseFinalReviewsPage'), 'PulseFinalReviewsPage');
const ManagerCapabilityPage = lazyPage(() => import('../../../features/pulse-manager/pages/ManagerCapabilityPage'), 'ManagerCapabilityPage');
const ManagerCycleReportPage = lazyPage(() => import('../../../features/pulse-manager/pages/ManagerCycleReportPage'), 'ManagerCycleReportPage');
const ManagerTasksPage = lazyPage(() => import('../../../features/post-assessment/pages/ManagerTasksPage'), 'ManagerTasksPage');
const AssessmentTaskPage = lazyPage(() => import('../../../features/post-assessment/pages/AssessmentTaskPage'), 'AssessmentTaskPage');
const ReportStudioPage = lazyPage(() => import('../../../features/report-studio/ReportStudioPage'), 'ReportStudioPage');

/** MANAGER page registry mapping screen IDs (MG-*) to components. Pulse pages: features/pulse-manager. */
export const MANAGER_PAGES: PageRegistry = {
  // v2.1 IDs
  'MG-01': ManagerOverviewPage,
  'MG-02': TeamMembersPage,
  'MG-03': TeamMemberDetailPage,
  'MG-04': TeamCompetencyMatrixPage,
  'MG-05': ManagerCapabilityPage,
  'MG-13': PulseFinalReviewsPage,
  'MG-14': ManagerCycleReportPage,
  'MG-15': ManagerTasksPage,
  'MG-17': AssessmentTaskPage,
  'MG-16': ReportStudioPage,
};
