import { describe, expect, it } from 'vitest';
import type { CourseProgress, CourseProgressCourse, CourseProgressLearner } from '@/services/analytics.service';
import type { CapabilityProgressEmployee, CapabilityProgressEmployeeDomain } from '@/services/intelligence.service';
import { busiestCourse, gapLearning, gapPipeline, idleDays, learningRoads } from './course-progress';

const NOW = new Date('2026-11-30T10:00:00Z');
const course = (code: string, domainNumber: number, level: number, extra: Partial<CourseProgressCourse> = {}): CourseProgressCourse => ({
  courseId: `id-${code}`, code, title: code, domainNumber, level, owned: true,
  required: 0, completed: 0, review: 0, learning: 0, notStarted: 0, learningProgress: 0, beyond: 0, ...extra,
});
const row = (employeeId: string, courseCode: string, stage: CourseProgressLearner['stage'], progressPercent = 0, lastActivityAt: string | null = null, required = true): CourseProgressLearner =>
  ({ employeeId, name: employeeId, positionId: 'p', positionName: 'P', courseCode, stage, progressPercent, required, lastActivityAt });
const d = (number: number, required: number, now: number | null): CapabilityProgressEmployeeDomain =>
  ({ categoryId: `c${number}`, number, name: `Lĩnh vực ${number}`, required, atSurvey: now, now });
const person = (employeeId: string, domains: CapabilityProgressEmployeeDomain[]): CapabilityProgressEmployee => ({
  employeeId, name: employeeId, departmentName: null, positionName: 'P', departmentId: 'd', positionId: 'p',
  assessed: true, gapsAtSurvey: 0, gapsNow: 0, levelsGained: 0, domains,
});

// Domain 1: Basic, Intermediate bought, Advanced not bought. Domain 2: Basic, Intermediate not bought.
const data: CourseProgress = {
  employees: 3,
  courses: [
    course('M1-F', 1, 1, { required: 3, completed: 2, learning: 1 }),
    course('M1-I', 1, 2, { required: 2, learning: 1, review: 1 }),
    course('M1-A', 1, 3, { owned: false, required: 2, notStarted: 2 }),
    course('M2-F', 2, 1, { required: 1, notStarted: 1 }),
    course('M2-I', 2, 2, { owned: false, required: 1, notStarted: 1 }),
    course('M3-I', 3, 2, { beyond: 1 }),
  ],
  learners: [
    row('an', 'M1-F', 'COMPLETED', 100, '2026-11-01T08:00:00Z'),
    row('an', 'M1-I', 'LEARNING', 50, '2026-11-10T08:00:00Z'),        // 20 days ago: stopped
    row('binh', 'M1-F', 'COMPLETED', 100),
    row('binh', 'M1-I', 'REVIEW', 100),
    row('binh', 'M2-F', 'NOT_STARTED'),
    row('chi', 'M1-F', 'LEARNING', 25, '2026-11-29T08:00:00Z'),
    row('chi', 'M3-I', 'LEARNING', 10, '2026-11-29T08:00:00Z', false),
  ],
};

describe('course progress helpers', () => {
  it('counts the days since a learner last opened the course, only while learning', () => {
    expect(idleDays(data.learners[1], NOW)).toBe(20);
    expect(idleDays(data.learners[0], NOW)).toBeNull();
    expect(idleDays(row('x', 'M1-F', 'LEARNING'), NOW)).toBeNull();
  });

  it('follows each gap to the course that comes next on its path', () => {
    // An: Basic → needs Advanced in data, Intermediate opened 20 days ago
    expect(gapLearning(person('an', [d(1, 3, 1)]), data, NOW)).toEqual([
      expect.objectContaining({ domain: 1, stage: 'LEARNING', progress: 50, idleDays: 20, course: expect.objectContaining({ code: 'M1-I' }) }),
    ]);
    // Bình: Intermediate waits for its decision; in domain 2 Basic is not started
    expect(gapLearning(person('binh', [d(1, 3, 1), d(2, 2, 0)]), data, NOW).map((g) => [g.domain, g.stage, g.course.code])).toEqual([
      [1, 'REVIEW', 'M1-I'], [2, 'NOT_STARTED', 'M2-F'],
    ]);
    // Intermediate done, Advanced not bought
    const done = { ...data, learners: [row('dung', 'M1-F', 'COMPLETED', 100), row('dung', 'M1-I', 'COMPLETED', 100)] };
    expect(gapLearning(person('dung', [d(1, 3, 2)]), done, NOW).map((g) => [g.stage, g.course.code])).toEqual([['NOT_BOUGHT', 'M1-A']]);
    // a domain at its required level is no gap
    expect(gapLearning(person('em', [d(1, 1, 1)]), data, NOW)).toEqual([]);
  });

  it('counts every course still to finish up to the required level, and the people behind them', () => {
    const pipeline = gapPipeline([person('an', [d(1, 3, 1)]), person('binh', [d(1, 3, 1), d(2, 2, 0)])], data, NOW);
    // An: Intermediate learning + Advanced not bought; Bình: Intermediate waiting + Advanced, Basic 2 not started + Intermediate 2
    expect(pipeline.items.map((item) => [item.employeeId, item.course.code, item.stage])).toEqual([
      ['an', 'M1-I', 'LEARNING'], ['an', 'M1-A', 'NOT_BOUGHT'],
      ['binh', 'M1-I', 'REVIEW'], ['binh', 'M1-A', 'NOT_BOUGHT'], ['binh', 'M2-F', 'NOT_STARTED'], ['binh', 'M2-I', 'NOT_BOUGHT'],
    ]);
    expect(pipeline.counts).toEqual({ LEARNING: 1, REVIEW: 1, NOT_STARTED: 1, NOT_BOUGHT: 3 });
    expect(pipeline).toMatchObject({ total: 6, people: 2, learningPeople: 2, idlePeople: 1 });
    // the survey never skips a course: placed at Intermediate without Basic done, Basic is still to pass
    expect(gapPipeline([person('dung', [d(2, 2, 1)])], data, NOW).items.map((item) => item.course.code)).toEqual(['M2-F', 'M2-I']);
  });

  it('lays each domain out as the road of its courses: who is on each one, who waits before it, who has arrived', () => {
    const people = [person('an', [d(1, 3, 1)]), person('binh', [d(1, 3, 1), d(2, 2, 0)]), person('em', [d(1, 1, 1)])];
    const pipeline = gapPipeline(people, data, NOW);
    const roads = learningRoads(people, data, pipeline.items);
    const [dataRoad, communication] = roads;
    // domain 1: An learns Intermediate (50%, stalled 20 days), Bình's Intermediate final waits; Em is at her level
    expect(dataRoad.travellers[1].map((t) => [t.employeeId, t.stage, t.progress, t.idleDays])).toEqual([['binh', 'REVIEW', 100, null], ['an', 'LEARNING', 50, 20]]);
    expect(dataRoad).toMatchObject({ waiting: [0, 0, 0], arrived: 1, compared: 3 });
    // every course still to finish, Advanced not bought
    expect(dataRoad.courses.map((c) => [c.level, c.need.length, c.course?.owned])).toEqual([[1, 0, true], [2, 2, true], [3, 2, false]]);
    // domain 2: Bình has not started Basic (waits before it); Intermediate is not bought
    expect(communication).toMatchObject({ waiting: [1, 0, 0], blocked: [0, 0, 0], arrived: 0, compared: 1 });
    expect(communication.courses.map((c) => c.need.length)).toEqual([1, 1, 0]);
    expect(busiestCourse(roads)).toMatchObject({ domain: 1, course: { level: 2 } });
    // waiting before a course that is not bought counts as blocked
    const stuck = gapPipeline([person('dung', [d(1, 3, 2)])], { ...data, learners: [row('dung', 'M1-F', 'COMPLETED', 100), row('dung', 'M1-I', 'COMPLETED', 100)] }, NOW);
    expect(learningRoads([], data, stuck.items)[0]).toMatchObject({ waiting: [0, 0, 1], blocked: [0, 0, 1] });
  });
});
