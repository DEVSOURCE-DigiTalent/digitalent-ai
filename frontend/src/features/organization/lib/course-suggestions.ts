import { courseCodeKey } from '@/features/courses/course-code';
import type { CourseListItem } from '@/services/assignment.service';
import type { CapabilityProgressEmployee } from '@/services/intelligence.service';

/** One person a suggested course is for: their level now and the level their position requires in its domain. */
export interface SuggestedPerson {
  employeeId: string;
  name: string;
  positionName: string | null;
  now: number;
  required: number;
}

/** A paid course the company has not bought that people below their required level need. */
export interface CourseSuggestion {
  /** Canonical code, M1-I … M6-A. */
  code: string;
  domain: number;
  /** 2 Trung cấp, 3 Nâng cao. */
  level: number;
  people: SuggestedPerson[];
}

const LEVEL_SUFFIX = ['F', 'I', 'A'];
const PAID_CODE = /^M[1-6]-[IA]$/;

export const standardCourseCode = (domain: number, level: number) => `M${domain}-${LEVEL_SUFFIX[level - 1]}`;

/** Paid standard courses the company can buy now: published in its catalog and not bought yet (canonical codes). */
export function buyableCodes(items: CourseListItem[]): Set<string> {
  const owned = new Set<string>();
  const buyable = new Set<string>();
  for (const item of items) {
    const code = courseCodeKey(item.code);
    if (!PAID_CODE.test(code)) continue;
    if (item.hasLicense || item.isPurchased) owned.add(code);
    else if (!item.status || item.status === 'PUBLISHED') buyable.add(code);
  }
  owned.forEach((code) => buyable.delete(code));
  return buyable;
}

/**
 * The courses worth buying for the people the survey covered: for every person and domain below the level their
 * position requires (level now = the Confirmed Level, i.e. the courses passed; the survey level never counts as reached
 * and removes no course, Report 3 BR-17 / BR-20), each course from the next level up to the required one that the
 * company can buy. A course is bought once for everyone, so each lists the people it is for.
 * Most people first, then domain and level.
 */
export function courseSuggestions(people: CapabilityProgressEmployee[], buyable: ReadonlySet<string>): CourseSuggestion[] {
  const byCode = new Map<string, CourseSuggestion>();
  for (const person of people) {
    for (const domain of person.domains) {
      if (domain.now == null || domain.now >= domain.required) continue;
      for (let level = Math.max(2, domain.now + 1); level <= Math.min(3, domain.required); level += 1) {
        const code = standardCourseCode(domain.number, level);
        if (!buyable.has(code)) continue;
        const entry = byCode.get(code) ?? { code, domain: domain.number, level, people: [] };
        entry.people.push({ employeeId: person.employeeId, name: person.name, positionName: person.positionName, now: domain.now, required: domain.required });
        byCode.set(code, entry);
      }
    }
  }
  return [...byCode.values()].sort((a, b) => b.people.length - a.people.length || a.domain - b.domain || a.level - b.level);
}

/** "Lê Bình (Kế toán), Trần An (Kế toán) và 3 người khác" — who a suggestion is for, in one line. */
export function peopleLine(people: SuggestedPerson[], shown = 3): string {
  const names = people.slice(0, shown).map((person) => (person.positionName ? `${person.name} (${person.positionName})` : person.name));
  const rest = people.length - names.length;
  return rest > 0 ? `${names.join(', ')} và ${rest} người khác` : names.join(', ');
}
