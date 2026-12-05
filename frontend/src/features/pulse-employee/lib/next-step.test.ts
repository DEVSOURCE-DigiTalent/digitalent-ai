import { describe, expect, it } from 'vitest';
import type { PulseCourseSummary, PulseDomain } from '@/services/pulse.service';
import { nextStepView, skipTestSummary, stepAction, stepReason, submittedPath } from './next-step';
import { PULSE_PATHS } from './paths';

const course = (over: Partial<PulseCourseSummary> = {}) =>
  ({ courseId: 'c1', title: 'Khóa', tier: 1, zone: 'PATH', approved: false, slotStatus: 'TO_LEARN', moduleCount: 3, modulesPassed: 0, ...over }) as PulseCourseSummary;
const domain = (over: Partial<PulseDomain> = {}) => ({ categoryId: 'd1', pathTop: 2, verified: 0, ...over }) as PulseDomain;

describe('nextStepView', () => {
  it('takes the first step the server ranked and keeps the next two for later', () => {
    const steps = [course({ courseId: 'a' }), course({ courseId: 'b' }), course({ courseId: 'c' }), course({ courseId: 'd' })];
    const view = nextStepView({ nextSteps: steps, courses: steps, domains: [domain()] });
    expect(view).toMatchObject({ kind: 'step', course: { courseId: 'a' } });
    expect(view.kind === 'step' && view.later.map((c) => c.courseId)).toEqual(['b', 'c']);
  });

  it('says the employee is waiting for a grade when nothing is left to do but exams are in review', () => {
    const courses = [course({ slotStatus: 'IN_REVIEW' }), course({ courseId: 'c2', slotStatus: 'PRE_REVIEW' })];
    expect(nextStepView({ nextSteps: [], courses, domains: [domain()] })).toEqual({ kind: 'waiting', count: 2 });
  });

  it('is done once every domain the position requires is met', () => {
    const domains = [domain({ verified: 2 }), domain({ categoryId: 'd2', pathTop: 0 })];
    expect(nextStepView({ nextSteps: [], courses: [], domains })).toEqual({ kind: 'done' });
  });

  it('explains a required course the company has not bought or is still reviewing', () => {
    expect(nextStepView({ nextSteps: [], courses: [course({ slotStatus: 'PURCHASE_NEEDED' })], domains: [domain()] }))
      .toEqual({ kind: 'blocked', reason: 'purchase' });
    expect(nextStepView({ nextSteps: [], courses: [course({ slotStatus: 'RND_REVIEW' })], domains: [domain()] }))
      .toEqual({ kind: 'blocked', reason: 'review' });
  });

  it('does not call a position without requirements done', () => {
    expect(nextStepView({ nextSteps: [], courses: [], domains: [domain({ pathTop: 0 })] })).toEqual({ kind: 'none' });
  });
});

describe('step wording', () => {
  it('opens the page of the action', () => {
    expect(stepAction(course({ slotStatus: 'FINAL_READY' }))).toEqual({ label: 'Làm bài cuối khóa', to: PULSE_PATHS.final('c1') });
    expect(stepAction(course({ slotStatus: 'PRE_ASSESSMENT' }))).toEqual({ label: 'Kiểm tra đầu vào', to: PULSE_PATHS.skipTest('c1') });
    expect(stepAction(course({ slotStatus: 'IN_PROGRESS' }))).toEqual({ label: 'Học tiếp', to: PULSE_PATHS.course('c1') });
  });

  it('states the entry test rules before the employee starts it', () => {
    expect(skipTestSummary()).toBe('20 câu, 30 phút, chỉ làm một lần. Đạt từ 80% thì vào thẳng bài cuối khóa.');
    expect(stepReason(course({ slotStatus: 'PRE_ASSESSMENT' }))).toContain(skipTestSummary());
    expect(stepReason(course({ slotStatus: 'IN_PROGRESS', modulesPassed: 2 }))).toBe('Đã qua 2/3 mô đun.');
  });

  it('links a waiting course to the work that was sent', () => {
    expect(submittedPath(course({ slotStatus: 'IN_REVIEW' }))).toBe(PULSE_PATHS.final('c1'));
    expect(submittedPath(course({ slotStatus: 'PRE_REVIEW' }))).toBe(PULSE_PATHS.preAssessment('c1'));
    expect(submittedPath(course({ slotStatus: 'RND_REVIEW' }))).toBe(PULSE_PATHS.course('c1'));
  });
});
