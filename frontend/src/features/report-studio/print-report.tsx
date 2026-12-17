import { renderToStaticMarkup } from 'react-dom/server';
import { printHtml } from '@/features/platform/circulars/print-html';
import { DocumentView } from './ReportDocumentView';
import styles from './report-document.css?raw';
import type { ReportDocument } from './report-document';

export function printReport(report: ReportDocument) {
  const markup = renderToStaticMarkup(
    <html lang="vi">
      <head><meta charSet="UTF-8" /><title>{report.title}</title><style>{styles}</style></head>
      <body><DocumentView report={report} printing /></body>
    </html>,
  );
  return printHtml(`<!doctype html>${markup}`);
}
