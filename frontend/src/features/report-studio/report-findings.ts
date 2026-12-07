import { COURSE_COLUMNS, type SectionType } from './report-definition';
import type { Cell, DocumentSection, ReportDocument } from './report-document';
import { statusSegments } from './report-chart-geometry';

export type ReportFinding = {
  section: SectionType;
  row: number;
  title: string;
  context: string;
  metrics: { label: string; value: number }[];
  action: string;
};

function count(value: Cell | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function courses(section: DocumentSection): ReportFinding | undefined {
  const pending = section.columns.indexOf(COURSE_COLUMNS.notStarted);
  if (pending < 0) return;
  const required = section.columns.indexOf(COURSE_COLUMNS.required);
  const name = section.columns.indexOf(COURSE_COLUMNS.title);
  const code = section.columns.indexOf(COURSE_COLUMNS.code);
  let highest = 0;
  let finding: ReportFinding | undefined;
  section.rows.forEach((row, index) => {
    const value = row[pending];
    if (!count(value) || value <= highest) return;
    const total = row[required];
    highest = value;
    finding = {
      section: section.type, row: index,
      title: 'Khóa có nhiều lượt chưa bắt đầu nhất',
      context: String(row[name] || row[code] || `Khóa học ${index + 1}`),
      metrics: [
        { label: COURSE_COLUMNS.notStarted, value },
        ...(count(total) ? [{ label: COURSE_COLUMNS.required, value: total }] : []),
      ],
      action: 'Ưu tiên kiểm tra nhóm cần học của khóa này.',
    };
  });
  return finding;
}

function courseStatus(section: DocumentSection): ReportFinding | undefined {
  const row = section.rows.findIndex(([label]) => label === COURSE_COLUMNS.notStarted);
  const pending = section.rows[row]?.[1];
  if (!count(pending) || pending === 0) return;
  const { total } = statusSegments(section.rows);
  return {
    section: section.type, row,
    title: 'Còn lượt học chưa bắt đầu',
    context: section.title,
    metrics: [{ label: COURSE_COLUMNS.notStarted, value: pending }, { label: 'Tổng lượt cần học', value: total }],
    action: 'Kiểm tra các khóa có lượt chưa bắt đầu.',
  };
}

function trend(section: DocumentSection): ReportFinding | undefined {
  let largestGap = 0;
  let finding: ReportFinding | undefined;
  section.rows.forEach(([week, started, finished], row) => {
    if (!count(started) || !count(finished) || started - finished <= largestGap) return;
    largestGap = started - finished;
    const date = String(week).split('-').reverse().join('/');
    finding = {
      section: section.type, row,
      title: 'Lượt bắt đầu cao hơn lượt hoàn thành',
      context: `Tuần bắt đầu ${date}`,
      metrics: [{ label: section.columns[1], value: started }, { label: section.columns[2], value: finished }],
      action: 'Xem lại các lượt học còn mở khi đối chiếu tuần này.',
    };
  });
  return finding;
}

function competency(section: DocumentSection): ReportFinding | undefined {
  const missing = section.rows.findIndex((row) => !count(row[3]) && row[5] === 0);
  if (missing >= 0) {
    return {
      section: section.type, row: missing,
      title: 'Lĩnh vực chưa có điểm hiện tại',
      context: String(section.rows[missing][1]),
      metrics: [{ label: 'Nhân viên có điểm hiện tại', value: 0 }],
      action: 'Kiểm tra xem phòng ban đã có lượt đánh giá cho lĩnh vực này chưa.',
    };
  }

  let largestGap = 0;
  let finding: ReportFinding | undefined;
  section.rows.forEach(([, name, baseline, current], row) => {
    if (!count(baseline) || !count(current) || baseline - current <= largestGap) return;
    largestGap = baseline - current;
    finding = {
      section: section.type, row,
      title: 'Mức hiện tại thấp hơn đầu vào',
      context: String(name),
      metrics: [{ label: section.columns[2], value: baseline }, { label: section.columns[3], value: current }],
      action: 'Đối chiếu số người có dữ liệu ở hai kỳ trước khi kết luận.',
    };
  });
  return finding;
}

export function getReportFindings(report: ReportDocument): ReportFinding[] {
  const sources = new Map(report.sections.map((section) => [section.type, section]));
  const courseSection = sources.get('courses');
  const statusSection = sources.get('status');
  const trendSection = sources.get('trend');
  const competencySection = sources.get('competency') ?? sources.get('radar');
  const course = courseSection && courses(courseSection);

  return [
    course || (statusSection && courseStatus(statusSection)),
    trendSection && trend(trendSection),
    competencySection && competency(competencySection),
  ].filter((finding): finding is ReportFinding => finding !== undefined);
}
