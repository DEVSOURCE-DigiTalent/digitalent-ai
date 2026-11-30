import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { learningContentQueryOptions } from '@/lib/learning-content-query';
import {
  mentorEnterpriseService,
  pulseReviewService,
  pulseService,
  type PulseAnswer,
  type PulseAiDetailEvidenceKey,
  type PulseCriterionEvaluationInput,
  type PulseDecision,
  type PulseFinalReviewQueue,
  type PulseSupportAction,
} from '../services/pulse.service';

/** Query keys của trang nhân viên Pulse — mọi dữ liệu dưới ['pulse'] để làm mới cùng lúc sau mỗi thao tác. */
export const PULSE_KEYS = {
  all: ['pulse'] as const,
  overview: ['pulse', 'overview'] as const,
  course: (courseId?: string) => ['pulse', 'courses', courseId] as const,
  module: (courseId?: string, moduleId?: string) => ['pulse', 'courses', courseId, 'modules', moduleId] as const,
  preAssessment: (courseId?: string) => ['pulse', 'courses', courseId, 'pre-assessment'] as const,
  final: (courseId?: string) => ['pulse', 'courses', courseId, 'final'] as const,
  skipTest: (courseId?: string) => ['pulse', 'courses', courseId, 'skip-test'] as const,
  outcomes: ['pulse', 'outcomes'] as const,
  outcome: (outcomeId?: string) => ['pulse', 'outcomes', outcomeId] as const,
  finalReviews: (includeReviewed = false, organizationId?: string, departmentId?: string) =>
    ['pulse', 'final-reviews', { includeReviewed, organizationId: organizationId ?? null, departmentId: departmentId ?? null }] as const,
  mentorEnterprises: ['pulse', 'mentor-enterprises'] as const,
};

export function usePulseOverview(enabled = true) {
  return useQuery({ ...learningContentQueryOptions, enabled, queryKey: PULSE_KEYS.overview, queryFn: () => pulseService.getOverview().then((r) => r.data.data!) });
}

export function usePulseCourse(courseId?: string) {
  return useQuery({
    queryKey: PULSE_KEYS.course(courseId),
    ...learningContentQueryOptions,
    queryFn: () => pulseService.getCourse(courseId!).then((r) => r.data.data!),
    enabled: Boolean(courseId),
  });
}

export function usePulseModule(courseId?: string, moduleId?: string) {
  return useQuery({
    queryKey: PULSE_KEYS.module(courseId, moduleId),
    ...learningContentQueryOptions,
    queryFn: () => pulseService.getModule(courseId!, moduleId!).then((r) => r.data.data!),
    enabled: Boolean(courseId && moduleId),
  });
}

export function useMarkPulseModuleViewed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ courseId, moduleId }: { courseId: string; moduleId: string }) =>
      pulseService.markModuleViewed(courseId, moduleId).then((r) => r.data.data!),
    onSuccess: () => qc.invalidateQueries({ queryKey: PULSE_KEYS.all }),
  });
}

/** Mở lại một trang của mô đun (xem lại sau lần ôn tập chưa đạt). */
export function useMarkPulsePageViewed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ courseId, moduleId, lessonId }: { courseId: string; moduleId: string; lessonId: string }) =>
      pulseService.markPageViewed(courseId, moduleId, lessonId).then((r) => r.data.data!),
    onSuccess: (_, { courseId, moduleId }) => qc.invalidateQueries({ queryKey: PULSE_KEYS.module(courseId, moduleId) }),
  });
}

export function useSubmitPulseModuleQuiz() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ courseId, moduleId, answers, attemptNo }: { courseId: string; moduleId: string; answers: PulseAnswer[]; attemptNo?: number }) =>
      pulseService.submitModuleQuiz(courseId, moduleId, answers, attemptNo).then((r) => r.data.data!),
    // Đạt: tiến độ khóa đổi. Chưa đạt hoặc bộ câu đã đổi (QUIZ_CHANGED): tải lại mô đun để thấy trang cần xem lại / câu mới.
    onSettled: (result, _error, { courseId, moduleId }) =>
      qc.invalidateQueries({ queryKey: result?.passed ? PULSE_KEYS.all : PULSE_KEYS.module(courseId, moduleId) }),
  });
}

/** Bài kiểm tra vượt học của một khóa. */
export function usePulseSkipTest(courseId?: string) {
  return useQuery({
    queryKey: PULSE_KEYS.skipTest(courseId),
    ...learningContentQueryOptions,
    queryFn: () => pulseService.getSkipTest(courseId!).then((r) => r.data.data!),
    enabled: Boolean(courseId),
  });
}

/** Bắt đầu (hoặc mở lại) lần làm bài kiểm tra vượt học: trả đề và hạn nộp. */
export function useStartPulseSkipTest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (courseId: string) => pulseService.startSkipTest(courseId).then((r) => r.data.data!),
    onSuccess: (data, courseId) => {
      qc.setQueryData(PULSE_KEYS.skipTest(courseId), data);
      // exact: khóa của bài kiểm tra nằm dưới khóa của khóa học, không tải lại đề vừa nhận.
      void qc.invalidateQueries({ queryKey: PULSE_KEYS.course(courseId), exact: true });
    },
  });
}

/** Nộp bài kiểm tra vượt học; đạt thì tiến độ khóa đổi nên làm mới mọi dữ liệu Pulse. */
export function useSubmitPulseSkipTest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ courseId, attemptNo, answers }: { courseId: string; attemptNo: number; answers: PulseAnswer[] }) =>
      pulseService.submitSkipTest(courseId, attemptNo, answers).then((r) => r.data.data!),
    onSuccess: (data, { courseId }) => {
      qc.setQueryData(PULSE_KEYS.skipTest(courseId), data);
      void qc.invalidateQueries({ queryKey: PULSE_KEYS.all, predicate: (q) => q.queryKey[3] !== 'skip-test' });
    },
  });
}

/** Bài đánh giá trước khi học của một khóa. */
export function usePulsePreAssessment(courseId?: string) {
  return useQuery({
    queryKey: PULSE_KEYS.preAssessment(courseId),
    ...learningContentQueryOptions,
    queryFn: () => pulseService.getPreAssessment(courseId!).then((r) => r.data.data!),
    enabled: Boolean(courseId),
  });
}

export function usePulseFinal(courseId?: string) {
  return useQuery({
    queryKey: PULSE_KEYS.final(courseId),
    ...learningContentQueryOptions,
    queryFn: () => pulseService.getFinal(courseId!).then((r) => r.data.data!),
    enabled: Boolean(courseId),
  });
}

export function usePulseOutcomes() {
  return useQuery({ queryKey: PULSE_KEYS.outcomes, queryFn: () => pulseService.getOutcomes().then((r) => r.data.data!.items) });
}

export function usePulseOutcome(outcomeId?: string) {
  return useQuery({
    queryKey: PULSE_KEYS.outcome(outcomeId),
    queryFn: () => pulseService.getOutcome(outcomeId!).then((r) => r.data.data!),
    enabled: Boolean(outcomeId),
  });
}

/** Danh sách doanh nghiệp được giao cho Mentor (dùng thử được phân công + doanh nghiệp chính thức). */
export function useMentorEnterprises(enabled = true) {
  return useQuery({
    ...learningContentQueryOptions,
    queryKey: PULSE_KEYS.mentorEnterprises,
    queryFn: () => mentorEnterpriseService.list().then((r) => r.data.data!),
    enabled,
  });
}

/** Hàng chờ chấm bài cuối cấp (hoặc bài đánh giá đầu vào với quản lý). */
export interface UsePulseFinalReviewsOptions {
  enabled?: boolean;
  includeReviewed?: boolean;
  organizationId?: string;
  departmentId?: string;
  skipAi?: boolean;
}

export function usePulseFinalReviews(enabledOrOptions: boolean | UsePulseFinalReviewsOptions = true) {
  const enabled = typeof enabledOrOptions === 'boolean' ? enabledOrOptions : (enabledOrOptions.enabled ?? true);
  const includeReviewed = typeof enabledOrOptions === 'boolean' ? false : (enabledOrOptions.includeReviewed ?? false);
  const organizationId = typeof enabledOrOptions === 'boolean' ? undefined : enabledOrOptions.organizationId;
  const departmentId = typeof enabledOrOptions === 'boolean' ? undefined : enabledOrOptions.departmentId;
  const skipAi = typeof enabledOrOptions === 'boolean' ? false : (enabledOrOptions.skipAi ?? false);
  return useQuery({
    ...learningContentQueryOptions,
    queryKey: skipAi
      ? [...PULSE_KEYS.finalReviews(includeReviewed, organizationId, departmentId), 'no-ai']
      : PULSE_KEYS.finalReviews(includeReviewed, organizationId, departmentId),
    queryFn: () =>
      (skipAi
        ? pulseReviewService.getQueue(includeReviewed, organizationId, false, undefined, departmentId, undefined, true)
        : pulseReviewService.getQueue(includeReviewed, organizationId, false, undefined, departmentId)
      ).then((r) => r.data.data!),
    enabled,
  });
}

export function useRefreshPulseFinalAi({ mentor = false } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      includeReviewed = true,
      organizationId,
      submissionId,
      evidenceMetric,
    }: {
      includeReviewed?: boolean;
      organizationId?: string;
      submissionId?: string;
      evidenceMetric?: PulseAiDetailEvidenceKey;
    }) =>
      (mentor && submissionId
        ? pulseReviewService.analyzeMentorSubmission(submissionId, organizationId, evidenceMetric)
        : evidenceMetric
          ? pulseReviewService.getQueue(includeReviewed, organizationId, true, submissionId, undefined, evidenceMetric)
          : pulseReviewService.getQueue(includeReviewed, organizationId, true, submissionId))
        .then((r) => r.data.data!),
    onSuccess: (freshQueue, { includeReviewed = true, organizationId, submissionId }) => {
      qc.setQueryData<PulseFinalReviewQueue>(PULSE_KEYS.finalReviews(includeReviewed, organizationId), (current) => {
        if (!current) return mentor && submissionId ? undefined : freshQueue;
        if (!submissionId) return freshQueue;
        const freshItem = freshQueue.items.find((item) => item.submissionId === submissionId);
        const freshHint = freshItem?.aiHint;
        if (!freshItem || !freshHint) return current;

        return {
          ...current,
          items: current.items.map((item) => {
            if (item.submissionId !== submissionId || item.attemptNo !== freshItem.attemptNo) return item;
            if ((item.aiHint?.source === 'GEMINI' || item.aiHint?.detail) &&
                (freshHint.source === 'KEYWORD_FALLBACK' || (item.aiHint?.detail && !freshHint.detail))) {
              return item;
            }
            return { ...item, aiHint: freshHint };
          }),
        };
      });
    },
  });
}

export function useDecidePulseFinal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      submissionId,
      decision,
      reason,
      criterionEvaluations,
    }: {
      submissionId: string;
      decision: PulseDecision;
      reason: string;
      criterionEvaluations?: PulseCriterionEvaluationInput[];
    }) =>
      (criterionEvaluations && criterionEvaluations.length > 0
        ? pulseReviewService.decide(submissionId, decision, reason, criterionEvaluations)
        : pulseReviewService.decide(submissionId, decision, reason)
      ).then((r) => r.data.data!),
    onSuccess: () => qc.invalidateQueries({ queryKey: PULSE_KEYS.all }),
  });
}

export function useDecidePulsePreAssessment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      preAssessmentId,
      decision,
      reason,
      criterionEvaluations,
    }: {
      preAssessmentId: string;
      decision: PulseDecision;
      reason: string;
      criterionEvaluations?: PulseCriterionEvaluationInput[];
    }) =>
      (criterionEvaluations && criterionEvaluations.length > 0
        ? pulseReviewService.decidePreAssessment(preAssessmentId, decision, reason, criterionEvaluations)
        : pulseReviewService.decidePreAssessment(preAssessmentId, decision, reason)
      ).then((r) => r.data.data!),
    onSuccess: () => qc.invalidateQueries({ queryKey: PULSE_KEYS.all }),
  });
}

export function useRecordPulseSupport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ submissionId, action, note }: { submissionId: string; action: PulseSupportAction; note?: string }) =>
      pulseReviewService.recordSupport(submissionId, action, note).then((r) => r.data.data!),
    onSuccess: () => qc.invalidateQueries({ queryKey: PULSE_KEYS.all }),
  });
}
