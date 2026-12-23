import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useCurrentUser } from '../../hooks/use-current-user';
import { useIsEnterpriseTrial, useMyTrialAssessment } from '../../hooks/use-trial-program';
import { useSurveyOver } from '../../hooks/use-survey-over';
import { ROLES } from '../../lib/roles';
import { PULSE_PATHS } from '../../features/pulse-employee/lib/paths';
import { trialGateOf } from '../../features/pulse-employee/lib/trial-gate';

/**
 * A department head of a company on the enterprise trial takes the competency survey like the employees: until they
 * start it, every manager page sends them to the survey page. Once handed in (or closed) they work as usual.
 */
export function ManagerSurveyGate({ children }: { children: ReactNode }) {
  const { search } = useLocation();
  const roles = useCurrentUser((s) => s.user?.roles ?? []);
  const manager = roles.includes(ROLES.MANAGER) && !roles.includes(ROLES.OWNER);
  const surveyOver = useSurveyOver();
  const trial = useIsEnterpriseTrial() && !surveyOver;
  const watch = manager && trial;
  const { data: mine, isLoading } = useMyTrialAssessment(watch);

  if (!watch) return <>{children}</>;
  if (isLoading) return null;
  if (trialGateOf(mine) === 'todo') return <Navigate to={`${PULSE_PATHS.trialTest}${search}`} replace />;
  return <>{children}</>;
}
