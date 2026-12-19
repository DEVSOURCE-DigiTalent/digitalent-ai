import type { PostAssessmentReport } from '@/services/assessment-grading.service';
import { ChangeChart, CriteriaChart, DomainLevelsChart, NeedsHelpList, ProgressChart, ScoreChart } from './ReportCharts';
import { filterSummary, formatShare, formatStamp, passShare } from '../lib/report';

/**
 * "In / lưu PDF" of the campaign report (spec §15): a first block with the campaign, the scope, the filters and the time,
 * then the same charts as the page (drawn without buttons) and the C5 list in full. Printed through a hidden frame, so
 * the browser's dialog saves it as PDF; the light colours are used whatever the page's theme.
 */
export function ReportDocument({ report }: { report: PostAssessmentReport }) {
  const share = passShare(report);
  return (
    <div className="pas-report pas-report--print">
      <header className="pas-print-head">
        <p>Báo cáo đánh giá sau học</p>
        <h1>{report.campaignName}</h1>
        <dl>
          <div><dt>Phạm vi</dt><dd>{report.scope}</dd></div>
          <div><dt>Bộ lọc</dt><dd>{filterSummary(report)}</dd></div>
          <div><dt>Ngưỡng đạt</dt><dd>{report.passPercent}%</dd></div>
          <div><dt>Ngày xuất</dt><dd>{formatStamp(report.generatedAt)} (giờ Việt Nam)</dd></div>
        </dl>
        <p className="pas-rfigures">
          <span><strong>{report.assigned}</strong> bài đã giao</span>
          <span><strong>{report.submitted}</strong> đã nộp</span>
          <span><strong>{report.withResult}</strong> có kết quả</span>
          <span><strong>{report.passed}</strong> đạt{share != null && ` (${formatShare(share)})`}</span>
          {report.averageScore != null && <span><strong>{formatShare(report.averageScore)}</strong> điểm trung bình</span>}
        </p>
      </header>
      <div className="pas-rgrid">
        <ProgressChart report={report} printing />
        <DomainLevelsChart report={report} printing />
        <ScoreChart report={report} printing />
        <CriteriaChart report={report} printing />
        <ChangeChart report={report} printing />
        <NeedsHelpList report={report} printing />
      </div>
    </div>
  );
}
