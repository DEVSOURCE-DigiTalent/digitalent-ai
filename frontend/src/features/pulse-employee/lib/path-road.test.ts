import { describe, expect, it } from 'vitest';
import type { PulseCourseSummary, PulseDomain, PulseOverview } from '@/services/pulse.service';
import { domainRoad } from './path-road';

const domain = (over: Partial<PulseDomain> = {}) =>
  ({ categoryId: 'd1', number: 1, name: 'Dữ liệu', pathTop: 2, verified: 0, ...over }) as PulseDomain;
const course = (tier: number, over: Partial<PulseCourseSummary> = {}) =>
  ({
    courseId: `c${tier}`, categoryId: 'd1', tier, zone: 'PATH', approved: false, slotStatus: 'TO_LEARN', progressPercent: 0, ...over,
  }) as PulseCourseSummary;
const overview = (courses: PulseCourseSummary[]) => ({ courses, domains: [] }) as unknown as PulseOverview;

describe('domainRoad', () => {
  it('colours the road up to the passed course, runs it into the course being learned and dashes the way beyond', () => {
    const road = domainRoad(overview([
      course(1, { approved: true, slotStatus: 'COMPLETED' }),
      course(2, { slotStatus: 'IN_PROGRESS', progressPercent: 40 }),
      course(3, { zone: 'OPTIONAL' }),
    ]), domain(), null);
    expect(road.stops.map((s) => [s.state, s.link])).toEqual([['done', null], ['learning', 'active'], ['open', 'beyond']]);
    expect(road.stops.map((s) => s.goal)).toEqual([false, true, false]);
    expect([road.done, road.total, road.share]).toEqual([1, 2, 0.5]);
  });

  it('runs the road into the next step even before it is started, and not past a level that is not passed', () => {
    const next = domainRoad(overview([course(1, { approved: true }), course(2)]), domain(), 'c2');
    expect(next.stops[1]).toMatchObject({ next: true, link: 'active' });

    const stuck = domainRoad(overview([course(1), course(2, { slotStatus: 'IN_PROGRESS' })]), domain(), null);
    expect(stuck.stops[1]?.link).toBe('todo');
  });

  it('fills the whole way once the level is met, and counts every course of a domain the position does not require', () => {
    const met = domainRoad(overview([course(1, { approved: true }), course(2, { approved: true })]), domain({ verified: 2 }), null);
    expect([met.met, met.share]).toEqual([true, 1]);

    const optional = domainRoad(
      overview([course(1, { zone: 'OPTIONAL', approved: true }), course(2, { zone: 'OPTIONAL' })]),
      domain({ pathTop: 0 }),
      null,
    );
    expect([optional.required, optional.met, optional.done, optional.total]).toEqual([false, false, 1, 2]);
    expect(optional.stops.some((s) => s.goal)).toBe(false);
  });
});
