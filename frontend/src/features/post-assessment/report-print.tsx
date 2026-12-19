import { renderToStaticMarkup } from 'react-dom/server';
import { printHtml } from '@/lib/print-html';
import type { PostAssessmentReport } from '@/services/assessment-grading.service';
import { ReportDocument } from './components/ReportDocument';
import styles from './post-assessment-report.css?raw';

/** Prints the campaign report through a hidden frame (the browser's dialog saves it as PDF). */
export function printReport(report: PostAssessmentReport) {
  const markup = renderToStaticMarkup(
    <html lang="vi">
      <head>
        <meta charSet="UTF-8" />
        <title>{`Báo cáo – ${report.campaignName}`}</title>
        {/* Our own stylesheet, written as is (child selectors must not be escaped). */}
        <style dangerouslySetInnerHTML={{ __html: styles }} />
      </head>
      <body><ReportDocument report={report} /></body>
    </html>,
  );
  return printHtml(`<!doctype html>${markup}`);
}
