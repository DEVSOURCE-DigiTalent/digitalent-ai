import { describe, expect, it } from 'vitest';
import type { CatalogCourseDetail } from '@/services/platform-catalog.service';
import {
  EMPTY_STACKS,
  HISTORY_LIMIT,
  MERGE_WINDOW_MS,
  afterRedo,
  afterUndo,
  followRenumberedVersions,
  useCourseHistoryStore,
  describeChange,
  pushEntry,
  toSnapshot,
  type HistoryEntry,
} from '../builder/course-history';

const course = (overrides: Partial<CatalogCourseDetail> = {}): CatalogCourseDetail => ({
  versionNo: 7,
  versionStatus: 'DRAFT',
  editable: true,
  courseId: 'c-1',
  code: 'M1-F',
  codeEditable: false,
  changeKind: 'UNCHANGED',
  frameworkId: 'fw',
  frameworkName: 'TT02',
  domainId: 'd-1',
  domainName: 'Dữ liệu',
  level: 1,
  levelName: 'Cơ bản',
  title: 'Dữ liệu · Cơ bản',
  outcome: 'Tìm dữ liệu',
  price: 0,
  salesStatus: 'OPEN',
  final: { title: 'Bài cuối khóa', promptHtml: '<p>Đề</p>', criteria: ['Đúng'] },
  modules: [
    {
      moduleId: 'm-1',
      index: 0,
      title: 'Tìm kiếm',
      quizTitle: 'Ôn tập',
      blocks: [{ blockId: 'b-1', index: 0, type: 'TEXT', bodyHtml: '<p>A</p>', asset: null, caption: null, altText: null, items: [] }],
      questions: [
        {
          questionId: 'q-1',
          index: 0,
          text: 'Câu 1',
          explanation: null,
          blockId: 'b-1',
          options: [
            { optionId: 'o-1', text: 'Đúng', isCorrect: true },
            { optionId: 'o-2', text: 'Sai', isCorrect: false },
          ],
        },
      ],
    },
  ],
  contentStamp: 'stamp-0',
  ...overrides,
});

const withModule = (detail: CatalogCourseDetail, change: (m: CatalogCourseDetail['modules'][number]) => Partial<CatalogCourseDetail['modules'][number]>) => ({
  ...detail,
  modules: detail.modules.map((m, i) => (i === 0 ? { ...m, ...change(m) } : m)),
});

const entry = (key: string, at: number, label = key): HistoryEntry => {
  const s = toSnapshot(course());
  return { label, key, before: s, after: { ...s, title: `${s.title} ${at}` }, at, afterStamp: `after-${at}` };
};

describe('course history (undo / redo of the course builder)', () => {
  it('keeps ids and content but not counts, names or signed links', () => {
    const snapshot = toSnapshot(course());
    expect(snapshot.modules[0]!.moduleId).toBe('m-1');
    expect(snapshot.modules[0]!.blocks[0]).toEqual({
      blockId: 'b-1', type: 'TEXT', bodyHtml: '<p>A</p>', assetId: null, caption: null, altText: null, items: [],
    });
    expect(snapshot.modules[0]!.questions[0]!.options).toEqual([{ text: 'Đúng', isCorrect: true }, { text: 'Sai', isCorrect: false }]);
    expect(snapshot).not.toHaveProperty('domainName');
    expect(snapshot).not.toHaveProperty('contentStamp');
  });

  it('names what an edit changed', () => {
    const before = course();
    const label = (after: CatalogCourseDetail) => describeChange(toSnapshot(before), toSnapshot(after))?.label;

    expect(describeChange(toSnapshot(before), toSnapshot(course()))).toBeNull();
    expect(label({ ...before, title: 'Tên mới' })).toBe('Sửa thông tin khóa học');
    expect(label({ ...before, final: { ...before.final, criteria: ['Đúng', 'Đủ'] } })).toBe('Sửa bài cuối khóa');
    expect(label(withModule(before, () => ({ title: 'Tìm kiếm nâng cao' })))).toBe('Đổi tên mô đun 01');
    expect(label(withModule(before, (m) => ({ blocks: [{ ...m.blocks[0]!, bodyHtml: '<p>B</p>' }] })))).toBe('Sửa khối chữ ở mô đun 01');
    expect(label(withModule(before, () => ({ blocks: [] })))).toBe('Xóa khối chữ ở mô đun 01');
    expect(label(withModule(before, (m) => ({ questions: [{ ...m.questions[0]!, text: 'Câu 1 sửa' }] })))).toBe('Sửa câu hỏi 1 ở mô đun 01');
    expect(
      label({ ...before, modules: [...before.modules, { moduleId: 'm-2', index: 1, title: 'Mô đun 02', quizTitle: '', blocks: [], questions: [] }] }),
    ).toBe('Thêm mô đun “Mô đun 02”');
    expect(label({ ...before, modules: [] })).toBe('Xóa mô đun “Tìm kiếm”');
  });

  it('merges saves of the same text made shortly after each other, and clears redo on a new edit', () => {
    let stacks = pushEntry(EMPTY_STACKS, entry('block:b-1', 1000));
    stacks = pushEntry(stacks, entry('block:b-1', 1000 + MERGE_WINDOW_MS - 1));
    expect(stacks.undo).toHaveLength(1);
    expect(stacks.undo[0]!.afterStamp).toBe(`after-${1000 + MERGE_WINDOW_MS - 1}`);

    stacks = pushEntry(stacks, entry('block:b-1', 1000 + 3 * MERGE_WINDOW_MS));
    expect(stacks.undo).toHaveLength(2);
    // Adding blocks is never merged: each one is its own step.
    stacks = pushEntry(stacks, entry('blocks:m-1', 1000 + 3 * MERGE_WINDOW_MS + 1));
    stacks = pushEntry(stacks, entry('blocks:m-1', 1000 + 3 * MERGE_WINDOW_MS + 2));
    expect(stacks.undo).toHaveLength(4);

    stacks = afterUndo(stacks, 'before-stamp');
    expect(stacks.redo).toHaveLength(1);
    expect(stacks.redo[0]!.beforeStamp).toBe('before-stamp');
    stacks = pushEntry(stacks, entry('info', 99_999));
    expect(stacks.redo).toHaveLength(0);
  });

  it('makes adding a page and writing it one step', () => {
    const empty = toSnapshot(course());
    const added = toSnapshot(withModule(course(), (m) => ({ blocks: [...m.blocks, { ...m.blocks[0]!, blockId: 'b-2', index: 1, bodyHtml: '' }] })));
    const written = { ...added, modules: added.modules.map((m) => ({ ...m, blocks: m.blocks.map((b) => (b.blockId === 'b-2' ? { ...b, bodyHtml: '<p>AI</p>' } : b)) })) };

    let stacks = pushEntry(EMPTY_STACKS, { ...describeChange(empty, added)!, before: empty, after: added, at: 1000 });
    stacks = pushEntry(stacks, { ...describeChange(added, written)!, before: added, after: written, at: 1500, afterStamp: 's-2' });
    expect(stacks.undo).toHaveLength(1);
    expect(stacks.undo[0]).toMatchObject({ label: 'Thêm khối chữ vào mô đun 01', before: empty, after: written, afterStamp: 's-2' });

    // Writing another block is a step of its own.
    const other = { ...written, modules: written.modules.map((m) => ({ ...m, blocks: m.blocks.map((b) => (b.blockId === 'b-1' ? { ...b, bodyHtml: '<p>Z</p>' } : b)) })) };
    stacks = pushEntry(stacks, { ...describeChange(written, other)!, before: written, after: other, at: 1600 });
    expect(stacks.undo).toHaveLength(2);
  });

  it('moves steps between undo and redo and keeps at most the limit', () => {
    let stacks = EMPTY_STACKS;
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) stacks = pushEntry(stacks, entry(`blocks:${i}`, i * 10_000));
    expect(stacks.undo).toHaveLength(HISTORY_LIMIT);

    const last = stacks.undo[stacks.undo.length - 1]!;
    stacks = afterUndo(stacks, 'b');
    expect(stacks.undo).toHaveLength(HISTORY_LIMIT - 1);
    stacks = afterRedo(stacks, 'a2');
    expect(stacks.undo[stacks.undo.length - 1]).toMatchObject({ key: last.key, afterStamp: 'a2' });
    expect(stacks.redo).toHaveLength(0);
    expect(afterRedo(stacks)).toBe(stacks);
  });
});

describe('Undo steps follow a draft whose number changed', () => {
  it('moves the steps of a moved draft and drops those of the version published', () => {
    const store = useCourseHistoryStore.getState();
    store.clearVersion(2);
    store.clearVersion(3);
    store.clearVersion(4);
    store.record('2:c-1', entry('info', 1)); // draft "1.1", holding number 2
    store.record('3:c-1', entry('info', 2)); // draft "1.2", published as 2

    followRenumberedVersions(
      [{ versionId: 'a', versionNo: 2, status: 'DRAFT' }, { versionId: 'b', versionNo: 3, status: 'DRAFT' }],
      [{ versionId: 'a', versionNo: 4, status: 'DRAFT' }, { versionId: 'b', versionNo: 2, status: 'CURRENT' }],
    );

    const byCourse = useCourseHistoryStore.getState().byCourse;
    expect(byCourse['4:c-1']?.undo).toHaveLength(1);
    expect(byCourse['2:c-1']).toBeUndefined();
    expect(byCourse['3:c-1']).toBeUndefined();
  });
});
