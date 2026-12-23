import { describe, expect, it } from 'vitest';
import type { CoursePaymentHistoryItem } from '@/services/course-payment.service';
import { chartMonths, courseSlot, groupByMonth, minutesLeft, shortMoney, vietnamDay } from '../lib/payment-history';

const at = (id: string, createdAt: string) => ({ id, createdAt }) as CoursePaymentHistoryItem;

describe('payment history', () => {
  it('reads the domain and the level of a course from its code, old codes included', () => {
    expect(courseSlot('M3-A')).toEqual({ domain: 3, level: 3 });
    expect(courseSlot('A5-I')).toEqual({ domain: 5, level: 2 });
    expect(courseSlot('something')).toBeNull();
  });

  it('dates a payment in Vietnam time, whatever the browser', () => {
    expect(vietnamDay('2026-11-30T18:00:00Z')).toEqual({ day: '01', month: 12, year: 2026, key: '2026-12' });
  });

  it('keeps the order of the list and starts a group at each new month', () => {
    const groups = groupByMonth([at('c', '2026-12-18T02:00:00Z'), at('b', '2026-11-30T18:00:00Z'), at('a', '2026-11-14T02:00:00Z')]);
    expect(groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([['2026-12', ['c', 'b']], ['2026-11', ['a']]]);
  });

  it('charts the last six months, the empty ones too, across a new year', () => {
    const months = chartMonths([{ month: '2026-12', amount: 5, count: 1, courseCodes: ['M1-I'] }], new Date('2027-02-10T00:00:00Z'));
    expect(months.map((m) => [m.month, m.amount])).toEqual([['2026-09', 0], ['2026-10', 0], ['2026-11', 0], ['2026-12', 5], ['2027-01', 0], ['2027-02', 0]]);
  });

  it('ends the chart at the last month paid when nothing was paid lately', () => {
    const months = chartMonths([{ month: '2025-03', amount: 5, count: 1, courseCodes: [] }], new Date('2026-12-10T00:00:00Z'));
    expect(months.at(-1)).toMatchObject({ month: '2025-03', amount: 5 });
    expect(chartMonths([], new Date())).toEqual([]);
  });

  it('shortens money for the bars and counts the minutes left to pay', () => {
    expect([shortMoney(399000), shortMoney(1098000), shortMoney(2000000)]).toEqual(['399k', '1,1tr', '2tr']);
    expect(minutesLeft('2026-12-23T02:30:00Z', Date.parse('2026-12-23T02:06:30Z'))).toBe(24);
    expect(minutesLeft('2026-12-23T02:30:00Z', Date.parse('2026-12-23T02:31:00Z'))).toBe(0);
  });
});
