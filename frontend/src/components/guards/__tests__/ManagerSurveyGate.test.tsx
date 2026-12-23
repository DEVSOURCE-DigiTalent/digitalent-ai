import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ManagerSurveyGate } from '../ManagerSurveyGate';
import { PULSE_PATHS } from '@/features/pulse-employee/lib/paths';

const scenario = vi.hoisted(() => ({
  roles: ['MANAGER'] as string[],
  trialStatus: 'trial_active' as string | undefined,
  purchased: false,
  status: 'NOT_STARTED',
  canStart: true,
}));

vi.mock('@/hooks/use-current-user', () => ({
  useCurrentUser: (select: (state: unknown) => unknown) =>
    select({ user: { roles: scenario.roles, enterpriseTrialStatus: scenario.trialStatus, enterpriseTrialPurchased: scenario.purchased } }),
}));
vi.mock('@/hooks/use-trial-program', () => ({
  useIsEnterpriseTrial: () => scenario.trialStatus === 'trial_active' || scenario.trialStatus === 'trial_read_only',
  useMyTrialAssessment: (enabled: boolean) => ({
    data: enabled ? { status: scenario.status, canStart: scenario.canStart, testDeadline: null, reportPublished: false } : undefined,
    isLoading: false,
  }),
}));

afterEach(cleanup);

function renderTeamPage() {
  render(
    <MemoryRouter initialEntries={['/enterprise/team']}>
      <Routes>
        <Route path="/enterprise/team" element={<ManagerSurveyGate><h1>Nhóm của tôi</h1></ManagerSurveyGate>} />
        <Route path={PULSE_PATHS.trialTest} element={<h1>Khảo sát năng lực số</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ManagerSurveyGate', () => {
  it('sends a department head who has not taken the survey to the survey page', () => {
    Object.assign(scenario, { roles: ['MANAGER'], trialStatus: 'trial_active', purchased: false, status: 'NOT_STARTED', canStart: true });
    renderTeamPage();
    expect(screen.getByRole('heading', { name: 'Khảo sát năng lực số' })).toBeInTheDocument();
  });

  it('lets the department head work once the survey is handed in', () => {
    Object.assign(scenario, { roles: ['MANAGER'], trialStatus: 'trial_active', purchased: false, status: 'SUBMITTED', canStart: false });
    renderTeamPage();
    expect(screen.getByRole('heading', { name: 'Nhóm của tôi' })).toBeInTheDocument();
  });

  it('does not hold a department head once the company bought a course', () => {
    Object.assign(scenario, { roles: ['MANAGER'], trialStatus: 'trial_active', purchased: true, status: 'NOT_STARTED', canStart: true });
    renderTeamPage();
    expect(screen.getByRole('heading', { name: 'Nhóm của tôi' })).toBeInTheDocument();
  });

  it('does not hold an owner', () => {
    Object.assign(scenario, { roles: ['OWNER', 'MANAGER'], trialStatus: 'trial_active', purchased: false, status: 'NOT_STARTED', canStart: true });
    renderTeamPage();
    expect(screen.getByRole('heading', { name: 'Nhóm của tôi' })).toBeInTheDocument();
  });
});
