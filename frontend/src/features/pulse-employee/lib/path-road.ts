import type { PulseCourseSummary, PulseDomain, PulseOverview } from '@/services/pulse.service';
import { stationState, type StationState } from './domain-journey';
import { isBeyond, meetsRequirement, visibleCourses } from './requirement';

/**
 * Đường đi của một lĩnh vực trên Lộ trình (EM-02): mỗi khóa doanh nghiệp có là một trạm, nối nhau bằng một đoạn đường.
 * Cùng luật trạm với "Hành trình tới chuẩn vị trí" ở Tổng quan (`stationState`): EM-01 và EM-02 luôn nói cùng một điều.
 *
 * Đoạn đường dẫn tới một trạm:
 * - `done`: trạm đã đạt — đường tô màu lĩnh vực;
 * - `active`: trạm trước đã đạt và trạm này đang học / chờ chấm / là việc tiếp theo — đường chạy;
 * - `beyond`: tới một khóa học vượt chưa bắt đầu;
 * - `todo`: còn phía trước.
 */
export type RoadLink = 'done' | 'active' | 'beyond' | 'todo';

export interface RoadStop {
  course: PulseCourseSummary;
  state: StationState;
  /** Khóa ở mức vị trí cần đạt (cờ đích). */
  goal: boolean;
  beyond: boolean;
  /** Khóa của "Việc tiếp theo". */
  next: boolean;
  /** Đoạn đường từ trạm trước tới trạm này; trạm đầu không có. */
  link: RoadLink | null;
}

export interface DomainRoad {
  stops: RoadStop[];
  /** Lĩnh vực có mức cần đạt (mức 0 = chỉ có khóa học vượt). */
  required: boolean;
  met: boolean;
  /** Khóa bắt buộc đã đạt / tổng; lĩnh vực không bắt buộc đếm mọi khóa. */
  done: number;
  total: number;
  /** Phần đã đi: 1 khi đã đạt mức cần đạt. */
  share: number;
}

const MOVING = new Set<StationState>(['learning', 'final', 'waiting']);

export function domainRoad(overview: PulseOverview, domain: PulseDomain, nextCourseId: string | null): DomainRoad {
  const goal = Math.max(0, Math.min(3, domain.pathTop));
  const stops: RoadStop[] = [];
  for (const course of visibleCourses(overview, domain)) {
    const state = stationState(course, course.tier, domain);
    const next = course.courseId === nextCourseId;
    const beyond = isBeyond(course);
    const previous = stops.at(-1);
    const link: RoadLink | null = !previous
      ? null
      : state === 'done'
        ? 'done'
        : previous.state === 'done' && (MOVING.has(state) || next)
          ? 'active'
          : beyond
            ? 'beyond'
            : 'todo';
    stops.push({ course, state, goal: goal > 0 && course.tier === goal, beyond, next, link });
  }

  const required = goal > 0;
  const met = required && meetsRequirement(domain);
  const counted = required ? stops.filter((s) => !s.beyond) : stops;
  const total = counted.length;
  const done = counted.filter((s) => s.state === 'done').length;
  const share = met ? 1 : total > 0 ? done / total : 0;
  return { stops, required, met, done, total, share };
}
