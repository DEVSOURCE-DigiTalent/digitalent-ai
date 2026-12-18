import { findEnterpriseScreen } from '@/lib/screens/enterprise';
import { findMentorScreen } from '@/lib/screens/mentor';
import { ROLES } from '@/lib/roles';

const path = (id: string) => findEnterpriseScreen(id)!.path;
const mentorPath = (id: string) => findMentorScreen(id)!.path;
const fill = (template: string, values: Record<string, string>) =>
  Object.entries(values).reduce((out, [key, value]) => out.replace(`:${key}`, encodeURIComponent(value)), template);

/** Addresses of Đánh giá sau học, built from the sitemap (OW-48..52 for the owner, MG-15 / MG-17 for a head, SHR-08 / SHR-09 for both). */
export const POST_ASSESSMENT_PATHS = {
  list: path('OW-48'),
  create: path('OW-49'),
  edit: (id: string) => fill(path('OW-50'), { id }),
  campaign: (id: string) => fill(path('OW-51'), { id }),
  ownerTask: (id: string, taskId: string) => fill(path('OW-52'), { id, taskId }),
  managerTasks: path('MG-15'),
  managerTask: (taskId: string) => fill(path('MG-17'), { taskId }),
  paper: (taskId: string) => fill(path('SHR-08'), { taskId }),
  submission: (taskId: string, assignmentId: string) => fill(path('SHR-09'), { taskId, assignmentId }),
  mine: path('EM-17'),
  myPaper: (assignmentId: string) => fill(path('EM-18'), { assignmentId }),
  rndSupport: path('RD-02'),
  mentorSupport: mentorPath('MT-08'),
  mentorGrading: (taskId: string, assignmentId: string) => fill(mentorPath('MT-09'), { taskId, assignmentId }),
  mentorPaper: (taskId: string) => fill(mentorPath('MT-10'), { taskId }),
} as const;

/** Who is at the desk: the owner, a head, the company's R&D or a DigiTalent mentor (G5). */
export type Desk = 'OWNER' | 'MANAGER' | 'RND' | 'MENTOR';

export function deskOf(roles: readonly string[] | undefined): Desk {
  if (roles?.includes(ROLES.OWNER)) return 'OWNER';
  if (roles?.includes(ROLES.MENTOR)) return 'MENTOR';
  if (roles?.includes(ROLES.RND)) return 'RND';
  return 'MANAGER';
}

/** The grading page of one paper: the mentor has their own shell, everyone else the enterprise one. */
export const gradingPath = (desk: Desk, taskId: string, assignmentId: string) =>
  desk === 'MENTOR' ? POST_ASSESSMENT_PATHS.mentorGrading(taskId, assignmentId) : POST_ASSESSMENT_PATHS.submission(taskId, assignmentId);

export const paperPath = (desk: Desk, taskId: string) =>
  desk === 'MENTOR' ? POST_ASSESSMENT_PATHS.mentorPaper(taskId) : POST_ASSESSMENT_PATHS.paper(taskId);

/** Where "back" leads from a paper or a grade: the task for whoever runs it, the support list for a helper. */
export function taskHome(desk: Desk, campaignId: string | undefined, taskId: string): string {
  if (desk === 'MENTOR') return POST_ASSESSMENT_PATHS.mentorSupport;
  if (desk === 'RND') return POST_ASSESSMENT_PATHS.rndSupport;
  if (desk === 'OWNER') return campaignId ? POST_ASSESSMENT_PATHS.ownerTask(campaignId, taskId) : POST_ASSESSMENT_PATHS.list;
  return POST_ASSESSMENT_PATHS.managerTask(taskId);
}
