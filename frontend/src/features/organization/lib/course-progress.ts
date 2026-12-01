import type { CourseProgress, CourseProgressCourse, CourseProgressLearner } from '@/services/analytics.service';
import type { CapabilityProgressEmployee } from '@/services/intelligence.service';

/** A person learning a course who has not opened it for this many days has stopped. */
export const IDLE_DAYS = 14;

const DAY = 86_400_000;

/** Whole days since the person last opened the course, when they are learning it; null otherwise. */
export function idleDays(learner: Pick<CourseProgressLearner, 'stage' | 'lastActivityAt'>, now = new Date()): number | null {
  if (learner.stage !== 'LEARNING' || !learner.lastActivityAt) return null;
  return Math.max(0, Math.floor((now.getTime() - new Date(learner.lastActivityAt).getTime()) / DAY));
}

/** Where the learning that closes one gap stands: the course on the person's path that comes next. */
export type GapStage = 'LEARNING' | 'REVIEW' | 'NOT_STARTED' | 'NOT_BOUGHT';

export interface GapLearning {
  employeeId: string;
  domain: number;
  /** Level now and required in the domain. */
  now: number;
  required: number;
  stage: GapStage;
  course: CourseProgressCourse;
  progress: number;
  idleDays: number | null;
}

/**
 * The learning of each gap of a person (a domain below the required level, compared with the survey). A course opens
 * only once the lower one of its domain is passed, so what comes next is the course being learned or waiting for its
 * decision, else the first course of the path not completed: not started, or not bought by the company.
 */
export function gapLearning(person: CapabilityProgressEmployee, data: CourseProgress, now = new Date()): GapLearning[] {
  const rows = new Map(data.learners.filter((learner) => learner.employeeId === person.employeeId).map((learner) => [learner.courseCode, learner]));
  const result: GapLearning[] = [];
  for (const domain of person.domains) {
    if (domain.now == null || domain.now >= domain.required) continue;
    const path = data.courses.filter((course) => course.domainNumber === domain.number && course.level <= domain.required)
      .sort((a, b) => a.level - b.level);
    const active = [...path].reverse().find((course) => {
      const stage = rows.get(course.code)?.stage;
      return stage === 'LEARNING' || stage === 'REVIEW';
    });
    const course = active ?? path.find((item) => rows.get(item.code)?.stage !== 'COMPLETED');
    if (!course) continue;
    const row = rows.get(course.code);
    const stage: GapStage = !course.owned ? 'NOT_BOUGHT' : row?.stage === 'LEARNING' || row?.stage === 'REVIEW' ? row.stage : 'NOT_STARTED';
    result.push({
      employeeId: person.employeeId, domain: domain.number, now: domain.now, required: domain.required, stage, course,
      progress: stage === 'NOT_STARTED' || stage === 'NOT_BOUGHT' ? 0 : row?.progressPercent ?? 0,
      idleDays: row ? idleDays(row, now) : null,
    });
  }
  return result;
}

export const GAP_STAGES: GapStage[] = ['LEARNING', 'REVIEW', 'NOT_STARTED', 'NOT_BOUGHT'];

/**
 * Every course a person still has to finish to reach the required level of the domains they are below in: the
 * domain's path from Cơ bản up to the required level without the courses completed (a course opens only once the lower
 * one is passed and the survey never skips one, so a person placed at Trung cấp by the survey still has Cơ bản to pass).
 */
export function gapCourses(person: CapabilityProgressEmployee, data: CourseProgress, now = new Date()): GapLearning[] {
  const rows = new Map(data.learners.filter((learner) => learner.employeeId === person.employeeId).map((learner) => [learner.courseCode, learner]));
  const result: GapLearning[] = [];
  for (const domain of person.domains) {
    if (domain.now == null || domain.now >= domain.required) continue;
    const path = data.courses.filter((course) => course.domainNumber === domain.number && course.level <= domain.required)
      .sort((a, b) => a.level - b.level);
    for (const course of path) {
      const row = rows.get(course.code);
      if (row?.stage === 'COMPLETED') continue;
      const stage: GapStage = !course.owned ? 'NOT_BOUGHT' : row?.stage === 'LEARNING' || row?.stage === 'REVIEW' ? row.stage : 'NOT_STARTED';
      result.push({
        employeeId: person.employeeId, domain: domain.number, now: domain.now, required: domain.required, stage, course,
        progress: stage === 'NOT_STARTED' || stage === 'NOT_BOUGHT' ? 0 : row?.progressPercent ?? 0,
        idleDays: row ? idleDays(row, now) : null,
      });
    }
  }
  return result;
}

export interface GapPipeline {
  /** Courses still to finish, over everyone (a person with three of them counts three). */
  total: number;
  counts: Record<GapStage, number>;
  /** People below the required level in a domain who have a course left to finish. */
  people: number;
  /** Of them, people learning one of those courses or waiting for its final's decision. */
  learningPeople: number;
  /** Of them, people learning one without opening it for {@link IDLE_DAYS} days. */
  idlePeople: number;
  items: (GapLearning & { person: CapabilityProgressEmployee })[];
}

/** Every course the people in scope still have to finish to reach their required level, with where it stands. */
export function gapPipeline(people: CapabilityProgressEmployee[], data: CourseProgress, now = new Date()): GapPipeline {
  const items = people.flatMap((person) => gapCourses(person, data, now).map((gap) => ({ ...gap, person })));
  const counts: Record<GapStage, number> = { LEARNING: 0, REVIEW: 0, NOT_STARTED: 0, NOT_BOUGHT: 0 };
  items.forEach((item) => { counts[item.stage] += 1; });
  const peopleOf = (list: typeof items) => new Set(list.map((item) => item.employeeId)).size;
  return {
    total: items.length, counts, items,
    people: peopleOf(items),
    learningPeople: peopleOf(items.filter((item) => item.stage === 'LEARNING' || item.stage === 'REVIEW')),
    idlePeople: peopleOf(items.filter((item) => (item.idleDays ?? 0) >= IDLE_DAYS)),
  };
}

/** A person on a course of their path: learning it (at its share of modules passed) or waiting for the final's decision. */
export interface RoadTraveller {
  employeeId: string;
  name: string;
  stage: 'LEARNING' | 'REVIEW';
  progress: number;
  idleDays: number | null;
}

/** One course of a domain's road. */
export interface RoadCourse {
  level: number;
  course?: CourseProgressCourse;
  /** Everyone below the required level who still has to finish it, with where they stand with it. */
  need: GapPipeline['items'];
}

/**
 * One domain as the road of its courses (Cơ bản → Trung cấp → Nâng cao) for the people below the required level: who
 * still has to finish each course, who is on it now, how many wait before each one (learning nothing of the domain;
 * their next course is the one after the stop) and how many already are at their level.
 */
export interface LearningRoad {
  domain: number;
  courses: RoadCourse[];
  /** Before Cơ bản, Trung cấp, Nâng cao: people whose next course it is and who have not started it. */
  waiting: number[];
  /** Of them, people whose next course is not bought. */
  blocked: number[];
  /** On Cơ bản, Trung cấp, Nâng cao: people learning it or waiting for the final's decision, furthest first. */
  travellers: RoadTraveller[][];
  /** People with a result at the level their position requires. */
  arrived: number;
  /** People with a result in this domain. */
  compared: number;
}

export function learningRoads(people: CapabilityProgressEmployee[], data: CourseProgress, items: GapPipeline['items']): LearningRoad[] {
  const roads: LearningRoad[] = [1, 2, 3, 4, 5, 6].map((domain) => ({
    domain, waiting: [0, 0, 0], blocked: [0, 0, 0], travellers: [[], [], []], arrived: 0, compared: 0,
    courses: [1, 2, 3].map((level) => ({ level, need: [], course: data.courses.find((course) => course.domainNumber === domain && course.level === level) })),
  }));
  const byPersonDomain = new Map<string, GapPipeline['items']>();
  for (const item of items) {
    roads[item.domain - 1]?.courses[item.course.level - 1]?.need.push(item);
    const key = `${item.employeeId}|${item.domain}`;
    byPersonDomain.set(key, [...(byPersonDomain.get(key) ?? []), item]);
  }
  for (const list of byPersonDomain.values()) {
    const road = roads[list[0].domain - 1];
    if (!road) continue;
    const active = [...list].reverse().find((item) => item.stage === 'LEARNING' || item.stage === 'REVIEW');
    if (active) {
      road.travellers[active.course.level - 1]?.push({
        employeeId: active.employeeId, name: active.person.name, stage: active.stage as RoadTraveller['stage'],
        progress: active.stage === 'REVIEW' ? 100 : active.progress, idleDays: active.idleDays,
      });
      continue;
    }
    const next = [...list].sort((a, b) => a.course.level - b.course.level)[0];
    road.waiting[next.course.level - 1] += 1;
    if (next.stage === 'NOT_BOUGHT') road.blocked[next.course.level - 1] += 1;
  }
  for (const person of people) {
    if (!person.assessed) continue;
    for (const domain of person.domains) {
      const road = roads[domain.number - 1];
      if (!road || domain.now == null) continue;
      road.compared += 1;
      if (domain.now >= domain.required) road.arrived += 1;
    }
  }
  for (const road of roads) for (const list of road.travellers) list.sort((a, b) => b.progress - a.progress || a.name.localeCompare(b.name, 'vi'));
  return roads;
}

/** The course most people still have to finish (the first one on a tie). */
export function busiestCourse(roads: LearningRoad[]): { domain: number; course: RoadCourse } | undefined {
  let best: { domain: number; course: RoadCourse } | undefined;
  for (const road of roads) for (const course of road.courses) {
    if (course.need.length > (best?.course.need.length ?? 0)) best = { domain: road.domain, course };
  }
  return best;
}
