import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  postAssessmentService,
  type CampaignDetail,
  type CampaignForm,
  type CampaignListQuery,
  type TaskDetail,
} from '@/services/post-assessment.service';

export const POST_ASSESSMENT_KEYS = {
  all: ['post-assessments'] as const,
  list: (query: CampaignListQuery) => ['post-assessments', 'campaigns', query] as const,
  detail: (id: string) => ['post-assessments', 'campaign', id] as const,
  formOptions: ['post-assessments', 'form-options'] as const,
  preview: (body: unknown) => ['post-assessments', 'preview', body] as const,
  myTasks: ['post-assessments', 'tasks', 'mine'] as const,
  task: (taskId: string) => ['post-assessments', 'task', taskId] as const,
};

/** OW-48: campaigns + the owner's "Cần xử lý". */
export function usePostAssessmentCampaigns(query: CampaignListQuery) {
  return useQuery({
    queryKey: POST_ASSESSMENT_KEYS.list(query),
    queryFn: () => postAssessmentService.list(query),
    placeholderData: keepPreviousData,
  });
}

export function usePostAssessmentCampaign(id: string | undefined) {
  return useQuery({
    queryKey: POST_ASSESSMENT_KEYS.detail(id ?? ''),
    queryFn: () => postAssessmentService.get(id!),
    enabled: Boolean(id),
  });
}

export function usePostAssessmentFormOptions() {
  return useQuery({
    queryKey: POST_ASSESSMENT_KEYS.formOptions,
    queryFn: postAssessmentService.formOptions,
    staleTime: 5 * 60_000,
  });
}

/** Who each department's task would cover with these courses (counted on the server). */
export function useEligibilityPreview(body: { departmentIds: string[] }) {
  return useQuery({
    queryKey: POST_ASSESSMENT_KEYS.preview(body),
    queryFn: () => postAssessmentService.previewEligibility(body),
    enabled: body.departmentIds.length > 0,
    placeholderData: keepPreviousData,
  });
}

export function useMyPostAssessmentTasks() {
  return useQuery({ queryKey: POST_ASSESSMENT_KEYS.myTasks, queryFn: postAssessmentService.myTasks });
}

export function usePostAssessmentTask(taskId: string | undefined) {
  return useQuery({
    queryKey: POST_ASSESSMENT_KEYS.task(taskId ?? ''),
    queryFn: () => postAssessmentService.task(taskId!),
    enabled: Boolean(taskId),
  });
}

/** MG-15: the detail of several tasks at once (same cache as MG-17), keyed by task id; a task still loading is missing. */
export function usePostAssessmentTaskDetails(taskIds: string[]) {
  return useQueries({
    queries: taskIds.map((taskId) => ({
      queryKey: POST_ASSESSMENT_KEYS.task(taskId),
      queryFn: () => postAssessmentService.task(taskId),
    })),
    combine: (results) => {
      const byId: Record<string, TaskDetail> = {};
      results.forEach((r, i) => { if (r.data) byId[taskIds[i]!] = r.data; });
      return byId;
    },
  });
}

function useCampaignMutation<TVars>(run: (vars: TVars) => Promise<CampaignDetail>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (campaign) => {
      queryClient.setQueryData(POST_ASSESSMENT_KEYS.detail(campaign.id), campaign);
      return queryClient.invalidateQueries({ queryKey: POST_ASSESSMENT_KEYS.all });
    },
  });
}

export function useSaveCampaign() {
  return useCampaignMutation(({ id, form, expectedUpdatedAt }: { id?: string; form: CampaignForm; expectedUpdatedAt?: string }) =>
    id ? postAssessmentService.update(id, form, expectedUpdatedAt) : postAssessmentService.create(form));
}

export function useOpenCampaign() {
  return useCampaignMutation((id: string) => postAssessmentService.open(id));
}

export function useCancelCampaign() {
  return useCampaignMutation(({ id, reason }: { id: string; reason: string }) => postAssessmentService.cancel(id, reason));
}

export function useSetTaskHandler() {
  return useCampaignMutation(({ id, taskId, byOwner }: { id: string; taskId: string; byOwner: boolean }) =>
    postAssessmentService.setHandler(id, taskId, byOwner));
}

export function useArchiveCampaign() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => postAssessmentService.archive(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: POST_ASSESSMENT_KEYS.all }),
  });
}
