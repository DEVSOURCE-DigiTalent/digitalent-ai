import { describe, expect, it } from 'vitest';

/**
 * Every place that writes a string into the page as HTML must pass it through `sanitizeHtml`, unless the string is
 * built by our own code (listed below with the reason). A new raw sink fails this test until it is cleaned or listed.
 */
const SOURCES = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const SINK = /dangerouslySetInnerHTML\s*=\s*\{\{\s*__html:\s*([^}]*)\}\}|\.innerHTML\s*=\s*([^;\n]*)|\.insertAdjacentHTML\(|document\.write\(|\.outerHTML\s*=/g;

/** file -> reason it may write HTML that is not user text */
const OWN_MARKUP: Record<string, string> = {
  '/src/features/learner/components/CertificateDocument.tsx': 'SVG of the QR code drawn by the qrcode library',
  '/src/features/post-assessment/report-print.tsx': 'our own report stylesheet (a ?raw import of post-assessment-report.css), no user text',
};

describe('raw HTML sinks', () => {
  it('only write sanitized strings', () => {
    const offenders: string[] = [];
    for (const [file, source] of Object.entries(SOURCES)) {
      if (file.includes('__tests__') || /\.test\.tsx?$/.test(file) || OWN_MARKUP[file]) continue;
      for (const match of source.matchAll(SINK)) {
        const value = (match[1] ?? match[2] ?? '').trim();
        const isClear = value === "''" || value === '""' || value === '';
        if (!isClear && !value.startsWith('sanitizeHtml(')) offenders.push(`${file}: ${match[0].slice(0, 90)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('knows about the five builder sinks (the scan is not blind)', () => {
    const wrapped = Object.entries(SOURCES).filter(([file, source]) => !file.includes('__tests__') && /sanitizeHtml\(/.test(source) && new RegExp(SINK.source).test(source));
    expect(wrapped.map(([file]) => file.split('/').pop()).sort()).toEqual(
      ['BlockCard.tsx', 'FinalEditor.tsx', 'LearnerPreview.tsx', 'ModuleAiPanel.tsx', 'SuggestionBoard.tsx'],
    );
  });
});
