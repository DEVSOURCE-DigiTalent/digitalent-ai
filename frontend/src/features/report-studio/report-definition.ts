import { z } from 'zod';

export const SECTION_TYPES = ['kpi', 'trend', 'status', 'courses', 'radar', 'competency', 'notes'] as const;
export type SectionType = typeof SECTION_TYPES[number];
export type Source = 'activity' | 'courses' | 'competency';

export const SECTIONS = {
  kpi: { label: 'Chỉ số đội ngũ', source: 'activity' },
  trend: { label: 'Nhịp độ học theo tuần', source: 'activity' },
  status: { label: 'Cơ cấu trạng thái đào tạo', source: 'courses' },
  courses: { label: 'Tiến độ theo khóa học', source: 'courses' },
  radar: { label: 'Hồ sơ năng lực TT02', source: 'competency' },
  competency: { label: 'Chi tiết theo lĩnh vực', source: 'competency' },
  notes: { label: 'Nhận xét quản lý', source: null },
} as const;

export const SOURCE_LABELS: Record<Source, string> = {
  activity: 'Hoạt động học tập',
  courses: 'Tiến độ khóa học',
  competency: 'Năng lực TT02',
};

export const COURSE_COLUMNS = {
  code: 'Mã khóa',
  title: 'Khóa học',
  required: 'Cần học',
  completed: 'Hoàn thành',
  review: 'Chờ duyệt',
  learning: 'Đang học',
  notStarted: 'Chưa bắt đầu',
  learningProgress: 'Tiến độ đang học (%)',
  beyond: 'Học ngoài yêu cầu',
} as const;

const block = z.object({
  type: z.enum(SECTION_TYPES),
  title: z.string().max(80),
  width: z.enum(['full', 'half']),
  newPage: z.boolean(),
});

const field = z.enum(['code', 'title', 'required', 'completed', 'review', 'learning', 'notStarted', 'learningProgress', 'beyond']);
const metric = z.enum(['employees', 'learners', 'inProgress', 'completed', 'completedLast30Days']);
export const METRICS: Record<z.infer<typeof metric>, string> = {
  employees: 'Nhân viên đang hoạt động',
  learners: 'Nhân viên đang học',
  inProgress: 'Lượt học đang mở',
  completed: 'Lượt hoàn thành từ trước đến nay',
  completedLast30Days: 'Lượt hoàn thành 30 ngày',
};

export const definitionSchema = z.object({
  version: z.literal(1),
  title: z.string().max(120),
  weeks: z.number().int().min(1).max(26),
  domain: z.number().int().min(0).max(6),
  courseSearch: z.string().max(80),
  sortCoursesBy: z.enum(['domain', 'required', 'completed']),
  notes: z.string().max(1500),
  theme: z.enum(['forest', 'ink', 'copper']),
  blocks: z.array(block).max(SECTION_TYPES.length).refine((items) => new Set(items.map(({ type }) => type)).size === items.length),
  courseColumns: z.array(field).min(1).max(9).refine((items) => new Set(items).size === items.length),
  metrics: z.array(metric).min(1).max(5).refine((items) => new Set(items).size === items.length),
});

export type ReportDefinition = z.infer<typeof definitionSchema>;
export type SectionDefinition = z.infer<typeof block>;

export function groupReportPages<T extends Pick<SectionDefinition, 'newPage'>>(blocks: readonly T[]): T[][] {
  const pages: T[][] = [[]];
  for (const block of blocks) {
    const page = pages[pages.length - 1];
    if (block.newPage && page.length) pages.push([block]);
    else page.push(block);
  }
  return pages;
}

export function section(type: SectionType): SectionDefinition {
  return { type, title: '', width: type === 'status' || type === 'radar' ? 'half' : 'full', newPage: false };
}

export const TEMPLATES: { name: string; description: string; blocks: SectionType[] }[] = [
  { name: 'Tổng quan đội ngũ', description: 'Chỉ số học tập, xu hướng theo tuần và cơ cấu trạng thái.', blocks: ['kpi', 'trend', 'status'] },
  { name: 'Hiệu quả đào tạo', description: 'Đối chiếu tình trạng học và tiến độ từng khóa.', blocks: ['status', 'courses', 'trend'] },
  { name: 'Năng lực số TT02', description: 'So sánh mức đầu vào, hiện tại và trần theo lĩnh vực.', blocks: ['radar', 'competency'] },
  { name: 'Tóm tắt điều hành', description: 'Kết hợp chỉ số học tập với hồ sơ năng lực.', blocks: ['kpi', 'radar', 'status', 'trend'] },
  { name: 'Báo cáo tùy chỉnh', description: 'Bắt đầu với một trang trống.', blocks: [] },
];

export function fromTemplate(template: typeof TEMPLATES[number]): ReportDefinition {
  return {
    version: 1, title: template.name, blocks: template.blocks.map(section),
    weeks: 8, domain: 0, courseSearch: '', sortCoursesBy: 'domain', notes: '', theme: 'forest',
    courseColumns: ['title', 'required', 'completed', 'review', 'learning', 'notStarted'],
    metrics: ['employees', 'learners', 'inProgress', 'completedLast30Days'],
  };
}

export const librarySchema = z.array(z.object({
  id: z.string().uuid(),
  kind: z.enum(['draft', 'template']),
  definition: definitionSchema,
  favorite: z.boolean(),
  updatedAt: z.string(),
}));

export type LibraryItem = z.infer<typeof librarySchema>[number];
