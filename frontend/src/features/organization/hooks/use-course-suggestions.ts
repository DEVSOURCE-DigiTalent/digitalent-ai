import { useMemo } from 'react';
import { useCourseCatalog } from '@/hooks/use-assignments';
import { useCapabilityProgress } from '@/hooks/use-skill-gaps';
import { buyableCodes, courseSuggestions, type CourseSuggestion } from '../lib/course-suggestions';

export interface CourseSuggestions {
  list: CourseSuggestion[];
  byCode: ReadonlyMap<string, CourseSuggestion>;
  /** Distinct people the suggested courses are for. */
  peopleCount: number;
}

/**
 * The paid courses worth buying from the survey result, for the places where courses are bought (Khóa học, the course
 * page, checkout, Khung năng lực số). Empty until someone has a survey result below the level of their position.
 */
export function useCourseSuggestions(): CourseSuggestions {
  const progress = useCapabilityProgress();
  const catalog = useCourseCatalog({});
  return useMemo(() => {
    const list = progress.data ? courseSuggestions(progress.data.people, buyableCodes(catalog.data?.items ?? [])) : [];
    return {
      list,
      byCode: new Map(list.map((suggestion) => [suggestion.code, suggestion])),
      peopleCount: new Set(list.flatMap((suggestion) => suggestion.people.map((person) => person.employeeId))).size,
    };
  }, [progress.data, catalog.data]);
}
