/*
 * The AI's reading as pictures (pure, no React): the trend map — the 6 domains of Circular 02 as slices, as on the
 * course wheel, and three rings from the company at the centre outwards: act now, prepare, watch — and the action plan
 * in three lanes. Values an older server does not send are read the way the server fills them in.
 */
import type {
  NewsAiAction,
  NewsAiHorizon,
  NewsAiInsight,
  NewsAiSignal,
  NewsAiTrend,
  NewsAiWhen,
} from '@/services/digital-news.service';

export const HORIZONS: readonly NewsAiHorizon[] = ['NOW', 'NEXT', 'WATCH'];

export const HORIZON_LABELS: Record<NewsAiHorizon, string> = {
  NOW: 'Hành động ngay',
  NEXT: 'Chuẩn bị',
  WATCH: 'Theo dõi',
};

/** The ring's name on the map itself, where room is short. */
export const HORIZON_SHORT: Record<NewsAiHorizon, string> = { NOW: 'Ngay', NEXT: 'Chuẩn bị', WATCH: 'Theo dõi' };

export const HORIZON_HINTS: Record<NewsAiHorizon, string> = {
  NOW: 'cần làm ngay',
  NEXT: 'trong 3–6 tháng',
  WATCH: 'chưa cần làm',
};

export const WHENS: readonly NewsAiWhen[] = ['NOW', 'QUARTER', 'YEAR'];

export const WHEN_LABELS: Record<NewsAiWhen, string> = {
  NOW: 'Trong 30 ngày',
  QUARTER: 'Trong 3 tháng',
  YEAR: 'Trong năm',
};

export const IMPACT_LABELS: Record<1 | 2 | 3, string> = { 1: 'Tác động thấp', 2: 'Tác động vừa', 3: 'Tác động cao' };

export const impactOf = (trend: Pick<NewsAiTrend, 'impact'>): 1 | 2 | 3 =>
  trend.impact === 1 || trend.impact === 3 ? trend.impact : 2;

export const horizonOf = (trend: Pick<NewsAiTrend, 'horizon' | 'direction'>): NewsAiHorizon =>
  trend.horizon && HORIZONS.includes(trend.horizon) ? trend.horizon : trend.direction === 'FADING' ? 'WATCH' : 'NEXT';

/** The lane of an action: its own, else as soon as the most pressing trend it follows from. */
export function whenOf(action: Pick<NewsAiAction, 'when' | 'trends'>, trends: readonly NewsAiTrend[]): NewsAiWhen {
  if (action.when && WHENS.includes(action.when)) return action.when;
  const rings = action.trends.map((n) => trends[n - 1]).filter(Boolean).map(horizonOf);
  if (rings.includes('NOW')) return 'NOW';
  if (rings.includes('NEXT') || rings.length === 0) return 'QUARTER';
  return 'YEAR';
}

/** One mark of the map: a trend (filled, sized by its impact) or an early signal (hollow, on the watch ring). */
export interface MapMark {
  /** `t1`… for trends, `s1`… for signals: the selection key. */
  key: string;
  kind: 'trend' | 'signal';
  /** What the mark shows: "1", "S1". */
  label: string;
  title: string;
  /** The slice (domain 1–6) and the ring. */
  domain: number;
  horizon: NewsAiHorizon;
  impact: 1 | 2 | 3;
}

export const trendKey = (number: number) => `t${number}`;
export const signalKey = (number: number) => `s${number}`;

/** The marks of an analysis, trends first; one without a domain stays in the list only. */
export function mapMarks(insight: Pick<NewsAiInsight, 'trends' | 'signals'>): MapMark[] {
  const trends = insight.trends.map((trend, index): MapMark | null => {
    const domain = trend.domains.find(validDomain);
    return domain ? {
      key: trendKey(index + 1),
      kind: 'trend',
      label: String(index + 1),
      title: trend.title,
      domain,
      horizon: horizonOf(trend),
      impact: impactOf(trend),
    } : null;
  });
  const signals = insight.signals.map((signal: NewsAiSignal, index): MapMark | null => {
    const domain = (signal.domains ?? []).find(validDomain);
    return domain ? {
      key: signalKey(index + 1),
      kind: 'signal',
      label: `S${index + 1}`,
      title: signal.title,
      domain,
      horizon: 'WATCH',
      impact: 1,
    } : null;
  });
  return [...trends, ...signals].filter((mark): mark is MapMark => mark !== null);
}

const validDomain = (domain: number) => Number.isInteger(domain) && domain >= 1 && domain <= 6;

/* ── Geometry: angles in degrees, 0 = right, clockwise (SVG y grows downwards) ── */

/** Domain 1 at the top, then clockwise, 60° each — the same places as on the course wheel. */
export const domainMid = (domain: number) => -90 + (domain - 1) * 60;

/** The inner and outer radius of each ring, as a share of the map's radius; the centre (the company) is the hub. */
export const HUB = 0.16;
/** The act-now ring is the widest: it is the one the company reads first and where marks crowd near the centre. */
export const RING_BOUNDS: Record<NewsAiHorizon, readonly [number, number]> = {
  NOW: [HUB, 0.52],
  NEXT: [0.52, 0.78],
  WATCH: [0.78, 1],
};

/** A mark's radius in px at scale 1: bigger impact, bigger mark (the hit target is never under 26 px across). */
export const markRadius = (mark: Pick<MapMark, 'kind' | 'impact'>, scale = 1) =>
  (mark.kind === 'signal' ? 10 : 7 + 3 * mark.impact) * scale;

export interface PlacedMark {
  mark: MapMark;
  /** Centre, relative to the map's centre. */
  x: number;
  y: number;
  r: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Puts every mark in its cell (slice × ring) without overlap: marks sharing a cell spread over it, then a few rounds
 * push touching marks apart and keep each one inside its cell. Deterministic, so a re-render does not move them.
 */
export function placeMarks(marks: readonly MapMark[], radius: number, scale = 1): PlacedMark[] {
  const cells = new Map<string, MapMark[]>();
  for (const mark of marks) {
    const key = `${mark.domain}|${mark.horizon}`;
    cells.set(key, [...(cells.get(key) ?? []), mark]);
  }

  const polar = marks.map((mark) => {
    const group = cells.get(`${mark.domain}|${mark.horizon}`)!;
    const k = group.indexOf(mark);
    const [inner, outer] = RING_BOUNDS[mark.horizon];
    const band = (outer - inner) * radius;
    const mid = domainMid(mark.domain);
    const angle = mid - 30 + ((k + 1) * 60) / (group.length + 1);
    const lift = group.length > 2 ? (k % 2 === 0 ? -0.22 : 0.22) * band : 0;
    return { mark, r: markRadius(mark, scale), dist: (inner * radius + outer * radius) / 2 + lift, angle };
  });

  const toXY = (p: { dist: number; angle: number }) => ({ x: p.dist * Math.cos(rad(p.angle)), y: p.dist * Math.sin(rad(p.angle)) });

  /** Inside its slice (away from the dividers) and its ring (away from the circles), whatever was pushed. */
  const clamp = (p: (typeof polar)[number]) => {
    const [inner, outer] = RING_BOUNDS[p.mark.horizon];
    const lo = inner * radius + p.r + 2;
    const hi = outer * radius - p.r - 2;
    p.dist = lo <= hi ? Math.min(hi, Math.max(lo, p.dist)) : (inner * radius + outer * radius) / 2;
    const pad = (Math.asin(Math.min(1, (p.r + 3) / Math.max(1, p.dist))) * 180) / Math.PI;
    const mid = domainMid(p.mark.domain);
    p.angle = pad < 30 ? Math.min(mid + 30 - pad, Math.max(mid - 30 + pad, p.angle)) : mid;
  };

  polar.forEach(clamp);
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (let i = 0; i < polar.length; i++) {
      for (let j = i + 1; j < polar.length; j++) {
        const a = toXY(polar[i]);
        const b = toXY(polar[j]);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const overlap = polar[i].r + polar[j].r + 3 - dist;
        if (overlap <= 0) continue;
        moved = true;
        const ux = dx / dist;
        const uy = dy / dist;
        const push = overlap / 2;
        for (const [p, x, y] of [[polar[i], a.x - ux * push, a.y - uy * push], [polar[j], b.x + ux * push, b.y + uy * push]] as const) {
          p.dist = Math.hypot(x, y);
          p.angle = (Math.atan2(y, x) * 180) / Math.PI;
          // atan2 answers in (-180, 180]: bring it back next to the slice it belongs to.
          const mid = domainMid(p.mark.domain);
          while (p.angle < mid - 180) p.angle += 360;
          while (p.angle > mid + 180) p.angle -= 360;
          clamp(p);
        }
      }
    }
    if (!moved) break;
  }

  return polar.map((p) => ({ mark: p.mark, r: p.r, ...toXY(p) }));
}

/** An SVG path for the part of a ring between two angles (an annular sector). */
export function arcCell(inner: number, outer: number, from: number, to: number): string {
  const p = (r: number, a: number) => `${round(r * Math.cos(rad(a)))},${round(r * Math.sin(rad(a)))}`;
  const large = to - from > 180 ? 1 : 0;
  return inner <= 0
    ? `M0,0 L${p(outer, from)} A${round(outer)},${round(outer)} 0 ${large} 1 ${p(outer, to)} Z`
    : `M${p(inner, from)} L${p(outer, from)} A${round(outer)},${round(outer)} 0 ${large} 1 ${p(outer, to)} `
      + `L${p(inner, to)} A${round(inner)},${round(inner)} 0 ${large} 0 ${p(inner, from)} Z`;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** How many marks sit on each ring (trends and signals), for the legend. */
export function ringCounts(marks: readonly MapMark[]): Record<NewsAiHorizon, number> {
  const counts: Record<NewsAiHorizon, number> = { NOW: 0, NEXT: 0, WATCH: 0 };
  for (const mark of marks) counts[mark.horizon] += 1;
  return counts;
}

/** The actions of each lane, in the AI's order (most important first). */
export function actionLanes(insight: Pick<NewsAiInsight, 'actions' | 'trends'>): Record<NewsAiWhen, NewsAiAction[]> {
  const lanes: Record<NewsAiWhen, NewsAiAction[]> = { NOW: [], QUARTER: [], YEAR: [] };
  for (const action of insight.actions) lanes[whenOf(action, insight.trends)].push(action);
  return lanes;
}

/** What the map says, for screen readers: how many marks on each ring. */
export function mapSummary(marks: readonly MapMark[]): string {
  const counts = ringCounts(marks);
  const trends = marks.filter((mark) => mark.kind === 'trend').length;
  const signals = marks.length - trends;
  const parts = HORIZONS.filter((ring) => counts[ring] > 0)
    .map((ring) => `${counts[ring]} ở vòng ${HORIZON_LABELS[ring].toLocaleLowerCase('vi')}`);
  return `Bản đồ xu hướng: ${trends} xu hướng${signals > 0 ? ` và ${signals} tín hiệu sớm` : ''}; ${parts.join(', ')}.`;
}
