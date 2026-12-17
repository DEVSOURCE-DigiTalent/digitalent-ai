import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { assessmentPaperService, type Paper, type PaperPage, type SectionContent } from '@/services/assessment-paper.service';
import { POST_ASSESSMENT_KEYS } from './use-post-assessments';

export const PAPER_KEYS = {
  page: (taskId: string) => ['post-assessments', 'paper', taskId] as const,
  sources: (taskId: string) => ['post-assessments', 'paper-sources', taskId] as const,
  courseQuestions: (taskId: string) => ['post-assessments', 'paper-course-questions', taskId] as const,
  submission: (taskId: string, assignmentId: string) => ['post-assessments', 'submission', taskId, assignmentId] as const,
};

export function usePaperPage(taskId: string | undefined) {
  return useQuery({
    queryKey: PAPER_KEYS.page(taskId ?? ''),
    queryFn: () => assessmentPaperService.page(taskId!),
    enabled: Boolean(taskId),
    // The page edits what it loaded: a reload behind the author's back would fight with the text being typed.
    refetchOnWindowFocus: false,
    staleTime: 0,
  });
}

export function usePaperSources(taskId: string, enabled: boolean) {
  return useQuery({ queryKey: PAPER_KEYS.sources(taskId), queryFn: () => assessmentPaperService.sources(taskId), enabled });
}

export function useCourseQuestions(taskId: string, enabled: boolean) {
  return useQuery({ queryKey: PAPER_KEYS.courseQuestions(taskId), queryFn: () => assessmentPaperService.courseQuestions(taskId), enabled });
}

export function useSubmission(taskId: string | undefined, assignmentId: string | undefined) {
  return useQuery({
    queryKey: PAPER_KEYS.submission(taskId ?? '', assignmentId ?? ''),
    queryFn: () => assessmentPaperService.submission(taskId!, assignmentId!),
    enabled: Boolean(taskId && assignmentId),
  });
}

// ----- Writing the paper ---------------------------------------------------------

export type SaveState = 'saved' | 'waiting' | 'saving' | 'error';
export interface PaperHead {
  title: string;
  instructions: string;
}
type Change = { head: PaperHead } | { sectionId: string; content: SectionContent };

const SAVE_DELAY_MS = 800;
const HEAD = 'head';

/**
 * Saves the paper while it is being written: the last change of each block goes up 0.8 s after the typing stops, one request
 * at a time (two saves of one paper at once would undo each other). `run` waits for what is typed, then changes the blocks.
 */
export function usePaperSaver(taskId: string) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SaveState>('saved');
  const [error, setError] = useState<unknown>(null);
  const pending = useRef(new Map<string, Change>());
  const timer = useRef<number | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const mounted = useRef(true);

  const store = useCallback((paper: Paper) => {
    queryClient.setQueryData<PaperPage>(PAPER_KEYS.page(taskId), (page) => (page ? { ...page, paper } : page));
  }, [queryClient, taskId]);

  const show = (next: SaveState, problem: unknown = null) => {
    if (!mounted.current) return;
    setState(next);
    setError(problem);
  };

  /** One after the other, whatever the result of the one before. */
  const enqueue = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(work, work);
    queue.current = next.catch(() => undefined);
    return next;
  }, []);

  const flush = useCallback((): Promise<boolean> => {
    window.clearTimeout(timer.current);
    return enqueue(async () => {
      while (pending.current.size > 0) {
        const [key, change] = pending.current.entries().next().value!;
        pending.current.delete(key);
        show('saving');
        try {
          store('head' in change
            ? await assessmentPaperService.update(taskId, change.head)
            : await assessmentPaperService.saveSection(taskId, change.sectionId, change.content));
        } catch (problem) {
          // Typed again since: the newer text is the one to send.
          if (!pending.current.has(key)) pending.current.set(key, change);
          show('error', problem);
          return false;
        }
      }
      show('saved');
      return true;
    });
  }, [enqueue, store, taskId]);

  const schedule = useCallback((key: string, change: Change) => {
    pending.current.set(key, change);
    show('waiting');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
  }, [flush]);

  const saveHead = useCallback((head: PaperHead) => schedule(HEAD, { head }), [schedule]);
  const saveSection = useCallback((sectionId: string, content: SectionContent) => schedule(sectionId, { sectionId, content }), [schedule]);

  /** Adds, moves, removes a block or its file, after everything typed is safe. Throws what the server answered. */
  const run = useCallback(async (action: () => Promise<Paper>): Promise<Paper> => {
    if (!(await flush())) throw new Error('unsaved');
    const paper = await enqueue(action);
    store(paper);
    return paper;
  }, [enqueue, flush, store]);

  /** A removed block has nothing left to save. */
  const forget = useCallback((sectionId: string) => {
    pending.current.delete(sectionId);
  }, []);

  useEffect(() => {
    mounted.current = true;
    const waiting = pending.current; // the same Map for the hook's whole life
    return () => {
      mounted.current = false;
      if (waiting.size > 0) void flush();
      // The task page shows what is left in the paper.
      void queue.current.then(() => queryClient.invalidateQueries({ queryKey: POST_ASSESSMENT_KEYS.task(taskId) }));
    };
  }, [flush, queryClient, taskId]);

  const unsaved = state !== 'saved';
  useEffect(() => {
    if (!unsaved) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  return { state, error, saveHead, saveSection, flush, run, forget };
}

export type PaperSaver = ReturnType<typeof usePaperSaver>;

// ----- Handing it out --------------------------------------------------------------

function useTaskMutation<TVars, TResult>(run: (vars: TVars) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    // Also after a refusal: the list on screen is then out of date (assigned elsewhere, deadline passed, …).
    onSettled: () => queryClient.invalidateQueries({ queryKey: POST_ASSESSMENT_KEYS.all }),
  });
}

export function useAssignPaper(taskId: string) {
  return useTaskMutation(({ employeeIds, dueDate }: { employeeIds: string[]; dueDate: string }) =>
    assessmentPaperService.assign(taskId, employeeIds, dueDate));
}

export function useReopenAssignment(taskId: string) {
  return useTaskMutation(({ id, until, reason }: { id: string; until: string; reason: string }) =>
    assessmentPaperService.reopen(taskId, id, until, reason));
}

export function useCancelAssignment(taskId: string) {
  return useTaskMutation(({ id, reason }: { id: string; reason: string }) => assessmentPaperService.cancel(taskId, id, reason));
}
