import { describe, expect, it } from 'vitest';
import type { PlatformOrganization, PlatformOverview } from '@/services/platform-admin.service';
import type { PlatformTrialItem } from '@/services/trial-program.service';
import { monthChange, overviewActions } from './overview-actions';

const NOW = new Date('2026-12-04T10:00:00Z').getTime();
const HOUR = 60 * 60 * 1000;

const data = {
  suspendedOrganizationCount: 0, lockedUserCount: 0, draftFrameworkCount: 0, pausedCourseCount: 0,
  organizationsWithNoPurchasedCourseStartedCount: 0,
} as unknown as PlatformOverview;

const trial = (id: string, extra: Partial<PlatformTrialItem>): PlatformTrialItem => ({
  organizationId: id, organizationName: id, ownerName: 'o', ownerEmail: 'o@x.vn', stage: 'ASSIGNED', startedAt: '2026-11-01T00:00:00Z',
  participants: 5, submitted: 0, reviewed: 0, mentorUserId: 'm', ...extra,
});
const org = (id: string, extra: Partial<PlatformOrganization> = {}) => ({ id, name: id, ownerEmail: 'o@x.vn', ...extra }) as PlatformOrganization;

const run = (over: Partial<Parameters<typeof overviewActions>[0]> = {}) =>
  overviewActions({ data, trials: [], organizations: [], openFeedbacks: 0, openBugs: 0, now: NOW, ...over });

describe('overview actions', () => {
  it('lists nothing when there is nothing to do', () => {
    expect(run()).toEqual([]);
  });

  it('puts what blocks people first, then what waits for DigiTalent, then what to follow up', () => {
    const actions = run({
      data: { ...data, suspendedOrganizationCount: 1, organizationsWithNoPurchasedCourseStartedCount: 2, draftFrameworkCount: 1 },
      trials: [
        trial('ended-empty', { testDeadline: new Date(NOW - 5 * HOUR).toISOString() }),
        trial('ended-sent', { testDeadline: new Date(NOW - 5 * HOUR).toISOString(), submitted: 3 }),
        trial('due-soon', { testDeadline: new Date(NOW + 20 * HOUR).toISOString(), submitted: 2 }),
        trial('no-mentor', { stage: 'REQUESTED', mentorUserId: null }),
        trial('learning', { stage: 'REPORTED', waitingFinals: 4 }),
        trial('converted', { stage: 'REPORTED', converted: true, waitingFinals: 9 }),
      ],
      organizations: [org('a'), org('b', { ownerEmail: null as unknown as string })],
      openBugs: 2,
      openFeedbacks: 3,
    });
    // the companies that bought and do not learn are not repeated here: they have their own card
    expect(actions.map((a) => [a.key, a.count])).toEqual([
      ['bugs', 2], ['survey-empty', 1], ['suspended', 1],
      ['mentor', 1], ['survey-report', 1], ['finals', 4],
      ['survey-due', 1], ['feedbacks', 3], ['owner', 1], ['framework', 1],
    ]);
    expect(actions.find((a) => a.key === 'finals')?.to).toBe('/platform/trials');
  });

  it('leaves out reported and converted surveys, and paused courses unless sales can be paused', () => {
    const actions = run({
      data: { ...data, pausedCourseCount: 2 },
      trials: [
        trial('reported', { stage: 'REPORTED', testDeadline: new Date(NOW - HOUR).toISOString() }),
        trial('converted', { converted: true, testDeadline: new Date(NOW - HOUR).toISOString() }),
      ],
    });
    expect(actions).toEqual([]);
    expect(run({ data: { ...data, pausedCourseCount: 2 }, salesPause: true }).map((a) => a.key)).toEqual(['paused']);
  });

  it('compares with last month only when last month sold something', () => {
    expect(monthChange(1500, 1000)).toBe(50);
    expect(monthChange(500, 1000)).toBe(-50);
    expect(monthChange(800, 0)).toBeNull();
  });
});
