import { create } from 'zustand';
import type { BlockType, CatalogCourseDetail, CourseSnapshot } from '@/services/platform-catalog.service';

/**
 * Undo / redo of the course builder (PA-04). Every edit of a draft course is kept as the course before and after it;
 * undo sends the "before" back to the server (`PUT …/courses/{id}/content`), redo the "after". Ids of modules, blocks
 * and questions are part of the state, so open editors stay attached to what they edit.
 */

/** Steps kept per course. */
export const HISTORY_LIMIT = 50;
/** Saves of the same text within this time are one step (a text block saves itself a second after typing stops). */
export const MERGE_WINDOW_MS = 4000;

export interface HistoryEntry {
  /** What the step did, in Vietnamese ("Sửa khối chữ ở mô đun 02"). */
  label: string;
  /** What it touched: two saves of the same key in a row may be merged. */
  key: string;
  before: CourseSnapshot;
  after: CourseSnapshot;
  /** contentStamp of the course in the "before" state, once known (set by an undo). */
  beforeStamp?: string;
  /** contentStamp of the course in the "after" state: an undo is refused when the course is no longer there. */
  afterStamp?: string;
  at: number;
}

export interface HistoryStacks {
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}

export const EMPTY_STACKS: HistoryStacks = { undo: [], redo: [] };

/** The state of a course as undo / redo sends it back: content only, no counts, names or signed links. */
export function toSnapshot(course: CatalogCourseDetail): CourseSnapshot {
  return {
    code: course.code,
    title: course.title,
    outcome: course.outcome ?? null,
    domainId: course.domainId,
    level: course.level,
    price: course.price,
    salesStatus: course.salesStatus,
    final: {
      title: course.final.title,
      promptHtml: course.final.promptHtml ?? null,
      criteria: [...course.final.criteria],
    },
    modules: course.modules.map((m) => ({
      moduleId: m.moduleId,
      title: m.title,
      quizTitle: m.quizTitle ?? null,
      blocks: m.blocks.map((b) => ({
        blockId: b.blockId,
        type: b.type,
        bodyHtml: b.bodyHtml ?? null,
        assetId: b.asset?.assetId ?? null,
        caption: b.caption ?? null,
        altText: b.altText ?? null,
        items: b.items.map((item) => ({ assetId: item.asset.assetId, caption: item.caption ?? null })),
      })),
      questions: m.questions.map((q) => ({
        questionId: q.questionId,
        text: q.text,
        explanation: q.explanation ?? null,
        blockId: q.blockId ?? null,
        isFinalQuiz: q.isFinalQuiz ?? false,
        options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
      })),
    })),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const BLOCK_NAMES: Record<BlockType, string> = { TEXT: 'chữ', SLIDE: 'slide', IMAGE: 'ảnh', VIDEO: 'video', PDF: 'PDF' };
const moduleNo = (index: number) => `mô đun ${String(index + 1).padStart(2, '0')}`;
const quoted = (text: string) => {
  const t = text.trim();
  return t ? `“${t.length > 40 ? `${t.slice(0, 39)}…` : t}”` : '';
};

/** Ids added and removed between two lists, and whether the ids kept changed order. */
function diffIds(before: string[], after: string[]) {
  const was = new Set(before);
  const now = new Set(after);
  const added = after.filter((id) => !was.has(id));
  const removed = before.filter((id) => !now.has(id));
  const kept = before.filter((id) => now.has(id));
  const keptAfter = after.filter((id) => was.has(id));
  return { added, removed, moved: !same(kept, keptAfter) };
}

/** What changed between two states of a course, or null when nothing did. */
export function describeChange(before: CourseSnapshot, after: CourseSnapshot): { label: string; key: string } | null {
  if (same(before, after)) return null;

  const modules = diffIds(before.modules.map((m) => m.moduleId), after.modules.map((m) => m.moduleId));
  if (modules.added.length > 0) {
    const added = after.modules.filter((m) => modules.added.includes(m.moduleId));
    return {
      label: added.length === 1 ? `Thêm mô đun ${quoted(added[0]!.title)}`.trim() : `Thêm ${added.length} mô đun`,
      key: 'modules',
    };
  }
  if (modules.removed.length > 0) {
    const removed = before.modules.filter((m) => modules.removed.includes(m.moduleId));
    return {
      label: removed.length === 1 ? `Xóa mô đun ${quoted(removed[0]!.title)}`.trim() : `Xóa ${removed.length} mô đun`,
      key: 'modules',
    };
  }
  if (modules.moved) return { label: 'Đổi thứ tự mô đun', key: 'modules' };

  const info = (s: CourseSnapshot) => [s.code, s.title, s.outcome, s.domainId, s.level, s.price, s.salesStatus];
  if (!same(info(before), info(after))) return { label: 'Sửa thông tin khóa học', key: 'info' };
  if (!same(before.final, after.final)) return { label: 'Sửa bài cuối khóa', key: 'final' };

  for (const [index, now] of after.modules.entries()) {
    const was = before.modules.find((m) => m.moduleId === now.moduleId);
    if (!was || same(was, now)) continue;
    const where = moduleNo(index);

    if (was.title !== now.title || was.quizTitle !== now.quizTitle) {
      return { label: `Đổi tên ${where}`, key: `module:${now.moduleId}` };
    }

    const blocks = diffIds(was.blocks.map((b) => b.blockId), now.blocks.map((b) => b.blockId));
    if (blocks.added.length > 0) {
      const added = now.blocks.filter((b) => blocks.added.includes(b.blockId));
      return {
        label: added.length === 1 ? `Thêm khối ${BLOCK_NAMES[added[0]!.type]} vào ${where}` : `Thêm ${added.length} khối vào ${where}`,
        key: `blocks:${now.moduleId}`,
      };
    }
    if (blocks.removed.length > 0) {
      const removed = was.blocks.filter((b) => blocks.removed.includes(b.blockId));
      return {
        label: removed.length === 1 ? `Xóa khối ${BLOCK_NAMES[removed[0]!.type]} ở ${where}` : `Xóa ${removed.length} khối ở ${where}`,
        key: `blocks:${now.moduleId}`,
      };
    }
    if (blocks.moved) return { label: `Di chuyển khối trong ${where}`, key: `blocks:${now.moduleId}` };
    const block = now.blocks.find((b) => !same(b, was.blocks.find((w) => w.blockId === b.blockId)));
    if (block) return { label: `Sửa khối ${BLOCK_NAMES[block.type]} ở ${where}`, key: `block:${block.blockId}` };

    const questions = diffIds(was.questions.map((q) => q.questionId), now.questions.map((q) => q.questionId));
    if (questions.added.length > 0) {
      return {
        label: questions.added.length === 1 ? `Thêm câu hỏi vào ${where}` : `Thêm ${questions.added.length} câu hỏi vào ${where}`,
        key: `questions:${now.moduleId}`,
      };
    }
    if (questions.removed.length > 0) {
      return {
        label: questions.removed.length === 1 ? `Xóa câu hỏi ở ${where}` : `Xóa ${questions.removed.length} câu hỏi ở ${where}`,
        key: `questions:${now.moduleId}`,
      };
    }
    if (questions.moved) return { label: `Đổi thứ tự câu hỏi ở ${where}`, key: `questions:${now.moduleId}` };
    const qIndex = now.questions.findIndex((q) => !same(q, was.questions.find((w) => w.questionId === q.questionId)));
    if (qIndex >= 0) return { label: `Sửa câu hỏi ${qIndex + 1} ở ${where}`, key: `question:${now.questions[qIndex]!.questionId}` };
  }

  return { label: 'Sửa khóa học', key: 'course' };
}

/** Keys of edits saved as the admin types: consecutive saves of one of them become one step. */
const mergeable = (key: string) => key === 'info' || key === 'final' || /^(block|module|question):/.test(key);

/** The step added the block / question this key edits (adding a page then writing it is one step). */
function addedBy(step: HistoryEntry, key: string) {
  const match = /^(block|question):(.+)$/.exec(key);
  if (!match) return false;
  const [, kind, id] = match;
  const has = (s: CourseSnapshot) =>
    s.modules.some((m) => (kind === 'block' ? m.blocks.some((b) => b.blockId === id) : m.questions.some((q) => q.questionId === id)));
  return has(step.after) && !has(step.before);
}

/**
 * Adds a step; redo is cleared. Merged into the last step when it is the same text saved again shortly after, or the
 * first edit of a block / question the last step just added.
 */
export function pushEntry(stacks: HistoryStacks, entry: HistoryEntry): HistoryStacks {
  const last = stacks.undo[stacks.undo.length - 1];
  const recent = last != null && entry.at - last.at <= MERGE_WINDOW_MS;
  const sameText = recent && last.key === entry.key && mergeable(entry.key);
  if (last && recent && (sameText || addedBy(last, entry.key))) {
    const label = sameText ? entry.label : last.label;
    const merged = { ...last, label, after: entry.after, afterStamp: entry.afterStamp, at: entry.at };
    // Typed back to where the step started: the step is gone.
    const undo = same(merged.before, merged.after) ? stacks.undo.slice(0, -1) : [...stacks.undo.slice(0, -1), merged];
    return { undo, redo: [] };
  }
  return { undo: [...stacks.undo, entry].slice(-HISTORY_LIMIT), redo: [] };
}

/** After a successful undo: the last step moves to the redo stack (stamp = the course as the undo left it). */
export function afterUndo(stacks: HistoryStacks, beforeStamp?: string): HistoryStacks {
  const entry = stacks.undo[stacks.undo.length - 1];
  if (!entry) return stacks;
  return { undo: stacks.undo.slice(0, -1), redo: [...stacks.redo, { ...entry, beforeStamp }] };
}

/** After a successful redo: the step goes back on the undo stack (stamp = the course as the redo left it). */
export function afterRedo(stacks: HistoryStacks, afterStamp?: string): HistoryStacks {
  const entry = stacks.redo[stacks.redo.length - 1];
  if (!entry) return stacks;
  return { undo: [...stacks.undo, { ...entry, afterStamp }], redo: stacks.redo.slice(0, -1) };
}

interface CourseHistoryState {
  /** Per `${versionNo}:${courseId}`, kept while the tab is open (leaving the course and coming back keeps it). */
  byCourse: Record<string, HistoryStacks>;
  record: (id: string, entry: HistoryEntry) => void;
  undone: (id: string, stamp?: string) => void;
  redone: (id: string, stamp?: string) => void;
  clear: (id: string) => void;
  /** Forgets every course of a version (a deleted draft: its number may be given to a new draft). */
  clearVersion: (versionNo: number) => void;
  /** Takes the steps of a version's courses to its new number (a draft moved when another one was published). */
  moveVersion: (from: number, to: number) => void;
}

export const useCourseHistoryStore = create<CourseHistoryState>((set) => ({
  byCourse: {},
  record: (id, entry) => set((s) => ({ byCourse: { ...s.byCourse, [id]: pushEntry(s.byCourse[id] ?? EMPTY_STACKS, entry) } })),
  undone: (id, stamp) => set((s) => ({ byCourse: { ...s.byCourse, [id]: afterUndo(s.byCourse[id] ?? EMPTY_STACKS, stamp) } })),
  redone: (id, stamp) => set((s) => ({ byCourse: { ...s.byCourse, [id]: afterRedo(s.byCourse[id] ?? EMPTY_STACKS, stamp) } })),
  clear: (id) =>
    set((s) => {
      const byCourse = { ...s.byCourse };
      delete byCourse[id];
      return { byCourse };
    }),
  clearVersion: (versionNo) =>
    set((s) => ({
      byCourse: Object.fromEntries(Object.entries(s.byCourse).filter(([id]) => !id.startsWith(`${versionNo}:`))),
    })),
  moveVersion: (from, to) =>
    set((s) => ({
      byCourse: Object.fromEntries(
        Object.entries(s.byCourse)
          .filter(([id]) => !id.startsWith(`${to}:`))
          .map(([id, stacks]) => [id.startsWith(`${from}:`) ? `${to}:${id.slice(`${from}:`.length)}` : id, stacks]),
      ),
    })),
}));

interface NumberedVersion {
  versionId?: string;
  versionNo: number;
  status: string;
}

/**
 * After a publish renumbered versions: a draft that got another number (it held the number the published draft took)
 * takes its undo steps along, a version that is no longer a draft drops them. Versions are matched by id.
 */
export function followRenumberedVersions(before: readonly NumberedVersion[] | undefined, after: readonly NumberedVersion[] | undefined) {
  if (!before || !after) return;
  const store = useCourseHistoryStore.getState();
  const now = new Map(after.filter((v) => v.versionId).map((v) => [v.versionId!, v]));
  const moves: [number, number][] = [];
  for (const version of before) {
    if (version.status !== 'DRAFT' || !version.versionId) continue;
    const current = now.get(version.versionId);
    if (!current || current.status !== 'DRAFT') store.clearVersion(version.versionNo);
    else if (current.versionNo !== version.versionNo) moves.push([version.versionNo, current.versionNo]);
  }
  moves.forEach(([from, to]) => useCourseHistoryStore.getState().moveVersion(from, to));
}

export const historyId = (versionNo: number, courseId: string) => `${versionNo}:${courseId}`;
