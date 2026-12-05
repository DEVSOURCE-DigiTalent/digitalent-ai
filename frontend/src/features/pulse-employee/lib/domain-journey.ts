import type { PulseCourseSummary, PulseDomain, PulseOverview } from '@/services/pulse.service';
import { meetsRequirement, remainingRequired, visibleCourses } from './requirement';

/**
 * "Hành trình tới chuẩn vị trí" trên Tổng quan (EM-01): mỗi lĩnh vực là một đường đi qua các trạm Cơ bản → Trung cấp →
 * Nâng cao, trên cùng một thước 0–3 cho mọi lĩnh vực, cờ đích ở mức vị trí cần đạt. Chỉ đọc dữ liệu `overview`, không tính lại
 * luật: khóa đạt = `approved` hoặc cấp đã được xác nhận (`verified`), mức cần đạt = `pathTop`.
 */
export type StationState = 'done' | 'learning' | 'final' | 'waiting' | 'open' | 'blocked' | 'locked';

export interface JourneyStation {
  tier: number;
  course: PulseCourseSummary | null;
  state: StationState;
  /** Trạm là mức vị trí cần đạt. */
  goal: boolean;
  /** Trạm trên mức cần đạt (khóa học vượt). */
  beyond: boolean;
}

export type LaneStatus = 'met' | 'waiting' | 'learning' | 'started' | 'new';

export interface JourneyLane {
  domain: PulseDomain;
  stations: JourneyStation[];
  /** Độ dài đã đi trên thước 0–3 (cấp đạt + phần đang học của trạm kế). */
  position: number;
  goal: number;
  met: boolean;
  remaining: number;
  status: LaneStatus;
  /** % đã học của khóa đang học trên đường, khi có. */
  learningPercent: number | null;
}

export const JOURNEY_LEVELS = [1, 2, 3] as const;

const WAITING = new Set(['PRE_REVIEW', 'IN_REVIEW']);
const BLOCKED = new Set(['PURCHASE_NEEDED', 'RND_REVIEW']);
const OPEN = new Set(['PRE_ASSESSMENT', 'TO_LEARN', 'RETRY_WAIT', 'NEEDS_SUPPORT']);

/** State of a level on the road: passed (course approved or level confirmed another way), in progress, open or closed. */
export function stationState(course: PulseCourseSummary | null, tier: number, domain: PulseDomain): StationState {
  if (course?.approved || tier <= domain.verified) return 'done';
  if (!course) return 'locked';
  if (course.slotStatus === 'COMPLETED') return 'done';
  if (WAITING.has(course.slotStatus)) return 'waiting';
  if (course.slotStatus === 'FINAL_READY') return 'final';
  if (course.slotStatus === 'IN_PROGRESS') return 'learning';
  if (BLOCKED.has(course.slotStatus)) return 'blocked';
  if (OPEN.has(course.slotStatus)) return 'open';
  return 'locked';
}

export function journeyLane(overview: PulseOverview, domain: PulseDomain): JourneyLane {
  const courses = visibleCourses(overview, domain);
  const goal = Math.max(0, Math.min(3, domain.pathTop));
  const stations: JourneyStation[] = [];
  for (const tier of JOURNEY_LEVELS) {
    const course = courses.find((c) => c.tier === tier) ?? null;
    const beyond = tier > goal;
    // Trên mức cần đạt chỉ hiện trạm khi công ty có khóa học vượt ở cấp đó.
    if (beyond && !course) continue;
    stations.push({ tier, course, state: stationState(course, tier, domain), goal: tier === goal, beyond });
  }

  // Đã đi tới đâu: các trạm đạt liên tiếp từ Cơ bản, rồi phần đang làm của trạm kế tiếp.
  let reached = 0;
  for (const station of stations) {
    if (station.state !== 'done' || station.tier !== reached + 1) break;
    reached = station.tier;
  }
  const next = stations.find((s) => s.tier === reached + 1);
  const learningPercent = next && (next.state === 'learning' || next.state === 'final') ? next.course?.progressPercent ?? 0 : null;
  const partial = !next
    ? 0
    : next.state === 'waiting'
      ? 1
      : next.state === 'final'
        ? 0.94
        : next.state === 'learning'
          ? Math.min(0.9, Math.max(0.06, (next.course?.progressPercent ?? 0) / 100))
          : 0;
  const position = Math.min(3, reached + partial);

  const met = meetsRequirement(domain);
  const remaining = remainingRequired(overview, domain).length;
  const onPath = stations.filter((s) => !s.beyond);
  const status: LaneStatus = met
    ? 'met'
    : onPath.some((s) => s.state === 'waiting')
      ? 'waiting'
      : onPath.some((s) => s.state === 'learning' || s.state === 'final')
        ? 'learning'
        : reached > 0
          ? 'started'
          : 'new';

  return { domain, stations, position, goal, met, remaining, status, learningPercent };
}

export function journeyLanes(overview: PulseOverview): JourneyLane[] {
  return overview.domains.filter((d) => d.pathTop > 0).map((d) => journeyLane(overview, d));
}

/** Một dòng trạng thái của lĩnh vực, ngắn, cùng nghĩa với thẻ trên Lộ trình. */
export function laneStatusText(lane: JourneyLane): string {
  switch (lane.status) {
    case 'met':
      return 'Đã đạt chuẩn';
    case 'waiting':
      return 'Chờ chấm';
    case 'learning':
      return lane.learningPercent && lane.learningPercent > 0 ? `Đang học · ${lane.learningPercent}%` : 'Đang học';
    case 'started':
      return `Còn ${lane.remaining} khóa`;
    default:
      return 'Chưa bắt đầu';
  }
}
