import { describe, expect, it } from 'vitest';
import type { CourseListItem } from '@/services/assignment.service';
import type { CapabilityProgressEmployee, CapabilityProgressEmployeeDomain } from '@/services/intelligence.service';
import { buyableCodes, courseSuggestions, peopleLine } from './course-suggestions';

const item = (code: string, extra: Partial<CourseListItem> = {}) =>
  ({ id: code, code, title: code, level: 2, modules: 4, assignedCount: 0, status: 'PUBLISHED', ...extra }) as CourseListItem;
const d = (number: number, required: number, now: number | null): CapabilityProgressEmployeeDomain =>
  ({ categoryId: `c${number}`, number, name: `Lĩnh vực ${number}`, required, atSurvey: now, now });
const person = (employeeId: string, name: string, positionName: string | null, domains: CapabilityProgressEmployeeDomain[]) =>
  ({ employeeId, name, positionName, departmentName: null, departmentId: 'd', positionId: 'p', assessed: true, gapsAtSurvey: 0, gapsNow: 0, levelsGained: 0, domains }) as CapabilityProgressEmployee;

describe('course suggestions', () => {
  it('only paid courses published and not bought can be bought (A codes count as M codes)', () => {
    const buyable = buyableCodes([
      item('M1-F', { level: 1 }),
      item('A1-I'),
      item('M1-A', { isPurchased: true }),
      item('M2-I', { status: 'DRAFT' }),
      item('M3-I', { hasLicense: true }),
      item('AI-OFFICE'),
    ]);
    expect([...buyable]).toEqual(['M1-I']);
  });

  it('suggests every course from the next level up to the required one, most people first', () => {
    const buyable = new Set(['M1-I', 'M1-A', 'M2-I']);
    const people = [
      person('an', 'Trần An', 'Kế toán', [d(1, 3, 1), d(2, 1, 0)]),   // data: Intermediate + Advanced; communication: Basic only (free)
      person('binh', 'Lê Bình', 'Kế toán', [d(1, 2, 1), d(2, 2, 2)]),  // data: Intermediate; communication: met
      person('chi', 'Lê Chi', null, [d(1, 3, null)]),                  // no survey result: nothing
    ];
    const list = courseSuggestions(people, buyable);
    expect(list.map((s) => [s.code, s.people.map((p) => p.employeeId)])).toEqual([
      ['M1-I', ['an', 'binh']],
      ['M1-A', ['an']],
    ]);
    expect(list[0].people[0]).toEqual({ employeeId: 'an', name: 'Trần An', positionName: 'Kế toán', now: 1, required: 3 });
    // a course already bought is never suggested
    expect(courseSuggestions(people, new Set(['M1-A'])).map((s) => s.code)).toEqual(['M1-A']);
  });

  it('says who in one line', () => {
    const list = courseSuggestions(
      ['a', 'b', 'c', 'd'].map((id) => person(id, `Người ${id}`, id === 'a' ? 'HR' : null, [d(1, 2, 1)])),
      new Set(['M1-I']),
    );
    expect(peopleLine(list[0].people)).toBe('Người a (HR), Người b, Người c và 1 người khác');
  });
});
