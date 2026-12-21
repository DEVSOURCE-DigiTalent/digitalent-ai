import { describe, expect, it } from 'vitest';
import {
  assignProgress,
  addDays,
  applySchedulePreset,
  attentionKindOf,
  attentionKinds,
  balancedColumns,
  blockedStep,
  dueLabel,
  emptyForm,
  errorText,
  formatDay,
  formForSave,
  formProblems,
  headBlocked,
  missingItems,
  missingToOpen,
  moveStart,
  phases,
  SCHEDULE_PRESETS,
  schedulePresetOf,
  nextMilestone,
  noHeadLabel,
  openWarnings,
  pageFromAddress,
  pageWindow,
  reasonReady,
  staleReferences,
  statusFromAddress,
  stepGaps,
  taskLane,
  taskLanes,
  todayInVietnam,
  visibleStatusFilters,
  WIZARD_STEPS,
  wizardStepState,
  type StaleReferences,
  type WizardStep,
} from '../lib/post-assessment';
import type { CampaignStatus, TaskStatus } from '@/services/post-assessment.service';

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

describe('"Cần xử lý" kinds (OW-48)', () => {
  it('tells a locked head from a missing one and counts each kind in a fixed order', () => {
    expect(attentionKindOf({ reason: 'NO_MANAGER' })).toBe('NO_MANAGER');
    expect(attentionKindOf({ reason: 'NO_MANAGER', blockedHeadName: 'An' })).toBe('LOCKED_HEAD');
    expect(attentionKindOf({ reason: 'ASSIGN_OVERDUE', blockedHeadName: null })).toBe('ASSIGN_OVERDUE');
    expect(attentionKinds([
      { reason: 'ASSIGN_OVERDUE' },
      { reason: 'NO_MANAGER', blockedHeadName: 'An' },
      { reason: 'ASSIGN_OVERDUE' },
      { reason: 'NO_MANAGER' },
    ])).toEqual([
      { kind: 'NO_MANAGER', count: 1 },
      { kind: 'LOCKED_HEAD', count: 1 },
      { kind: 'ASSIGN_OVERDUE', count: 2 },
    ]);
    expect(attentionKinds([])).toEqual([]);
  });
});

describe('campaign form rules (same as the server)', () => {
  it('starts today with 7 / 21 / 30 days and no criteria nor pass mark (v3.20)', () => {
    const form = emptyForm('2026-12-08');
    expect([form.startDate, form.assignDueDate, form.submitDueDate, form.reviewDueDate])
      .toEqual(['2026-12-08', '2026-12-15', '2026-12-29', '2027-01-07']);
    expect(Object.keys(form)).not.toContain('criteria');
    expect(Object.keys(form)).not.toContain('passPercent');
  });

  it('blocks a save without a name or with dates out of order', () => {
    const form = { ...emptyForm('2026-12-08'), submitDueDate: '2026-12-10' };
    expect(formProblems(form, undefined, '2026-12-08').map((p) => p.field)).toEqual(['name', 'dates']);
  });

  it('starts a campaign today or later; a saved draft keeps a start that went by, and opening asks for a new one', () => {
    const form = { ...emptyForm('2026-12-08'), name: 'Đợt 1', objective: 'Dùng dữ liệu', departmentIds: ['sale'] };
    const startProblems = (today: string, draftStart?: string, change: Partial<typeof form> = {}) =>
      formProblems({ ...form, ...change }, undefined, today, draftStart).filter((p) => p.field === 'startDate');

    expect(startProblems('2026-12-08'), 'today is fine').toEqual([]);
    expect(startProblems('2026-12-09')).toEqual([{ step: 'schedule', field: 'startDate', message: 'Ngày bắt đầu không được trước hôm nay.' }]);
    expect(startProblems('2026-12-09', '2026-12-08'), 'kept as saved').toEqual([]);
    expect(startProblems('2026-12-09', '2026-12-08', { startDate: '2026-12-07' })).toHaveLength(1);
    expect(formProblems(form, form, '2026-12-20'), 'an opened campaign keeps its start').toEqual([]);
    expect(stepGaps('schedule', form, formProblems(form, undefined, '2026-12-09'))).toHaveLength(1);
    expect(missingToOpen(form, '2026-12-09')).toEqual(['Ngày bắt đầu từ hôm nay trở đi']);
  });

  it('keeps an opened campaign complete: objective, department, later deadlines, nobody joining after the assign due date', () => {
    const saved = { ...emptyForm('2026-12-08'), name: 'Đợt 1', objective: 'Dùng dữ liệu trong việc hằng ngày', departmentIds: ['sale'] };
    const problems = (change: Partial<typeof saved>, today = '2026-12-10') =>
      formProblems({ ...saved, ...change }, saved, today).map((p) => [p.step, p.field]);

    expect(problems({})).toEqual([]);
    expect(problems({ objective: ' ', departmentIds: [] })).toEqual([['info', 'objective'], ['scope', 'departmentIds']]);
    expect(problems({ assignDueDate: '2026-12-14' })).toEqual([['schedule', 'dates']]);
    expect(problems({ departmentIds: ['sale', 'hr'] })).toEqual([]);
    // due on 15/12: a department still joins that day, no longer the day after, unless the deadline moves
    expect(problems({ departmentIds: ['sale', 'hr'] }, '2026-12-15')).toEqual([]);
    expect(problems({ departmentIds: ['sale', 'hr'] }, '2026-12-16')).toEqual([['scope', 'departmentIds']]);
    expect(problems({ departmentIds: ['sale', 'hr'], assignDueDate: '2026-12-20' }, '2026-12-16')).toEqual([]);
    // a draft is free to hold less
    expect(formProblems({ ...saved, objective: '', departmentIds: [] }, undefined, '2026-12-16', saved.startDate)).toEqual([]);
  });

  it('lets a draft be saved half-done but says what opening still needs', () => {
    const form = { ...emptyForm('2026-12-08'), name: 'Đợt 1' };
    expect(formProblems(form, undefined, '2026-12-08')).toEqual([]);
    expect(missingToOpen(form, '2026-12-08')).toEqual(['Mục tiêu của đợt', 'Ít nhất một bộ phận']);
    // the start went by too: one item, a new start day moves the deadlines with it
    expect(missingToOpen(form, '2026-12-20')).toContain('Ngày bắt đầu từ hôm nay trở đi');
    expect(missingToOpen(form, '2026-12-20')).not.toContain('Hạn giao bài chưa qua');
  });

  it('trims what it sends and picks no course (v3.21: who finished their position\'s courses is assessed)', () => {
    const saved = formForSave({ ...emptyForm('2026-12-08'), name: '  Đợt 1 ', objective: ' Dùng dữ liệu ' });
    expect(saved).toMatchObject({ name: 'Đợt 1', objective: 'Dùng dữ liệu' });
    expect(Object.keys(saved)).not.toContain('courseCodes');
    expect(Object.keys(saved)).not.toContain('completedFrom');
  });
});

describe('what the pages warn about before the server does', () => {
  it('takes a name, an objective and a reason only when they say something', () => {
    const form = { ...emptyForm('2026-12-08'), name: '...' };
    expect(formProblems(form, undefined, '2026-12-08').map((p) => p.message)).toEqual(['Nhập tên đợt.']);
    expect(missingItems({ ...form, objective: '\u200B — ' }).map((m) => m.short)).toContain('Mục tiêu');
    expect(reasonReady('Đổi kế hoạch')).toBe(true);
    expect(reasonReady('..........')).toBe(false);
    expect(reasonReady('   ngắn    ')).toBe(false);
  });

  it('refuses a day that is not one (a year half typed)', () => {
    const form = { ...emptyForm('2026-12-08'), name: 'Đợt 1', startDate: '0026-12-08' };
    expect(formProblems(form)).toMatchObject([{ field: 'dates', message: 'Có mốc không phải là ngày hợp lệ.' }]);
  });

  it('names what a draft still points at but the company no longer uses', () => {
    const form = { ...emptyForm('2026-12-08'), name: 'Đợt 1', objective: 'Dùng dữ liệu', departmentIds: ['kho', 'sale'] };
    const department = { hasActiveHead: true, eligibleCount: 1, notCompletedCount: 0, headsElsewhereCount: 0 };
    const stale = staleReferences(form, { departments: [
      { departmentId: 'kho', name: 'Kho', archived: true, ...department }, { departmentId: 'sale', name: 'Sale', archived: false, ...department },
    ] } as never);
    expect(stale).toEqual({ departments: ['Kho'] });
    expect(missingItems(form, '2026-12-08', stale).map((m) => m.step)).toEqual(['scope']);
    expect(missingItems(form, '2026-12-08')).toEqual([]);
  });

  it('says before opening who will have nothing or nobody to do it', () => {
    const sale = { name: 'Sale', hasActiveHead: true, headName: 'Minh', eligibleCount: 3 };
    const kho = { name: 'Kho', hasActiveHead: false, headName: null, eligibleCount: 0 };
    const marketing = { name: 'Marketing', hasActiveHead: false, headName: 'Lan', eligibleCount: 2 };
    expect(openWarnings([sale], 1)).toEqual([]);
    expect(openWarnings([sale, kho, marketing], 0)).toEqual([
      'Chưa có người để đánh giá: Kho.',
      'Chưa có trưởng phòng: Kho. Sau khi mở, bạn chọn trưởng phòng hoặc làm thay.',
      'Tài khoản trưởng phòng đang bị khóa: Marketing. Sau khi mở, bạn cần làm thay.',
    ]);
    expect(openWarnings([{ ...sale, eligibleCount: 0 }], 0)[0]).toMatch(/^Chưa ai học xong/);
  });

  it('shows the reasons of a refused form, not the general English message', () => {
    const refused = { response: { data: { message: 'Validation failed.', errors: [{ message: 'Nhập tên đợt.' }, { message: 'Nhập tên đợt.' }, { message: 'Ngày không hợp lệ.' }] } } };
    expect(errorText(refused)).toBe('Nhập tên đợt. Ngày không hợp lệ.');
    expect(errorText({ response: { data: { message: 'Đợt không còn chạy.', errors: [{ message: 'CAMPAIGN_NOT_OPEN' }] } } })).toBe('Đợt không còn chạy.');
    expect(errorText(new Error('Network Error'), 'Không lưu được.')).toBe('Không lưu được.');
  });

  it('reads a status or a page typed wrong in the address as none', () => {
    expect(statusFromAddress('OPEN')).toBe('OPEN');
    expect(statusFromAddress('running')).toBe('');
    expect(statusFromAddress(null)).toBe('');
    expect([null, '0', '-2', '1.5', 'abc', '3', '1e99'].map(pageFromAddress)).toEqual([1, 1, 1, 1, 1, 3, 100_000]);
  });
});

describe('wizard steps', () => {
  it('ticks a step only once it was passed and holds what opening needs; the review is never ticked', () => {
    const empty = emptyForm('2026-12-08');
    const full = { ...empty, name: 'Đợt 1', objective: 'Dùng dữ liệu.', departmentIds: ['d1'] };
    const states = (form: typeof empty, today = '2026-12-08', stale?: StaleReferences, reached: WizardStep = 'review') => WIZARD_STEPS
      .map((s) => wizardStepState(s.id, formProblems(form, undefined, today, '2026-12-08'), missingItems(form, today, stale), false, reached));
    // the default dates are valid, and no criteria live on that step any more (v3.20)
    expect(states(empty)).toEqual(['todo', 'todo', 'done', 'todo']);
    expect(states(full)).toEqual(['done', 'done', 'done', 'todo']);
    // step by step: a step not reached yet, or the one being filled, has no tick even when its fields are fine
    expect(states(full, '2026-12-08', undefined, 'info')).toEqual(['todo', 'todo', 'todo', 'todo']);
    expect(states(full, '2026-12-08', undefined, 'scope')).toEqual(['done', 'todo', 'todo', 'todo']);
    expect(states(full, '2026-12-08', undefined, 'schedule')).toEqual(['done', 'done', 'todo', 'todo']);
    expect(states({ ...full, objective: ' ' })).toEqual(['todo', 'done', 'done', 'todo']);
    // a saved draft found again later: its start and assign due date went by, a department was archived
    expect(states(full, '2026-12-20')).toEqual(['done', 'done', 'todo', 'todo']);
    expect(states(full, '2026-12-08', { departments: ['HR'] })).toEqual(['done', 'todo', 'done', 'todo']);
  });

  it('does not ask an opened campaign for what only opening needs', () => {
    const form = { ...emptyForm('2026-11-01'), name: 'Đợt 1', objective: 'Dùng dữ liệu.', departmentIds: ['d1'] };
    expect(wizardStepState('schedule', formProblems(form, form, '2026-12-20'), [], false)).toBe('done'); // its assign due date is behind
  });

  it('shows a problem only once the owner tried to save, and a step with a problem is never done', () => {
    const form = { ...emptyForm('2026-12-08'), objective: 'Dùng dữ liệu.' }; // no name
    expect(wizardStepState('info', formProblems(form), [], false)).toBe('todo');
    expect(wizardStepState('info', formProblems(form), [], true)).toBe('problem');
  });
});

describe('department tiles (step 2)', () => {
  it('evens out the rows: one column fewer when the last row is fuller', () => {
    const where4 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => balancedColumns(n, 4));
    // 6 → 3 + 3, 5 → 3 + 2, 9 → 3 × 3; 7 → 4 + 3 and 10 → 4 + 4 + 2 keep 4; 1–2 tiles keep their usual width
    expect(where4).toEqual([4, 4, 3, 4, 3, 3, 4, 4, 3, 4]);
    expect([1, 2, 3, 4, 5, 6].map((n) => balancedColumns(n, 3))).toEqual([3, 2, 3, 2, 3, 3]);
    expect([1, 3, 5].map((n) => balancedColumns(n, 2))).toEqual([2, 2, 2]);
    expect(balancedColumns(6, 1)).toBe(1);
    expect(balancedColumns(0, 0)).toBe(1);
  });
});

describe('going past a step ("Tiếp")', () => {
  const filled = { ...emptyForm('2026-12-08'), name: 'Đợt 1', objective: 'Dùng dữ liệu khách hàng.', departmentIds: ['d1'] };
  const gaps = (step: WizardStep, form: typeof filled) => stepGaps(step, form, formProblems(form, undefined, '2026-12-08'))
    .map((g) => `${g.field}: ${g.message}`);

  it('asks step 1 for a name and an objective with words, step 2 for a department', () => {
    expect(gaps('info', { ...filled, name: '  ', objective: '…' })).toEqual(['name: Nhập tên đợt.', 'objective: Nhập mục tiêu của đợt.']);
    expect(gaps('info', filled)).toEqual([]);
    expect(gaps('scope', { ...filled, departmentIds: [] })).toEqual(['departmentIds: Chọn ít nhất một bộ phận tham gia.']);
    expect(gaps('scope', filled)).toEqual([]);
    expect(gaps('review', { ...filled, name: '' })).toEqual([]);
  });

  it('asks step 3 for dates in order, not for what only opening needs', () => {
    expect(gaps('schedule', { ...filled, submitDueDate: filled.assignDueDate })).toEqual([
      'dates: Các mốc phải theo thứ tự: bắt đầu < hạn giao bài < hạn nộp < hạn chấm.',
    ]);
    // a saved draft's start and assign due date already behind stop the opening (review step), not the way to it
    const late = { ...filled, startDate: '2026-11-01', assignDueDate: '2026-11-05' };
    expect(stepGaps('schedule', late, formProblems(late, undefined, '2026-12-08', '2026-11-01'))).toEqual([]);
    // a start picked now in the past is a gap of its own
    expect(stepGaps('schedule', late, formProblems(late, undefined, '2026-12-08')).map((g) => g.field)).toEqual(['startDate']);
  });

  it('keeps one message per field: a save problem wins over the content one', () => {
    const opened = { ...filled, objective: '' };
    expect(stepGaps('info', opened, formProblems(opened, opened, '2026-12-08')).map((g) => g.message)).toEqual(['Đợt đã mở cần có mục tiêu.']);
  });

  it('stops on the first step on the way that is not filled in, never when going back', () => {
    const noDepartment = { ...filled, departmentIds: [] };
    const problems = formProblems(noDepartment, undefined, '2026-12-08');
    expect(blockedStep('info', 'review', noDepartment, problems)).toBe('scope');
    expect(blockedStep('info', 'scope', noDepartment, problems)).toBeNull();
    expect(blockedStep('review', 'info', noDepartment, problems)).toBeNull();
    expect(blockedStep('info', 'review', filled, formProblems(filled, undefined, '2026-12-08'))).toBeNull();
  });
});

describe('review (step 4)', () => {
  it('sends each missing item to the step where it is fixed', () => {
    const form = emptyForm('2026-12-08');
    expect(missingItems(form, '2026-12-08').map((m) => `${m.short}→${m.step}`))
      .toEqual(['Mục tiêu→info', 'Bộ phận→scope']);
    expect(missingItems(form, '2026-12-20').at(-1)).toMatchObject({ short: 'Ngày bắt đầu', step: 'schedule' });
    expect(missingItems({ ...form, startDate: '2026-12-20', assignDueDate: '2026-12-19' }, '2026-12-20').at(-1))
      .toMatchObject({ short: 'Hạn giao bài', step: 'schedule' });
    expect(missingToOpen(form, '2026-12-08')).toEqual(missingItems(form, '2026-12-08').map((m) => m.label));
  });
});

describe('schedule (step 3)', () => {
  it('fills the deadlines from a preset and recognises it, the default form being "1 tháng"', () => {
    const form = emptyForm('2026-12-08');
    expect(schedulePresetOf(form)?.label).toBe('1 tháng');
    const twoWeeks = applySchedulePreset('2026-12-08', SCHEDULE_PRESETS[0]);
    expect(twoWeeks).toEqual({ startDate: '2026-12-08', assignDueDate: '2026-12-11', submitDueDate: '2026-12-18', reviewDueDate: '2026-12-22' });
    expect(schedulePresetOf(twoWeeks)?.label).toBe('2 tuần');
    expect(schedulePresetOf({ ...twoWeeks, reviewDueDate: '2026-12-23' })).toBeUndefined();
  });

  it('moves every deadline with the start day, keeping each phase as long', () => {
    const form = emptyForm('2026-12-08');
    const moved = moveStart(form, '2027-01-04');
    expect(phases(moved).map((p) => p.days)).toEqual(phases(form).map((p) => p.days));
    expect(moved.assignDueDate).toBe('2027-01-11');
  });
});

describe('campaign list (OW-48)', () => {
  const now = new Date('2026-12-16T03:00:00Z'); // 10:00 in Vietnam
  const start = (day: string) => new Date(`${day}T00:00:00+07:00`).toISOString();
  const end = (day: string) => new Date(`${day}T23:59:59+07:00`).toISOString();
  const campaign = (status: CampaignStatus, days: [string, string, string, string]) => ({
    status, startsAt: start(days[0]), assignDueAt: end(days[1]), submitDueAt: end(days[2]), reviewDueAt: end(days[3]),
  });

  it('says what a draft waits for, and that one past its assign due date cannot be opened', () => {
    expect(nextMilestone(campaign('DRAFT', ['2026-12-08', '2026-12-15', '2026-12-29', '2027-01-07']), now))
      .toEqual({ title: 'Hạn giao bài đã qua', detail: 'Sửa ngày rồi mới mở được', tone: 'warn', reached: null });
    expect(nextMilestone(campaign('DRAFT', ['2026-12-20', '2026-12-27', '2027-01-10', '2027-01-20']), now))
      .toMatchObject({ title: 'Bắt đầu 20/12/2026', detail: 'còn 4 ngày', tone: 'neutral' });
    expect(nextMilestone(campaign('DRAFT', ['2026-12-16', '2026-12-23', '2027-01-06', '2027-01-15']), now))
      .toMatchObject({ title: 'Bắt đầu khi mở đợt', detail: 'Hạn giao bài 23/12/2026' });
  });

  it('gives a running campaign its next due date and how many dates are behind it', () => {
    expect(nextMilestone(campaign('SCHEDULED', ['2026-12-18', '2026-12-25', '2027-01-08', '2027-01-15']), now))
      .toEqual({ title: 'Mở 18/12/2026', detail: 'còn 2 ngày', tone: 'neutral', reached: 0 });
    expect(nextMilestone(campaign('OPEN', ['2026-12-10', '2026-12-17', '2026-12-31', '2027-01-09']), now))
      .toEqual({ title: 'Hạn giao bài 17/12/2026', detail: 'còn 1 ngày', tone: 'warn', reached: 1 });
    expect(nextMilestone(campaign('OPEN', ['2026-12-01', '2026-12-16', '2026-12-31', '2027-01-09']), now))
      .toMatchObject({ title: 'Hạn giao bài 16/12/2026', detail: 'hạn hôm nay', reached: 1 });
    expect(nextMilestone(campaign('OPEN', ['2026-12-01', '2026-12-08', '2026-12-26', '2027-01-09']), now))
      .toEqual({ title: 'Hạn nộp bài 26/12/2026', detail: 'còn 10 ngày', tone: 'neutral', reached: 2 });
    expect(nextMilestone(campaign('OPEN', ['2026-11-01', '2026-11-08', '2026-11-20', '2026-12-01']), now))
      .toMatchObject({ title: 'Đã qua hạn chấm', reached: 4 });
  });

  it('shows only the period of a cancelled or archived campaign', () => {
    expect(nextMilestone(campaign('CANCELLED', ['2026-12-08', '2026-12-15', '2026-12-29', '2027-01-07']), now))
      .toEqual({ title: '08/12/2026 đến 07/01/2027', tone: 'muted', reached: null });
  });

  it('numbers the pages around the current one, a gap only where two pages or more are left out', () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(2, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pageWindow(1, 10)).toEqual([1, 2, 3, 4, 'gap', 10]);
    expect(pageWindow(4, 10)).toEqual([1, 2, 3, 4, 5, 'gap', 10]);
    expect(pageWindow(6, 12)).toEqual([1, 'gap', 5, 6, 7, 'gap', 12]);
    expect(pageWindow(10, 10)).toEqual([1, 'gap', 7, 8, 9, 10]);
  });

  it('shows "Tất cả", the chip picked and the statuses that have a campaign', () => {
    const counts = { all: 1, draft: 1, scheduled: 0, open: 0, closed: 0, cancelled: 0, archived: 0 };
    expect(visibleStatusFilters(counts, '').map((f) => f.value)).toEqual(['', 'DRAFT']);
    expect(visibleStatusFilters(counts, 'OPEN').map((f) => f.value)).toEqual(['', 'OPEN', 'DRAFT']);
    expect(visibleStatusFilters(undefined, '')).toHaveLength(7);
  });
});

describe('campaign tasks (OW-51)', () => {
  const task = (kind: 'DEPARTMENT' | 'MANAGERS', handler: 'MANAGER' | 'OWNER' | 'NONE', handledByOwner = false, title: string = kind) =>
    ({ kind, handledByOwner, handler: { kind: handler }, title });

  it('groups the tasks by who has to act, the owner first, empty lanes left out', () => {
    const managers = task('MANAGERS', 'OWNER', false, 'Các trưởng phòng');
    const taken = task('DEPARTMENT', 'OWNER', true, 'HR');
    const noHead = task('DEPARTMENT', 'NONE', false, 'Kế toán');
    const head = task('DEPARTMENT', 'MANAGER', false, 'Sale');
    expect(taskLane(managers)).toBe('MINE');
    expect(taskLane(taken)).toBe('MINE');
    expect(taskLane(noHead)).toBe('NO_HEAD');
    expect(taskLane(head)).toBe('HEAD');
    expect(taskLanes([head, noHead, managers, taken]).map((l) => [l.title, l.tasks.map((t) => t.title)])).toEqual([
      ['Việc của bạn', ['Các trưởng phòng', 'HR']],
      ['Chưa có trưởng phòng', ['Kế toán']],
      ['Trưởng phòng phụ trách', ['Sale']],
    ]);
    expect(taskLanes([head]).map((l) => l.lane)).toEqual(['HEAD']);
  });

  it('tells a department without a head from one whose head is locked out', () => {
    const locked = { hasActiveHead: false, headName: 'Lê Minh' };
    expect(headBlocked(locked)).toBe(true);
    expect(noHeadLabel(locked)).toBe('Lê Minh · tài khoản bị khóa');
    expect(headBlocked({ hasActiveHead: false, headName: null })).toBe(false);
    expect(noHeadLabel({ hasActiveHead: false, headName: null })).toBe('Chưa có trưởng phòng');
    expect(headBlocked({ hasActiveHead: true, headName: 'Lê Minh' })).toBe(false);
    expect(headBlocked({ ...locked, archived: true })).toBe(false);
    // an archived department cannot be given a head any more: it has to leave the campaign
    expect(noHeadLabel({ ...locked, archived: true })).toBe('Cần bỏ khỏi đợt');
    expect(noHeadLabel({ hasActiveHead: false, headName: null, archived: true })).toBe('Cần bỏ khỏi đợt');
  });

  it('counts the tasks that assigned over those still expected to, skipped and cancelled ones aside', () => {
    const of = (...statuses: TaskStatus[]) => statuses.map((status) => ({ status }));
    expect(assignProgress(of('OPEN', 'OPEN', 'WAITING'))).toEqual({ done: 0, total: 3 });
    expect(assignProgress(of('ASSIGNED', 'PUBLISHED', 'OPEN', 'SKIPPED', 'CANCELLED'))).toEqual({ done: 2, total: 3 });
    expect(assignProgress(of('CANCELLED'))).toEqual({ done: 0, total: 0 });
  });
});
