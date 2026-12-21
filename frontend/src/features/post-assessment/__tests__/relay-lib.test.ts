import { describe, expect, it } from 'vitest';
import type { AttentionItem, CampaignListItem } from '@/services/post-assessment.service';
import {
  laneState,
  listHeadline,
  moveMilestone,
  nextDue,
  ownAxis,
  roadStops,
  placeOf,
  roadOf,
  scheduleOf,
  sharedAxis,
  stageCounts,
  todayOn,
  weekTicks,
  type Schedule,
} from '../lib/relay';

const plan: Schedule = { startDate: '2027-03-01', assignDueDate: '2027-03-08', submitDueDate: '2027-03-22', reviewDueDate: '2027-03-31' };

describe('relay axis', () => {
  it('reads the Vietnam day of each instant, whatever the time of day', () => {
    expect(scheduleOf({
      startsAt: '2027-02-28T17:00:00Z', // 00:00 on 1 March in Vietnam
      assignDueAt: '2027-03-08T16:59:59Z',
      submitDueAt: '2027-03-22T16:59:59Z',
      reviewDueAt: '2027-03-31T16:59:59Z',
    })).toEqual(plan);
  });

  it('widens the shared axis to whole weeks, Monday to Monday', () => {
    const axis = sharedAxis([plan, { ...plan, startDate: '2027-03-10', reviewDueDate: '2027-04-14' }], '2027-03-05')!;
    expect(axis.from).toBe('2027-03-01'); // a Monday
    expect(axis.to).toBe('2027-04-19'); // the Monday after 14 April
    expect(axis.days).toBe(49);
  });

  it('brings today in when it is close, and leaves it out when it would crush old campaigns', () => {
    expect(sharedAxis([plan], '2027-02-24')!.from).toBe('2027-02-22');
    const far = sharedAxis([plan], '2028-01-01')!;
    expect(far.to < '2027-05-01').toBe(true);
    expect(todayOn(far, '2028-01-01')).toBeNull();
  });

  it('places days and today between 0 and 1', () => {
    const axis = ownAxis(plan); // 1 → 31 March, 31 days
    expect(axis.days).toBe(31);
    expect(placeOf(axis, '2027-03-01')).toBe(0);
    expect(placeOf(axis, '2027-04-30')).toBe(1);
    expect(todayOn(axis, '2027-03-01')).toBeCloseTo(0.5 / 31);
  });

  it('labels at most a few Monday ticks', () => {
    const ticks = weekTicks(sharedAxis([{ ...plan, reviewDueDate: '2027-09-30' }], '2027-03-01')!, 8);
    expect(ticks.length).toBeLessThanOrEqual(8);
    expect(ticks[0]!.label).toBe('01/03');
  });

  it('cuts the road at the end of each deadline day and fills it up to today', () => {
    const road = roadOf(plan, ownAxis(plan), '2027-03-16');
    expect(road.left).toBe(0);
    expect(road.width).toBe(1);
    expect(road.cuts[0]).toBeCloseTo(8 / 31);
    expect(road.cuts[1]).toBeCloseTo(22 / 31);
    expect(road.passed).toBeCloseTo(15 / 31);
  });
});

describe('next deadline', () => {
  it('names the next due date and how far its phase went', () => {
    const due = nextDue(plan, '2027-03-15')!;
    expect(due.label).toBe('Hạn nộp bài');
    expect(due.daysLeft).toBe(7);
    expect(due.soon).toBe(false);
    expect(due.elapsed).toBeCloseTo(7 / 15);
  });

  it('is due today on the deadline day, and gone after the review date', () => {
    expect(nextDue(plan, '2027-03-08')).toMatchObject({ label: 'Hạn giao bài', daysLeft: 0, soon: true });
    expect(nextDue(plan, '2027-04-01')).toBeNull();
  });
});

describe('dragging a date', () => {
  it('carries every deadline with the start', () => {
    const { schedule, blocked } = moveMilestone(plan, 'startDate', '2027-03-04');
    expect(schedule).toEqual({ startDate: '2027-03-04', assignDueDate: '2027-03-11', submitDueDate: '2027-03-25', reviewDueDate: '2027-04-03' });
    expect(blocked).toBe(false);
  });

  it('stops a deadline one day from its neighbours', () => {
    expect(moveMilestone(plan, 'submitDueDate', '2027-03-02')).toEqual({ schedule: { ...plan, submitDueDate: '2027-03-09' }, blocked: true });
    expect(moveMilestone(plan, 'submitDueDate', '2027-04-30').schedule.submitDueDate).toBe('2027-03-30');
    expect(moveMilestone(plan, 'reviewDueDate', '2027-05-10', { last: '2027-04-30' }).schedule.reviewDueDate).toBe('2027-04-30');
  });

  it('keeps an opened campaign\'s start and never moves a deadline before the saved one', () => {
    expect(moveMilestone(plan, 'startDate', '2027-03-05', { startLocked: true })).toEqual({ schedule: plan, blocked: true });
    const later = moveMilestone(plan, 'assignDueDate', '2027-03-04', { min: { assignDueDate: '2027-03-08' } });
    expect(later).toEqual({ schedule: plan, blocked: true });
  });

  it('never drags the start of a campaign not opened yet before today', () => {
    expect(moveMilestone(plan, 'startDate', '2027-02-25', { earliestStart: '2027-03-01' })).toEqual({ schedule: plan, blocked: true });
    // a draft whose start went by: any move lands today or later, the deadlines carried along, even past the road's end
    const late = moveMilestone(plan, 'startDate', '2027-03-02', { earliestStart: '2027-03-05', last: '2027-04-01' });
    expect(late.schedule).toEqual({ startDate: '2027-03-05', assignDueDate: '2027-03-12', submitDueDate: '2027-03-26', reviewDueDate: '2027-04-04' });
    expect(late.blocked).toBe(true);
  });

  it('keeps the whole road on screen when the start is dragged', () => {
    const { schedule } = moveMilestone(plan, 'startDate', '2027-04-20', { last: '2027-04-15' });
    expect(schedule.reviewDueDate).toBe('2027-04-15');
    expect(schedule.startDate).toBe('2027-03-16');
  });
});

describe('stages of a task', () => {
  it('splits the people of a running task', () => {
    expect(stageCounts({ status: 'ASSIGNED', eligibleCount: 6, assignedCount: 4, submittedCount: 3, gradedCount: 1 }))
      .toEqual({ waiting: 2, working: 1, submitted: 2, graded: 1, published: 0 });
  });

  it('counts graded papers as published once the task is, and nobody waits any more', () => {
    expect(stageCounts({ status: 'PUBLISHED', eligibleCount: 6, assignedCount: 4, submittedCount: 4, gradedCount: 4 }))
      .toEqual({ waiting: 0, working: 0, submitted: 0, graded: 0, published: 4 });
  });

  it('never goes negative on odd counts', () => {
    expect(stageCounts({ status: 'OPEN', eligibleCount: 1, assignedCount: 2, submittedCount: 5, gradedCount: 9 }))
      .toEqual({ waiting: 0, working: 0, submitted: 0, graded: 2, published: 0 });
  });
});

describe('lane state', () => {
  const head = { hasActiveHead: true, headBlocked: false };
  const open = { status: 'OPEN' as const, flags: [], eligibleCount: 3 };

  it('stays neutral a week before the assign due date', () => {
    expect(laneState(open, '2027-03-08', head, '2027-03-01')).toEqual({ tone: 'neutral', takeOverInFront: false, reason: undefined });
  });

  it('warns two days before, and once overdue puts "Tôi làm thay" in front', () => {
    expect(laneState(open, '2027-03-08', head, '2027-03-06')).toMatchObject({ tone: 'warn', reason: 'Còn 2 ngày để giao bài', takeOverInFront: false });
    expect(laneState({ ...open, flags: ['ASSIGN_OVERDUE'] }, '2027-03-08', head, '2027-03-10'))
      .toMatchObject({ tone: 'warn', reason: 'Quá hạn giao bài', takeOverInFront: true });
  });

  it('names a missing or locked head', () => {
    expect(laneState(open, '2027-03-08', { hasActiveHead: false, headBlocked: true }, '2027-03-01'))
      .toMatchObject({ tone: 'warn', reason: 'Tài khoản trưởng phòng bị khóa', takeOverInFront: true });
    expect(laneState(open, '2027-03-08', { hasActiveHead: false, headBlocked: false }, '2027-03-01').reason).toBe('Chưa có trưởng phòng');
  });

  it('does not warn about a task with nobody to assess', () => {
    expect(laneState({ ...open, eligibleCount: 0 }, '2027-03-08', head, '2027-03-07').tone).toBe('neutral');
  });
});

describe('list headline', () => {
  const item = (over: Partial<AttentionItem>): AttentionItem => ({
    campaignId: 'c1', campaignName: 'Quý 4', taskId: 't', departmentName: 'Sale', reason: 'ASSIGN_OVERDUE', assignDueAt: '2027-03-08T16:59:59Z', ...over,
  });
  const campaign = (over: Partial<CampaignListItem>): CampaignListItem => ({
    id: 'c1', name: 'Quý 4', status: 'OPEN',
    startsAt: '2027-02-28T17:00:00Z', assignDueAt: '2027-03-08T16:59:59Z', submitDueAt: '2027-03-22T16:59:59Z', reviewDueAt: '2027-03-31T16:59:59Z',
    departmentCount: 1, departmentNames: ['Sale'], tasks: { total: 2, waiting: 0, open: 2, assigned: 0, skipped: 0, published: 0 },
    attentionCount: 0, createdAt: '', updatedAt: '', ...over,
  });

  it('puts overdue departments first, then departments nobody takes', () => {
    expect(listHeadline([item({}), item({ taskId: 't2' })], [], '2027-03-10')).toBe('2 bộ phận quá hạn giao bài ở đợt Quý 4.');
    expect(listHeadline([item({ reason: 'NO_MANAGER', campaignName: 'A' }), item({ reason: 'NO_MANAGER', campaignName: 'B' })], []))
      .toBe('2 bộ phận chưa có người nhận nhiệm vụ ở 2 đợt.');
  });

  it('else names the closest deadline of a running campaign', () => {
    expect(listHeadline([], [campaign({})], '2027-03-05')).toBe('Hạn giao bài gần nhất: đợt Quý 4, 08/03/2027, còn 3 ngày.');
    expect(listHeadline([], [campaign({ status: 'DRAFT' })], '2027-03-05')).toBeNull();
  });
});

describe('roadStops', () => {
  const s = { startDate: '2026-12-20', assignDueDate: '2026-12-24', submitDueDate: '2027-01-03', reviewDueDate: '2027-01-10' };
  it('marks the next deadline and fills the phase in progress', () => {
    const stops = roadStops(s, '2026-12-22');
    expect(stops.map((x) => x.reached)).toEqual([true, false, false, false]);
    expect(stops.map((x) => x.next)).toEqual([false, true, false, false]);
    expect(stops[0]!.fill).toBeCloseTo(2 / 5);
    expect(stops[1]!.fill).toBe(0);
    expect(stops[3]!.fill).toBeNull();
  });
  it('counts a deadline as reached the day after it', () => {
    const stops = roadStops(s, '2026-12-25');
    expect(stops[1]).toMatchObject({ reached: true, next: false });
    expect(stops[0]!.fill).toBe(1);
    expect(stops[2]!.next).toBe(true);
  });
});
