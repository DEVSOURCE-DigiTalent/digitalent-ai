import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { myAssessmentService, type AnswerFile, type AnswerInput, type MyPaperDetail } from '@/services/assessment-paper.service';

export const MY_ASSESSMENT_KEYS = {
  all: ['my-assessments'] as const,
  list: ['my-assessments', 'list'] as const,
  detail: (id: string) => ['my-assessments', 'detail', id] as const,
};

/** The employee's papers of every campaign: the menu badge, the card on "Tổng quan" and EM-17 share it. */
export function useMyAssessments(enabled = true) {
  return useQuery({ queryKey: MY_ASSESSMENT_KEYS.list, queryFn: myAssessmentService.list, enabled, staleTime: 60_000 });
}

export function useMyAssessment(id: string | undefined) {
  return useQuery({
    queryKey: MY_ASSESSMENT_KEYS.detail(id ?? ''),
    queryFn: () => myAssessmentService.get(id!),
    enabled: Boolean(id),
    refetchOnWindowFocus: false,
  });
}

function useDetailMutation<TVars>(id: string, run: (vars: TVars) => Promise<MyPaperDetail>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (detail) => {
      queryClient.setQueryData(MY_ASSESSMENT_KEYS.detail(id), detail);
      return queryClient.invalidateQueries({ queryKey: MY_ASSESSMENT_KEYS.list });
    },
    // Refused: the paper changed meanwhile (taken back, due date passed, sent from another tab).
    onError: () => queryClient.invalidateQueries({ queryKey: MY_ASSESSMENT_KEYS.all }),
  });
}

export const useStartAssessment = (id: string) => useDetailMutation<void>(id, () => myAssessmentService.start(id));
export const useSubmitAssessment = (id: string) => useDetailMutation<AnswerInput[]>(id, (answers) => myAssessmentService.submit(id, answers));

/** Puts the files of a block the server just answered with into the open paper. */
export function useStoreAnswerFiles(id: string) {
  const queryClient = useQueryClient();
  return (sectionId: string, files: AnswerFile[]) => {
    queryClient.setQueryData<MyPaperDetail>(MY_ASSESSMENT_KEYS.detail(id), (detail) => {
      if (!detail) return detail;
      const known = detail.answers.some((a) => a.sectionId === sectionId);
      return {
        ...detail,
        answers: known
          ? detail.answers.map((a) => (a.sectionId === sectionId ? { ...a, files } : a))
          : [...detail.answers, { sectionId, text: null, choices: {}, files }],
      };
    });
  };
}
