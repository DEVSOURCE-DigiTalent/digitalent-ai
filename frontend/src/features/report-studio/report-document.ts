import type { CourseProgress, LearningActivity } from '@/services/analytics.service';
import type { WorkforceDevelopment } from '@/services/workforce.service';
import { COURSE_COLUMNS, METRICS, SECTIONS, type ReportDefinition, type SectionDefinition, type Source } from './report-definition';

export type Cell = string | number | null;
export type Dataset = { columns: string[]; rows: Cell[][] };
export type ReportData = {
  activity?: LearningActivity;
  courses?: CourseProgress;
  competency?: WorkforceDevelopment;
};

export interface DocumentSection extends SectionDefinition, Dataset {
  caption?: string;
}

export interface ReportDocument {
  title: string;
  departmentId: string;
  department: string;
  organization: string;
  generatedAt: string;
  theme: ReportDefinition['theme'];
  sections: DocumentSection[];
}

export function getSources(definition: ReportDefinition): Source[] {
  return [...new Set(definition.blocks.flatMap(({ type }) => {
    const source = SECTIONS[type].source;
    return source ? [source] : [];
  }))];
}

export function buildDocument(
  definition: ReportDefinition,
  data: ReportData,
  scope: Pick<ReportDocument, 'departmentId' | 'department' | 'organization' | 'generatedAt'>,
): ReportDocument {
  const search = definition.courseSearch.trim().toLocaleLowerCase('vi');
  const courses = (data.courses?.courses ?? []).filter((course) => course.owned
    && (!definition.domain || course.domainNumber === definition.domain)
    && `${course.code} ${course.title}`.toLocaleLowerCase('vi').includes(search));
  const sort = definition.sortCoursesBy;
  if (sort !== 'domain') courses.sort((a, b) => b[sort] - a[sort]);
  const domains = (data.competency?.domains ?? []).filter((domain) =>
    !definition.domain || domain.code === `TT02_D${definition.domain}`);
  const sum = (key: 'completed' | 'review' | 'learning' | 'notStarted') =>
    courses.reduce((total, course) => total + course[key], 0);
  const domainRows = domains.map(({ code, name, baseline, current, target, currentCount }) =>
    [code, name, baseline, current, target, currentCount]);
  const domainColumns = ['Mã', 'Lĩnh vực', 'Đầu vào', 'Hiện tại', 'Trần phòng ban', 'Đã ghi nhận'];
  const datasets: Record<SectionDefinition['type'], Dataset & { caption?: string }> = {
    kpi: {
      columns: ['Chỉ số', 'Giá trị'],
      rows: definition.metrics.map((key) => [METRICS[key], data.activity?.[key] ?? null]),
    },
    trend: {
      columns: ['Tuần bắt đầu (UTC)', 'Bắt đầu', 'Hoàn thành'],
      rows: (data.activity?.weeks ?? []).map((week) => [week.weekStart, week.started, week.completed]),
      caption: `${definition.weeks} tuần gần nhất, gồm tuần hiện tại. Tuần bắt đầu vào thứ Hai (UTC).`,
    },
    status: {
      columns: ['Trạng thái', 'Lượt học theo yêu cầu'],
      rows: [['Hoàn thành', sum('completed')], ['Chờ duyệt', sum('review')], ['Đang học', sum('learning')], ['Chưa bắt đầu', sum('notStarted')]],
      caption: 'Mỗi lượt tương ứng một nhân viên và một khóa học được yêu cầu. Chỉ tính khóa học tổ chức có quyền sử dụng.',
    },
    courses: {
      columns: definition.courseColumns.map((key) => COURSE_COLUMNS[key]),
      rows: courses.map((course) => definition.courseColumns.map((key) =>
        key === 'learningProgress' && !course.learning ? null : course[key])),
      caption: 'Các cột trạng thái tính trong nhóm cần học. Tiến độ là trung bình của người đang học.',
    },
    radar: {
      columns: domainColumns,
      rows: domainRows,
      caption: 'Điểm trung bình của nhân viên có dữ liệu. Trần phòng ban là mức giới hạn đào tạo, theo thang 0–3.',
    },
    competency: {
      columns: domainColumns,
      rows: domainRows,
      caption: 'Đã ghi nhận là số nhân viên có mức hiện tại trong từng lĩnh vực.',
    },
    notes: { columns: ['Nhận xét'], rows: definition.notes.trim() ? [[definition.notes.trim()]] : [] },
  };

  return {
    ...scope,
    title: definition.title.trim(),
    theme: definition.theme,
    sections: definition.blocks.map((block) => ({
      ...block, ...datasets[block.type], title: block.title.trim() || SECTIONS[block.type].label,
    })),
  };
}

export function getInsightFacts(report: ReportDocument, metrics: ReportDefinition['metrics']): Record<string, number> {
  const facts: Record<string, number> = {};
  const kpis = report.sections.find(({ type }) => type === 'kpi');
  metrics.forEach((metric, index) => {
    const value = kpis?.rows[index]?.[1];
    if (typeof value === 'number') facts[metric] = value;
  });
  const status = report.sections.find(({ type }) => type === 'status');
  if (status) {
    const keys = ['courseCompleted', 'courseReview', 'courseLearning', 'courseNotStarted'];
    status.rows.forEach((row, index) => { facts[keys[index]] = Number(row[1]); });
  }
  const trend = report.sections.find(({ type }) => type === 'trend');
  if (trend?.rows.length) {
    facts.weeksInView = trend.rows.length;
    facts.startedInView = trend.rows.reduce((sum, row) => sum + Number(row[1]), 0);
    facts.finishedInView = trend.rows.reduce((sum, row) => sum + Number(row[2]), 0);
  }
  const domains = report.sections.find(({ type }) => type === 'competency' || type === 'radar');
  if (domains?.rows.length) {
    facts.measuredDomains = domains.rows.filter((row) => typeof row[3] === 'number').length;
    facts.domainsBelowCeiling = domains.rows.filter((row) => typeof row[3] === 'number' && typeof row[4] === 'number' && row[3] < row[4]).length;
  }
  return facts;
}
