import { describe, expect, it } from 'vitest';
import type { PulseCourseSummary, PulseDomain, PulseOverview } from '@/services/pulse.service';
import { journeyLane, journeyLanes, laneStatusText } from './domain-journey';

const domain = (over: Partial<PulseDomain> = {}) =>
  ({ categoryId: 'd1', number: 1, name: 'Dữ liệu', pathTop: 2, verified: 0, ...over }) as PulseDomain;
const course = (tier: number, over: Partial<PulseCourseSummary> = {}) =>
  ({
    courseId: `c${tier}`, categoryId: 'd1', tier, zone: 'PATH', approved: false, slotStatus: 'TO_LEARN', progressPercent: 0, ...over,
  }) as PulseCourseSummary;
const overview = (courses: PulseCourseSummary[], domains: PulseDomain[] = [domain()]) =>
  ({ courses, domains }) as unknown as PulseOverview;

describe('journeyLane', () => {
  it('goes as far as the passed levels plus the share learned of the next course', () => {
    const lane = journeyLane(
      overview([course(1, { approved: true, slotStatus: 'COMPLETED' }), course(2, { slotStatus: 'IN_PROGRESS', progressPercent: 50 })]),
      domain(),
    );
    expect(lane.stations.map((s) => s.state)).toEqual(['done', 'learning']);
    expect(lane.position).toBe(1.5);
    expect(lane.status).toBe('learning');
    expect(laneStatusText(lane)).toBe('Đang học · 50%');
    expect(lane.stations.find((s) => s.goal)?.tier).toBe(2);
  });

  it('counts a level confirmed another way (practical evidence) as passed', () => {
    const lane = journeyLane(overview([course(1), course(2)]), domain({ verified: 1 }));
    expect(lane.stations[0]?.state).toBe('done');
    expect(lane.position).toBe(1);
    expect(laneStatusText(lane)).toBe('Còn 2 khóa');
  });

  it('reaches the station of a course waiting for its grade, and is met once the level is confirmed', () => {
    const waiting = journeyLane(overview([course(1, { slotStatus: 'IN_REVIEW' }), course(2)]), domain());
    expect(waiting.position).toBe(1);
    expect(laneStatusText(waiting)).toBe('Chờ chấm');

    const met = journeyLane(
      overview([course(1, { approved: true }), course(2, { approved: true })]),
      domain({ verified: 2 }),
    );
    expect(met.met).toBe(true);
    expect(laneStatusText(met)).toBe('Đã đạt chuẩn');
  });

  it('shows a level above the requirement only when the company has a course to learn beyond', () => {
    const without = journeyLane(overview([course(1), course(2)]), domain());
    expect(without.stations.map((s) => s.tier)).toEqual([1, 2]);
    const beyond = journeyLane(overview([course(1), course(2), course(3, { zone: 'OPTIONAL' })]), domain());
    expect(beyond.stations.map((s) => [s.tier, s.beyond])).toEqual([[1, false], [2, false], [3, true]]);
  });

  it('does not move past a level that is not passed, even if a higher course is open', () => {
    const lane = journeyLane(overview([course(1), course(2, { slotStatus: 'IN_PROGRESS', progressPercent: 80 })]), domain());
    expect(lane.position).toBe(0);
    expect(lane.status).toBe('learning');
  });

  it('lists only the domains the position requires', () => {
    const lanes = journeyLanes(overview([course(1)], [domain(), domain({ categoryId: 'd2', pathTop: 0 })]));
    expect(lanes.map((l) => l.domain.categoryId)).toEqual(['d1']);
  });
});
