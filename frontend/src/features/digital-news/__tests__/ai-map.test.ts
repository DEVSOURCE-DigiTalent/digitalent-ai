import { describe, expect, it } from 'vitest';
import type { NewsAiInsight, NewsAiTrend } from '@/services/digital-news.service';
import {
  actionLanes,
  domainMid,
  horizonOf,
  impactOf,
  mapMarks,
  mapSummary,
  placeMarks,
  RING_BOUNDS,
  whenOf,
  type MapMark,
} from '../lib/ai-map';

const trend = (over: Partial<NewsAiTrend> = {}): NewsAiTrend => ({
  title: 'Xu hướng',
  direction: 'RISING',
  explanation: '',
  implication: '',
  domains: [6],
  topics: [],
  evidence: [],
  sources: 1,
  domestic: 1,
  international: 0,
  ...over,
});

const mark = (key: string, domain: number, horizon: MapMark['horizon'], over: Partial<MapMark> = {}): MapMark => ({
  key, kind: 'trend', label: key, title: key, domain, horizon, impact: 3, ...over,
});

describe('reading what an older server leaves out', () => {
  it('a missing impact is a middle one, a missing ring follows the direction', () => {
    expect(impactOf(trend())).toBe(2);
    expect(impactOf(trend({ impact: 3 }))).toBe(3);
    expect(horizonOf(trend({ direction: 'FADING' }))).toBe('WATCH');
    expect(horizonOf(trend({ direction: 'NEW' }))).toBe('NEXT');
    expect(horizonOf(trend({ direction: 'FADING', horizon: 'NOW' }))).toBe('NOW');
  });

  it('an action without its lane goes as soon as the most pressing trend it follows from', () => {
    const trends = [trend({ horizon: 'WATCH' }), trend({ horizon: 'NEXT' }), trend({ horizon: 'NOW' })];
    expect(whenOf({ when: 'YEAR', trends: [3] }, trends)).toBe('YEAR');
    expect(whenOf({ trends: [1, 3] }, trends)).toBe('NOW');
    expect(whenOf({ trends: [1, 2] }, trends)).toBe('QUARTER');
    expect(whenOf({ trends: [1] }, trends)).toBe('YEAR');
    expect(whenOf({ trends: [] }, trends)).toBe('QUARTER');
  });
});

describe('mapMarks', () => {
  it('draws each trend and signal in its first valid domain, and leaves out one without a domain', () => {
    const insight: Pick<NewsAiInsight, 'trends' | 'signals'> = {
      trends: [
        trend({ title: 'A', domains: [0, 4], impact: 3, horizon: 'NOW' }),
        trend({ title: 'B', domains: [] }),
        trend({ title: 'C', domains: [2], direction: 'FADING' }),
      ],
      signals: [
        { title: 'S', explanation: '', domains: [5], evidence: [] },
        { title: 'Old', explanation: '', evidence: [] },
      ],
    };
    const marks = mapMarks(insight);
    expect(marks.map((m) => [m.key, m.label, m.domain, m.horizon, m.impact, m.kind])).toEqual([
      ['t1', '1', 4, 'NOW', 3, 'trend'],
      ['t3', '3', 2, 'WATCH', 2, 'trend'],
      ['s1', 'S1', 5, 'WATCH', 1, 'signal'],
    ]);
    expect(mapSummary(marks)).toBe('Bản đồ xu hướng: 2 xu hướng và 1 tín hiệu sớm; 1 ở vòng hành động ngay, 2 ở vòng theo dõi.');
  });
});

describe('placeMarks', () => {
  const marks = [
    mark('a', 1, 'NOW'), mark('b', 1, 'NOW', { impact: 2 }), mark('c', 1, 'NOW', { impact: 1 }),
    mark('d', 1, 'NEXT'), mark('e', 1, 'NEXT', { impact: 1 }),
    mark('s1', 1, 'WATCH', { kind: 'signal', impact: 1 }), mark('s2', 1, 'WATCH', { kind: 'signal', impact: 1 }),
    mark('f', 2, 'NOW'), mark('g', 6, 'NOW'),
  ];

  it.each([180, 127])('keeps marks apart and each one in its own cell (radius %i)', (radius) => {
    const scale = Math.max(0.8, Math.min(1.1, radius / 180));
    const placed = placeMarks(marks, radius, scale);
    expect(placed).toHaveLength(marks.length);

    for (const { mark: m, x, y, r } of placed) {
      const dist = Math.hypot(x, y);
      const [inner, outer] = RING_BOUNDS[m.horizon];
      expect(dist - r).toBeGreaterThanOrEqual(inner * radius - 0.5);
      expect(dist + r).toBeLessThanOrEqual(outer * radius + 0.5);
      const angle = (Math.atan2(y, x) * 180) / Math.PI;
      const off = ((angle - domainMid(m.domain) + 540) % 360) - 180;
      expect(Math.abs(off)).toBeLessThanOrEqual(30);
    }
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i];
        const b = placed[j];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r);
      }
    }
  });

  it('puts a mark in the same place every time', () => {
    expect(placeMarks(marks, 180)).toEqual(placeMarks(marks, 180));
  });
});

describe('actionLanes', () => {
  it('sorts the actions into the three lanes, keeping the AI\'s order', () => {
    const trends = [trend({ horizon: 'NOW' }), trend({ horizon: 'WATCH' })];
    const lanes = actionLanes({
      trends,
      actions: [
        { title: 'x', detail: '', domain: 1, trends: [2] },
        { title: 'y', detail: '', domain: 1, trends: [1] },
        { title: 'z', detail: '', domain: 1, trends: [2], when: 'NOW' },
      ],
    });
    expect(Object.fromEntries(Object.entries(lanes).map(([lane, items]) => [lane, items.map((a) => a.title)])))
      .toEqual({ NOW: ['y', 'z'], QUARTER: [], YEAR: ['x'] });
  });
});
