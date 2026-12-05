import { courseCodeMetadata, TT02_DOMAIN_NAMES } from '@/features/courses/course-catalog';
import type { ResearchCourse } from './research-api';

/** The domain of a company course (from its code M{domain}-{level}); 0 when it is not a standard course. */
export const domainOf = (course: Pick<ResearchCourse, 'code'>) => courseCodeMetadata(course.code)?.domain ?? 0;
export const domainName = (domain: number) => TT02_DOMAIN_NAMES[domain - 1] ?? 'Khóa học khác';
