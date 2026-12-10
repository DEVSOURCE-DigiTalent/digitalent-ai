import { findEnterpriseScreen } from '@/lib/screens/enterprise';

const path = (id: string) => findEnterpriseScreen(id)!.path;
const fill = (template: string, values: Record<string, string>) =>
  Object.entries(values).reduce((out, [key, value]) => out.replace(`:${key}`, encodeURIComponent(value)), template);

/** Addresses of Đánh giá sau học, built from the sitemap (OW-48..52 for the owner, MG-15 / MG-17 for a head). */
export const POST_ASSESSMENT_PATHS = {
  list: path('OW-48'),
  create: path('OW-49'),
  edit: (id: string) => fill(path('OW-50'), { id }),
  campaign: (id: string) => fill(path('OW-51'), { id }),
  ownerTask: (id: string, taskId: string) => fill(path('OW-52'), { id, taskId }),
  managerTasks: path('MG-15'),
  managerTask: (taskId: string) => fill(path('MG-17'), { taskId }),
} as const;
