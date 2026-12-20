import { useEffect, useRef, useState } from 'react';
import { AxiosError } from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { catalogKeys } from '@/hooks/use-platform-catalog';
import { platformCatalogService, type CatalogCourseDetail } from '@/services/platform-catalog.service';
import { errorMessage } from '../components/pulse-format';
import type { CourseEdit } from './builder-types';
import { EMPTY_STACKS, describeChange, historyId, toSnapshot, useCourseHistoryStore, type HistoryEntry } from './course-history';

/** 409 of the restore when the course is no longer in the state the step left it (changed in another tab or by another admin). */
export const COURSE_CHANGED = 'COURSE_CHANGED';

const codeOf = (error: unknown) =>
  error instanceof AxiosError ? (error.response?.data as { errors?: { message?: string }[] } | undefined)?.errors?.[0]?.message : undefined;

/** The course as the editors show it: its stamp, else (an older server) its whole content. */
const shownState = (course: CatalogCourseDetail) => course.contentStamp ?? JSON.stringify(toSnapshot(course));

/** Focus in a text field: Ctrl+Z belongs to the field (it undoes the typing), not to the course history. */
function typingIn(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest('[contenteditable="true"]')) return true;
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

/**
 * Undo / redo of one draft course. Wraps the builder's edit so each edit is recorded (one at a time: an edit waits for
 * the previous one, so "before" is always the course the server had), and gives undo / redo, which send a kept state
 * back with the stamp of the state they expect. `revision` changes after each undo / redo: editors keyed on it start
 * again from the restored course instead of keeping what they had typed.
 */
export function useCourseHistory(course: CatalogCourseDetail, run: CourseEdit, enabled: boolean) {
  const queryClient = useQueryClient();
  const id = historyId(course.versionNo, course.courseId);
  const stacks = useCourseHistoryStore((s) => s.byCourse[id] ?? EMPTY_STACKS);
  // Undo / redo asked so far, and what the course looked like before the last one. Editors start again (revision) only
  // once the course on screen is no longer that state: the restored course may reach this component after the restore
  // promise settles, and editors remounted before it would keep the old text.
  const [restores, setRestores] = useState({ count: 0, from: '' });
  const [revision, setRevision] = useState(0);
  if (restores.count > revision && shownState(course) !== restores.from) setRevision(restores.count);
  const [moving, setMoving] = useState<'undo' | 'redo' | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const fallback = useRef(course);
  fallback.current = course;

  const latest = () =>
    queryClient.getQueryData<CatalogCourseDetail>(catalogKeys.course(course.versionNo, course.courseId)) ?? fallback.current;

  const queue = <T,>(task: () => Promise<T>): Promise<T> => {
    const next = chain.current.then(task, task);
    chain.current = next.catch(() => undefined);
    return next;
  };

  const edit: CourseEdit = (fn) =>
    queue(async () => {
      // Copied before the edit runs: the mock server changes the cached course in place.
      const before = enabled ? toSnapshot(latest()) : null;
      const detail = await run(fn);
      if (before) {
        const after = toSnapshot(detail);
        const change = describeChange(before, after);
        if (change) {
          const entry: HistoryEntry = { ...change, before, after, afterStamp: detail.contentStamp, at: Date.now() };
          useCourseHistoryStore.getState().record(id, entry);
        }
      }
      return detail;
    });

  const travel = (direction: 'undo' | 'redo') =>
    queue(async () => {
      const store = useCourseHistoryStore.getState();
      const current = store.byCourse[id] ?? EMPTY_STACKS;
      const list = direction === 'undo' ? current.undo : current.redo;
      const entry = list[list.length - 1];
      if (!entry) return;
      setMoving(direction);
      const from = shownState(latest());
      try {
        const expectedStamp = (direction === 'undo' ? entry.afterStamp : entry.beforeStamp) ?? latest().contentStamp ?? '';
        const detail = await run((v, c) =>
          platformCatalogService.restoreCourse(v, c, { expectedStamp, course: direction === 'undo' ? entry.before : entry.after }),
        );
        if (direction === 'undo') store.undone(id, detail.contentStamp);
        else store.redone(id, detail.contentStamp);
        setRestores((r) => ({ count: r.count + 1, from }));
        toast.success(direction === 'undo' ? `Đã hoàn tác: ${entry.label}` : `Đã làm lại: ${entry.label}`, {
          id: 'course-history',
          action:
            direction === 'undo'
              ? { label: 'Làm lại', onClick: () => void travelRef.current('redo') }
              : { label: 'Hoàn tác', onClick: () => void travelRef.current('undo') },
        });
      } catch (error) {
        if (codeOf(error) === COURSE_CHANGED) {
          store.clear(id);
          await queryClient.invalidateQueries({ queryKey: catalogKeys.course(course.versionNo, course.courseId) });
          setRestores((r) => ({ count: r.count + 1, from }));
          toast.error('Khóa học vừa được sửa ở nơi khác nên không hoàn tác được.', {
            id: 'course-history',
            description: 'Đã tải lại nội dung mới nhất; các bước cũ không còn dùng được.',
          });
        } else {
          toast.error(errorMessage(error), { id: 'course-history' });
        }
      } finally {
        setMoving(null);
      }
    });

  const travelRef = useRef(travel);
  travelRef.current = travel;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const undo = key === 'z' && !e.shiftKey;
      const redo = key === 'y' || (key === 'z' && e.shiftKey);
      if ((!undo && !redo) || typingIn(e.target)) return;
      // An open dialog (preview, confirmation) keeps its own keys.
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      void travelRef.current(undo ? 'undo' : 'redo');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);

  const lastUndo = stacks.undo[stacks.undo.length - 1];
  const lastRedo = stacks.redo[stacks.redo.length - 1];
  return {
    edit,
    revision,
    moving,
    undoLabel: enabled ? lastUndo?.label ?? null : null,
    redoLabel: enabled ? lastRedo?.label ?? null : null,
    undoCount: enabled ? stacks.undo.length : 0,
    undo: () => void travel('undo'),
    redo: () => void travel('redo'),
  };
}
