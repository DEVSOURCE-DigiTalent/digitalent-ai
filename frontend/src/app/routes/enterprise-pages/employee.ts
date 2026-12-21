import type { PageRegistry } from '../build-routes';
import { lazyPage } from '../lazy-page';

const PulseTodayPage = lazyPage(() => import('../../../features/pulse-employee/pages/PulseTodayPage'), 'PulseTodayPage');
const PulsePathPage = lazyPage(() => import('../../../features/pulse-employee/pages/PulsePathPage'), 'PulsePathPage');
const PulseCoursePage = lazyPage(() => import('../../../features/pulse-employee/pages/PulseCoursePage'), 'PulseCoursePage');
const PulseModulePage = lazyPage(() => import('../../../features/pulse-employee/pages/PulseModulePage'), 'PulseModulePage');
const PulseFinalPage = lazyPage(() => import('../../../features/pulse-employee/pages/PulseFinalPage'), 'PulseFinalPage');
const PulsePreAssessmentPage = lazyPage(() => import('../../../features/pulse-employee/pages/PulsePreAssessmentPage'), 'PulsePreAssessmentPage');
const PulseSkipTestPage = lazyPage(() => import('../../../features/pulse-employee/pages/PulseSkipTestPage'), 'PulseSkipTestPage');
const PulseOutcomeDetailPage = lazyPage(() => import('../../../features/pulse-employee/pages/PulseOutcomesPage'), 'PulseOutcomeDetailPage');
const PulseOutcomesPage = lazyPage(() => import('../../../features/pulse-employee/pages/PulseOutcomesPage'), 'PulseOutcomesPage');
const PulseActivityPage = lazyPage(() => import('../../../features/pulse-employee/pages/PulseActivityPage'), 'PulseActivityPage');
const PulseProfilePage = lazyPage(() => import('../../../features/pulse-employee/pages/PulseProfilePage'), 'PulseProfilePage');
const MyFeedbacksPage = lazyPage(() => import('../../../features/feedback/pages/MyFeedbacksPage'), 'MyFeedbacksPage');
const MyBugReportsPage = lazyPage(() => import('../../../features/feedback/pages/MyBugReportsPage'), 'MyBugReportsPage');
const MyAssessmentsPage = lazyPage(() => import('../../../features/post-assessment/pages/MyAssessmentsPage'), 'MyAssessmentsPage');
const MyAssessmentPage = lazyPage(() => import('../../../features/post-assessment/pages/MyAssessmentPage'), 'MyAssessmentPage');
const DigitalNewsPage = lazyPage(() => import('../../../features/digital-news/pages/DigitalNewsPage'), 'DigitalNewsPage');
const TrialExamPage = lazyPage(() => import('../../../features/trial-program/pages/TrialTestPage'), 'TrialExamPage');
const TrialTestPage = lazyPage(() => import('../../../features/trial-program/pages/TrialTestPage'), 'TrialTestPage');

/** Cổng nhân viên Pulse — trang theo screen ID (lib/screens/enterprise/employee.ts). */
export const EMPLOYEE_PAGES: PageRegistry = {
  'EM-01': PulseTodayPage,
  'EM-02': PulsePathPage,
  'EM-05': PulseCoursePage,
  'EM-06': PulseModulePage,
  'EM-07': PulseFinalPage,
  'EM-08': PulseOutcomesPage,
  'EM-09': PulseOutcomeDetailPage,
  'EM-10': PulseActivityPage,
  'EM-11': PulseProfilePage,
  'EM-13': MyFeedbacksPage,
  'EM-14': MyBugReportsPage,
  'EM-16': DigitalNewsPage,
  'EM-17': MyAssessmentsPage,
  'EM-18': MyAssessmentPage,
  'EM-12': PulsePreAssessmentPage,
  'EM-15': PulseSkipTestPage,
  'EM-T1': TrialTestPage,
  'EM-T2': TrialExamPage,
};
