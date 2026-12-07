import type { Cell } from './report-document';

export type Point = [x: number, y: number];

export function trendStep(rows: Cell[][]) {
  return Math.ceil(Math.max(1, ...rows.flatMap((row) => [Number(row[1]), Number(row[2])])) / 3);
}

export function radarPoint(index: number, count: number, level: number, center: Point, step: number): Point {
  const angle = index * 2 * Math.PI / count - Math.PI / 2;
  return [center[0] + Math.cos(angle) * level * step, center[1] + Math.sin(angle) * level * step];
}

export function statusSegments(rows: Cell[][]) {
  const total = rows.reduce((sum, row) => sum + Number(row[1]), 0);
  let offset = 0;
  const segments = rows.map(([label, value]) => {
    const share = total ? Number(value) * 100 / total : 0;
    const start = offset;
    offset += share;
    return { label, value, start, share };
  });
  return { total, segments };
}
