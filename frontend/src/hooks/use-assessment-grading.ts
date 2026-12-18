import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  gradingService,
  platformSupportService,
  reportService,
  supportService,
  type EvaluationInput,
  type GradingAiReview,
  type GradingBucket,
  type GradingSheet,
  type NewSupportRequest,
  type ReportFilter,
  type SupportStatus,
} from '@/services/assessment-grading.service';
import { saveBlob } from '@/lib/download';
import { PAPER_KEYS } from './use-assessment-paper';
import { POST_ASSESSMENT_KEYS } from './use-post-assessments';

export const GRADING_KEYS = {
  all: ['post-assessment-grading'] as const,
  queue: (bucket?: GradingBucket, taskId?: string) => ['post-assessment-grading', 'queue', bucket ?? 'ALL', taskId ?? ''] as const,
  sheet: (assignmentId: string) => ['post-assessment-grading', 'sheet', assignmentId] as const,
  support: (taskId?: string) => ['post-assessment-grading', 'support', taskId ?? 'ALL'] as const,
  platform: (status?: SupportStatus) => ['post-assessment-grading', 'platform-support', status ?? 'ALL'] as const,
  report: (campaignId: string, filter: ReportFilter) => ['post-assessment-grading', 'report', campaignId, filter] as const,
};

/** Everything a grade, a publication or a support request may change: the task, its people and the queues. */
function useRefreshAll() {
  const queryClient = useQueryClient();
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: GRADING_KEYS.all }),
    queryClient.invalidateQueries({ queryKey: POST_ASSESSMENT_KEYS.all }),
  ]);
}

// ----- Grading ------------------------------------------------------------------

export function useGradingQueue(bucket?: GradingBucket, taskId?: string, enabled = true) {
  return useQuery({
    queryKey: GRADING_KEYS.queue(bucket, taskId),
    queryFn: () => gradingService.queue(bucket, taskId),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useGradingSheet(assignmentId: string | undefined) {
  return useQuery({
    queryKey: GRADING_KEYS.sheet(assignmentId ?? ''),
    queryFn: () => gradingService.sheet(assignmentId!),
    enabled: Boolean(assignmentId),
    // The grader edits what was loaded: a reload while typing would throw their points away.
    refetchOnWindowFocus: false,
  });
}

function useSheetMutation<TVars>(assignmentId: string, run: (vars: TVars) => Promise<GradingSheet>) {
  const queryClient = useQueryClient();
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: run,
    onSuccess: (sheet) => {
      queryClient.setQueryData(GRADING_KEYS.sheet(assignmentId), sheet);
      void queryClient.invalidateQueries({ queryKey: PAPER_KEYS.submission(sheet.taskId, assignmentId) });
      return refresh();
    },
  });
}

export const useSaveEvaluation = (assignmentId: string) =>
  useSheetMutation<EvaluationInput>(assignmentId, (input) => gradingService.save(assignmentId, input));
export const useCompleteEvaluation = (assignmentId: string) =>
  useSheetMutation<EvaluationInput>(assignmentId, (input) => gradingService.complete(assignmentId, input));
export const useApproveEvaluation = (assignmentId: string) =>
  useSheetMutation<{ countsAsEvidence: boolean; revision?: number }>(assignmentId,
    ({ countsAsEvidence, revision }) => gradingService.approve(assignmentId, countsAsEvidence, revision));
export const useReturnEvaluation = (assignmentId: string) =>
  useSheetMutation<{ note: string; revision?: number }>(assignmentId, ({ note, revision }) => gradingService.sendBack(assignmentId, note, revision));

/** One AI suggestion for one block; stored in the sheet so the page shows it beside the score lines. */
export function useAiReview(assignmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sectionId: string) => gradingService.aiReview(assignmentId, sectionId),
    onSuccess: (review: GradingAiReview) => {
      queryClient.setQueryData<GradingSheet>(GRADING_KEYS.sheet(assignmentId), (sheet) => sheet && {
        ...sheet,
        aiReviews: [...sheet.aiReviews.filter((r) => r.sectionId !== review.sectionId), review],
      });
    },
  });
}

// ----- Publishing ---------------------------------------------------------------

export function usePublishTask() {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn: (taskId: string) => gradingService.publish(taskId), onSuccess: () => refresh() });
}

export function useSkipTask() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ taskId, reason }: { taskId: string; reason: string }) => gradingService.skip(taskId, reason),
    onSuccess: () => refresh(),
  });
}

export function useSetReviewer() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ taskId, reviewerUserId, assignmentIds }: { taskId: string; reviewerUserId: string | null; assignmentIds?: string[] }) =>
      gradingService.setReviewer(taskId, reviewerUserId, assignmentIds),
    onSuccess: () => refresh(),
  });
}

// ----- Support requests -----------------------------------------------------------

export function useSupportRequests(taskId?: string, enabled = true) {
  return useQuery({ queryKey: GRADING_KEYS.support(taskId), queryFn: () => supportService.list(taskId), enabled });
}

export function useCreateSupportRequest() {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn: (input: NewSupportRequest) => supportService.create(input), onSuccess: () => refresh() });
}

export function useSupportAction() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: 'cancel' | 'accept' | 'complete' | 'return' | 'decline'; note?: string }) =>
      supportService.act(id, action, note),
    onSuccess: () => refresh(),
  });
}

export function usePlatformSupport(status?: SupportStatus) {
  return useQuery({
    queryKey: GRADING_KEYS.platform(status),
    queryFn: () => platformSupportService.board(status),
    placeholderData: keepPreviousData,
  });
}

export function useAssignSupportMentor() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, mentorUserId }: { id: string; mentorUserId: string }) => platformSupportService.assignMentor(id, mentorUserId),
    onSuccess: () => refresh(),
  });
}

export function useDeclinePlatformSupport() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => platformSupportService.decline(id, note),
    onSuccess: () => refresh(),
  });
}

// ----- Report ---------------------------------------------------------------------

export function usePostAssessmentReport(campaignId: string | undefined, filter: ReportFilter, enabled = true) {
  return useQuery({
    queryKey: GRADING_KEYS.report(campaignId ?? '', filter),
    queryFn: () => reportService.get(campaignId!, filter),
    enabled: Boolean(campaignId) && enabled,
    placeholderData: keepPreviousData,
  });
}

export function useDownloadReport() {
  return useMutation({
    mutationFn: async ({ campaignId, filter }: { campaignId: string; filter: ReportFilter }) => {
      const { blob, fileName } = await reportService.excel(campaignId, filter);
      saveBlob(blob, fileName);
      return fileName;
    },
  });
}
