import { flushSync } from 'react-dom';
import type { DocumentSection } from './report-document';

export const SHEET_WIDTH = 720;
export const SHEET_HEIGHT = 1018;
export const SHEET_GAP = 62;
export const FRAME_MS = 1960;
export const HANDOFF_MS = 480;
export const WAVE_MS = 3770;
export const REVEAL_MS = 1050;
const MARGIN = 36;
const GUTTER = 22;
const CONTENT_WIDTH = SHEET_WIDTH - 2 * MARGIN;

export type Frame = { x: number; y: number; width: number; height: number };
export type DraftBlock = Frame & { section: DocumentSection; begin: number };
export type DraftWave = { blocks: DraftBlock[]; frame: Frame; page: number };

const blockHeights: Record<DocumentSection['type'], number> = {
  kpi: 132, trend: 234, radar: 246, status: 226, courses: 240, competency: 228, notes: 138,
};

export function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function transitionReportView(update: (native: boolean) => void, type: 'report-story' | 'report-reveal' = 'report-story') {
  if (prefersReducedMotion() || !window.document.startViewTransition ||
      !window.CSS?.supports(`selector(:active-view-transition-type(${type}))`)) {
    update(false);
    return;
  }
  const transition = window.document.startViewTransition({ types: [type], update: () => flushSync(() => update(true)) });
  void transition.ready.catch(() => undefined);
}

function groupSections(sections: DocumentSection[]): DocumentSection[][] {
  const groups: DocumentSection[][] = [];
  for (const section of sections) {
    const previous = groups[groups.length - 1];
    if (!section.newPage && section.width === 'half' && previous?.length === 1 && previous[0].width === 'half') {
      previous.push(section);
    } else {
      groups.push([section]);
    }
  }
  return groups;
}

export const coverFrame: Frame = { x: -16, y: -16, width: SHEET_WIDTH + 32, height: SHEET_HEIGHT + 32 };

export function draftLayout(sections: DocumentSection[]) {
  const pages = [{ y: 0, begins: 0 }];
  const waves: DraftWave[] = [];
  let pageRows = 0;
  let y = 125;

  for (const row of groupSections(sections)) {
    const height = Math.max(...row.map((section) => blockHeights[section.type]));
    if (pageRows && (row[0].newPage || y + height > SHEET_HEIGHT - 88)) {
      pages.push({ y: pages.length * (SHEET_HEIGHT + SHEET_GAP), begins: FRAME_MS + waves.length * WAVE_MS });
      pageRows = 0;
      y = 125;
    }
    const page = pages[pages.length - 1];
    if (pageRows % 2 === 0) {
      waves.push({
        blocks: [], page: pages.length - 1,
        frame: { x: MARGIN - 14, y: page.y + y - 28, width: CONTENT_WIDTH + 28, height: 0 },
      });
    }
    const wave = waves[waves.length - 1];
    const begins = FRAME_MS + (waves.length - 1) * WAVE_MS + HANDOFF_MS + (pageRows % 2) * 280;
    for (const [index, section] of row.entries()) {
      const width = section.width === 'half' ? (CONTENT_WIDTH - GUTTER) / 2 : CONTENT_WIDTH;
      wave.blocks.push({ section, x: MARGIN + index * (width + GUTTER), y: page.y + y, width, height, begin: begins });
    }
    wave.frame.height = page.y + y + height + 24 - wave.frame.y;
    pageRows++;
    y += height + GUTTER;
  }
  return { pages, waves, overview: { ...coverFrame, height: pages.length * (SHEET_HEIGHT + SHEET_GAP) - SHEET_GAP + 32 } };
}

export function frameTransform(frame: Frame) {
  const scale = Math.min(940 / frame.width, 630 / frame.height, 1.43);
  return `translate(${(1000 - frame.width * scale) / 2 - frame.x * scale}px, ${(680 - frame.height * scale) / 2 - frame.y * scale}px) scale(${scale})`;
}
