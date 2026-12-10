import { describe, expect, it } from 'vitest';
import {
  addDays,
  courseGrid,
  dueLabel,
  emptyForm,
  formatDay,
  formForSave,
  formProblems,
  missingToOpen,
  normalizeRubric,
  todayInVietnam,
  toggleLevel,
} from '../lib/post-assessment';

const course = (code: string, categoryId: string, domainNumber: number, tier: number, owned = true) => ({
  code, title: `Khóa ${code}`, categoryId, domainNumber, domainName: `Lĩnh vực ${domainNumber}`, tier, owned,
});

describe('Vietnam calendar days', () => {
  it('reads the day in Vietnam time whatever the browser zone', () => {
    // 18:00 UTC is already the next day in Vietnam (UTC+7)
    expect(todayInVietnam(new Date('2026-12-08T18:00:00Z'))).toBe('2026-12-09');
    expect(todayInVietnam(new Date('2026-12-08T16:59:00Z'))).toBe('2026-12-08');
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(formatDay('2026-12-09')).toBe('09/12/2026');
    expect(formatDay('2026-12-15T16:59:59Z')).toBe('15/12/2026');
  });

  it('says how long is left before a due date', () => {
    const now = new Date('2026-12-08T03:00:00Z');
    expect(dueLabel('2026-12-15T16:59:59Z', now)).toBe('còn 7 ngày');
    expect(dueLabel('2026-12-08T16:59:59Z', now)).toBe('hạn hôm nay');
    expect(dueLabel('2026-12-06T16:59:59Z', now)).toBe('quá 2 ngày');
  });
});

describe('campaign form rules (same as the server)', () => {
  it('starts today with 7 / 21 / 30 days and a 70 % pass mark', () => {
    const form = emptyForm('2026-12-08');
    expect([form.startDate, form.assignDueDate, form.submitDueDate, form.reviewDueDate])
      .toEqual(['2026-12-08', '2026-12-15', '2026-12-29', '2027-01-07']);
    expect(form.passPercent).toBe(70);
  });

  it('blocks a save without a name, with dates out of order or a criterion twice', () => {
    const form = { ...emptyForm('2026-12-08'), submitDueDate: '2026-12-10' };
    form.criteria = [
      { competencyId: 'c1', targetLevel: 2, rubric: { levels: [] } },
      { competencyId: 'c1', targetLevel: 1, rubric: { levels: [] } },
    ];
    expect(formProblems(form).map((p) => p.field)).toEqual(['name', 'dates', 'criteria.1']);
    expect(formProblems({ ...form, completedFrom: '2026-12-20' }).some((p) => p.field === 'completedFrom')).toBe(true);
  });

  it('lets a draft be saved half-done but says what opening still needs', () => {
    const form = { ...emptyForm('2026-12-08'), name: 'Đợt 1' };
    expect(formProblems(form)).toEqual([]);
    expect(missingToOpen(form, '2026-12-08')).toEqual(['Mục tiêu của đợt', 'Ít nhất một khóa học', 'Ít nhất một bộ phận', 'Ít nhất một tiêu chí']);
    expect(missingToOpen(form, '2026-12-20')).toContain('Hạn giao bài chưa qua');
  });

  it('sends the rubric as the server stores it (trimmed, empty levels dropped, sorted)', () => {
    expect(normalizeRubric({ levels: [{ level: 3, description: ' Tự làm ' }, { level: 1, description: '  ' }, { level: 2, description: 'Có hướng dẫn' }], guidance: ' ' }))
      .toEqual({ levels: [{ level: 2, description: 'Có hướng dẫn' }, { level: 3, description: 'Tự làm' }], guidance: null });
    const saved = formForSave({ ...emptyForm('2026-12-08'), name: '  Đợt 1 ', completedFrom: '' });
    expect(saved.name).toBe('Đợt 1');
    expect(saved.completedFrom).toBeNull();
  });
});

describe('course picker', () => {
  const rows = courseGrid([
    course('M2-I', 'cat-2', 2, 2),
    course('M1-F', 'cat-1', 1, 1),
    course('M1-I', 'cat-1', 1, 2, false),
    course('M2-F', 'cat-2', 2, 1),
  ]);

  it('puts each course in its domain row and level column', () => {
    expect(rows.map((r) => r.categoryId)).toEqual(['cat-1', 'cat-2']);
    expect(rows[0]!.cells.map((c) => c?.code ?? null)).toEqual(['M1-F', 'M1-I', null]);
  });

  it('"Cả mức X" adds the owned courses of the level, then removes them', () => {
    const basic = toggleLevel([], rows, 1);
    expect(basic.sort()).toEqual(['M1-F', 'M2-F']);
    expect(toggleLevel(basic, rows, 1)).toEqual([]);
    // a course not bought is never added
    expect(toggleLevel([], rows, 2)).toEqual(['M2-I']);
  });
});
