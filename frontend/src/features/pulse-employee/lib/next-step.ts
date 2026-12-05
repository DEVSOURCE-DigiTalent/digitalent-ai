import type { PulseCourseSummary, PulseOverview } from '@/services/pulse.service';
import { meetsRequirement } from './requirement';
import { PULSE_PATHS } from './paths';

/**
 * Bài kiểm tra đầu vào của một khóa, như backend `PulseRules.SkipTest*`: số câu, phút, số lần, % để đạt.
 * Chỉ dùng cho lời giải thích; trang làm bài đọc số thật từ API.
 */
export const SKIP_TEST_FACTS = { questions: 20, minutes: 30, attempts: 1, passPercent: 80 } as const;

/** Một câu cho nhân viên biết bài kiểm tra đầu vào là gì trước khi bấm. */
export const skipTestSummary = () =>
  `${SKIP_TEST_FACTS.questions} câu, ${SKIP_TEST_FACTS.minutes} phút, chỉ làm một lần. Đạt từ ${SKIP_TEST_FACTS.passPercent}% thì vào thẳng bài cuối khóa.`;

/**
 * Việc tiếp theo trên trang Tổng quan, từ `overview.nextSteps` (backend đã xếp: nộp bài cuối → học tiếp → kiểm tra đầu vào →
 * bắt đầu học; khóa bắt buộc trước khóa học vượt). Không còn việc thì nói vì sao: đang chờ chấm, đã đạt mọi mức vị trí,
 * hay khóa còn lại đang chờ công ty mua / duyệt.
 */
export type NextStepView =
  | { kind: 'step'; course: PulseCourseSummary; later: PulseCourseSummary[] }
  | { kind: 'waiting'; count: number }
  | { kind: 'done' }
  | { kind: 'blocked'; reason: 'purchase' | 'review' }
  | { kind: 'none' };

const isWaiting = (course: PulseCourseSummary) => course.slotStatus === 'PRE_REVIEW' || course.slotStatus === 'IN_REVIEW';

export function nextStepView(overview: Pick<PulseOverview, 'nextSteps' | 'courses' | 'domains'>): NextStepView {
  const [first, ...later] = overview.nextSteps;
  if (first) return { kind: 'step', course: first, later: later.slice(0, 2) };
  const waiting = overview.courses.filter(isWaiting).length;
  if (waiting > 0) return { kind: 'waiting', count: waiting };
  const required = overview.domains.filter((d) => d.pathTop > 0);
  if (required.length > 0 && required.every(meetsRequirement)) return { kind: 'done' };
  const left = overview.courses.filter((c) => c.zone === 'PATH' && !c.approved);
  if (left.some((c) => c.slotStatus === 'PURCHASE_NEEDED')) return { kind: 'blocked', reason: 'purchase' };
  if (left.some((c) => c.slotStatus === 'RND_REVIEW')) return { kind: 'blocked', reason: 'review' };
  return { kind: 'none' };
}

/** Việc cần làm với một khóa trong danh sách việc tiếp theo, và trang mở ra. */
export function stepAction(course: PulseCourseSummary): { label: string; to: string } {
  switch (course.slotStatus) {
    case 'FINAL_READY':
      return { label: 'Làm bài cuối khóa', to: PULSE_PATHS.final(course.courseId) };
    case 'PRE_ASSESSMENT':
      return { label: 'Kiểm tra đầu vào', to: PULSE_PATHS.skipTest(course.courseId) };
    case 'IN_PROGRESS':
      return { label: 'Học tiếp', to: PULSE_PATHS.course(course.courseId) };
    default:
      return { label: 'Bắt đầu học', to: PULSE_PATHS.course(course.courseId) };
  }
}

/** Vì sao đây là việc nên làm, trong một câu. */
export function stepReason(course: PulseCourseSummary): string {
  switch (course.slotStatus) {
    case 'FINAL_READY':
      return 'Bạn đã qua mọi mô đun. Làm bài cuối khóa để được công nhận.';
    case 'IN_PROGRESS':
      return course.moduleCount > 0
        ? `Đã qua ${course.modulesPassed}/${course.moduleCount} mô đun.`
        : 'Bạn đang học dở khóa này.';
    case 'PRE_ASSESSMENT':
      return `Kiểm tra đầu vào trước khi học: ${skipTestSummary()}`;
    default:
      return 'Khóa kế tiếp trên lộ trình của bạn.';
  }
}

/** Trang bài đã nộp của một khóa đang chờ: bài cuối khóa, bài đánh giá đầu vào cũ, hoặc trang khóa khi công ty đang duyệt. */
export function submittedPath(course: PulseCourseSummary): string {
  if (course.slotStatus === 'PRE_REVIEW') return PULSE_PATHS.preAssessment(course.courseId);
  if (course.slotStatus === 'IN_REVIEW') return PULSE_PATHS.final(course.courseId);
  return PULSE_PATHS.course(course.courseId);
}
