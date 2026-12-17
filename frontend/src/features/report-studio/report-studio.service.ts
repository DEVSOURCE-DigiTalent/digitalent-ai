import apiClient from '@/services/api-client';
import type { CourseProgress, LearningActivity } from '@/services/analytics.service';
import type { WorkforceDevelopment } from '@/services/workforce.service';
import type { ApiResponse } from '@/types/api';
import type { ReportDefinition, Source } from './report-definition';
import type { ReportData, ReportDocument } from './report-document';

async function unwrap<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  const { data } = await request;
  if (data.data == null) throw new Error('Nguồn dữ liệu không có kết quả.');
  return data.data;
}

type ScopedReportData<T> = { departmentId: string; data: T };

async function scoped<T>(request: Promise<{ data: ApiResponse<ScopedReportData<T>> }>, departmentId: string): Promise<T> {
  const result = await unwrap(request);
  if (result.departmentId !== departmentId) throw new Error('Máy chủ chưa xác nhận phạm vi phòng ban của báo cáo.');
  return result.data;
}

export async function loadSource(
  source: Source, definition: ReportDefinition, departmentId: string, signal: AbortSignal,
): Promise<ReportData> {
  const url = `/report-studio/departments/${encodeURIComponent(departmentId)}`;
  switch (source) {
    case 'activity': return {
      activity: await scoped(apiClient.get<ApiResponse<ScopedReportData<LearningActivity>>>(`${url}/learning-activity`, {
        params: { weeks: definition.weeks }, signal,
      }), departmentId),
    };
    case 'courses': return {
      courses: await scoped(apiClient.get<ApiResponse<ScopedReportData<CourseProgress>>>(`${url}/course-progress`, { signal }), departmentId),
    };
    case 'competency': return {
      competency: await scoped(apiClient.get<ApiResponse<ScopedReportData<WorkforceDevelopment>>>(`${url}/competency`, { signal }), departmentId),
    };
  }
}

export async function exportReport(report: ReportDocument, format: 'pdf' | 'xlsx', signal: AbortSignal) {
  const response = await apiClient.post<Blob>('/report-studio/exports', {
    departmentId: report.departmentId,
    title: report.title,
    generatedAt: report.generatedAt,
    format,
    sheets: format === 'xlsx' ? report.sections.map((section) => ({
      name: section.title, columns: section.columns, rows: section.rows,
      kind: section.type, caption: section.caption,
    })) : [],
  }, { responseType: 'blob', signal });
  signal.throwIfAborted();
  if (format === 'pdf') {
    const { printReport } = await import('./print-report');
    signal.throwIfAborted();
    await printReport(report);
    return;
  }
  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'digitalent-report.xlsx';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function requestInsight(departmentId: string, facts: Record<string, number>, signal: AbortSignal) {
  return unwrap(apiClient.post<ApiResponse<string>>('/report-studio/insights', { departmentId, facts }, { signal }));
}
