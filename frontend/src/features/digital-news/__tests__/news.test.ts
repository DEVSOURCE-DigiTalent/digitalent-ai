import { describe, expect, it } from 'vitest';
import { ROLES } from '@/lib/roles';
import type { NewsArticle, NewsStory, NewsTopic } from '@/services/digital-news.service';
import {
  changeOf,
  changeText,
  comparisonFrom,
  coverageKinds,
  dayName,
  dayTick,
  domainLink,
  loadSaved,
  mirrorRows,
  mirrorSignals,
  percent,
  risingTopics,
  safeUrl,
  shortDate,
  storyArticles,
  toggleSaved,
  topTopics,
} from '../lib/news';

const topic = (code: string, extra: Partial<NewsTopic> = {}): NewsTopic => ({
  code, label: code, domain: 6, count: 0, previous: 0, domestic: 0, international: 0,
  domesticShare: 0, internationalShare: 0, signal: null, trend: 'STEADY', ...extra,
});

const article = (id: string, extra: Partial<NewsArticle> = {}): NewsArticle => ({
  id, title: `Tin ${id}`, url: `https://example.org/${id}`, publishedAt: '2026-12-04T03:00:00Z',
  source: { id: `s-${id}`, code: id, name: `Nguồn ${id}`, kind: 'PRESS', region: 'VN', language: 'vi' },
  domains: [6], topics: [], isPolicy: false, documentRefs: [], storyId: id, storySourceCount: 1, alsoReportedBy: [],
  ...extra,
});

describe('digital news helpers', () => {
  it('says how the window compares with the one before', () => {
    expect(changeOf(12, 0)).toEqual({ kind: 'new' });
    expect(changeOf(0, 0)).toEqual({ kind: 'flat' });
    expect(changeOf(102, 100)).toEqual({ kind: 'flat' });
    expect(changeOf(150, 100)).toEqual({ kind: 'up', percent: 50 });
    expect(changeText(changeOf(40, 100), 7)).toBe('▼ 60% so với 7 ngày trước');
  });

  it('compares with the window before only once it was read', () => {
    // Read since 5 Dec: a week compares from 18 Dec (2 weeks less the server's day of slack), a month from 2 Feb.
    expect(comparisonFrom({ collectingSince: '2026-12-05T02:00:00Z', comparisonReady: false, days: 7 }))
      .toBe('2026-12-18T02:00:00.000Z');
    expect(shortDate(comparisonFrom({ collectingSince: '2026-12-05T02:00:00Z', comparisonReady: false, days: 30 })!))
      .toBe('02/02');
    expect(comparisonFrom({ collectingSince: '2026-10-01T00:00:00Z', comparisonReady: true, days: 7 })).toBeNull();
    // An older server without the fields compares as before.
    expect(comparisonFrom({ days: 7 })).toBeNull();
  });

  it('lists the topics talked about most when there is nothing to compare with', () => {
    const { rows, scale } = topTopics([topic('a', { count: 2 }), topic('b', { count: 7 }), topic('c')]);
    expect(rows.map((row) => row.code)).toEqual(['b', 'a']);
    expect(scale).toBe(7);
  });

  it('leads each role to its own next step from a domain', () => {
    expect(domainLink(ROLES.OWNER, 6)?.to).toBe('/enterprise/courses?focus=M6-F');
    expect(domainLink(ROLES.RND, 2)?.to).toBe('/enterprise/rnd/courses?course=M2-F');
    expect(domainLink(ROLES.EMPLOYEE, 4)?.to).toBe('/enterprise/me/path');
    expect(domainLink(ROLES.MANAGER, 4)?.to).toBe('/enterprise/me/path');
    expect(domainLink(undefined, 1)).toBeNull();
  });

  it('puts the most talked-about topics face to face on one scale', () => {
    const { rows, scale } = mirrorRows([
      topic('A', { count: 3, domesticShare: 0.1, internationalShare: 0.05 }),
      topic('B', { count: 9, domesticShare: 0.2, internationalShare: 0.4 }),
      topic('C', { count: 0 }),
    ]);
    expect(rows.map((row) => row.code)).toEqual(['B', 'A']);
    expect(scale).toBe(0.4);
  });

  it('names the widest gaps first on each side', () => {
    const { early, local } = mirrorSignals([
      topic('small', { signal: 'EARLY_SIGNAL', domesticShare: 0.05, internationalShare: 0.12 }),
      topic('wide', { signal: 'EARLY_SIGNAL', domesticShare: 0.02, internationalShare: 0.3 }),
      topic('home', { signal: 'LOCAL_FOCUS', domesticShare: 0.3, internationalShare: 0.05 }),
      topic('both', { signal: 'SHARED', domesticShare: 0.2, internationalShare: 0.2 }),
    ]);
    expect(early.map((t) => t.code)).toEqual(['wide', 'small']);
    expect(local.map((t) => t.code)).toEqual(['home']);
  });

  it('ranks rising topics by how much they grew', () => {
    const { rows, scale } = risingTopics([
      topic('steady', { count: 9, previous: 8 }),
      topic('new', { count: 4, previous: 0, trend: 'NEW' }),
      topic('up', { count: 12, previous: 3, trend: 'RISING' }),
    ]);
    expect(rows.map((row) => row.code)).toEqual(['up', 'new']);
    expect(scale).toBe(12);
  });

  it('lists a story once per source, the most official first', () => {
    const press = article('p', { publishedAt: '2026-12-03T01:00:00Z' });
    const gov = article('g', { source: { ...press.source, id: 's-g', name: 'Báo Chính phủ', kind: 'GOVERNMENT' } });
    const again = article('p2', { source: press.source });
    const story: NewsStory = {
      id: 'st', title: 'x', leadArticleId: 'g', articleIds: ['p', 'g', 'p2'], sourceCount: 2, domesticSources: 2,
      internationalSources: 0, kinds: { PRESS: 1, GOVERNMENT: 1 }, domains: [6], topics: [], firstSeen: '', lastSeen: '',
    };
    const byId = new Map([press, gov, again].map((a) => [a.id, a]));

    expect(storyArticles(story, byId).map((a) => a.id)).toEqual(['g', 'p']);
    expect(coverageKinds(story)).toEqual([{ kind: 'GOVERNMENT', count: 1 }, { kind: 'PRESS', count: 1 }]);
  });

  it('writes days the way the chart and its table read them', () => {
    expect(dayTick('2026-12-03', 7)).toBe('T5');
    expect(dayTick('2026-12-06', 7)).toBe('CN');
    expect(dayTick('2026-12-03', 30)).toBe('03/12');
    expect(dayName('2026-12-05')).toBe('Thứ Bảy 05/12');
    // Vietnam time: 20:00 UTC on 4 Dec is already 5 Dec.
    expect(shortDate('2026-12-04T20:00:00Z')).toBe('05/12');
    expect(percent(0.004)).toBe('<1%');
    expect(percent(0.256)).toBe('26%');
  });

  it('only links to http(s) pages', () => {
    expect(safeUrl('https://mst.gov.vn/a')).toBe('https://mst.gov.vn/a');
    expect(safeUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeUrl(null)).toBeUndefined();
  });

  it('keeps read-later articles newest first, drops a second press and bad entries', () => {
    const now = new Date('2026-12-05T02:00:00Z');
    const one = toggleSaved([], article('a'), now);
    const two = toggleSaved(one, article('b'), now);
    expect(two.map((item) => item.id)).toEqual(['b', 'a']);
    expect(toggleSaved(two, article('a'), now).map((item) => item.id)).toEqual(['b']);

    const storage = {
      getItem: () => JSON.stringify([...two, { id: 'x', title: 'bad', url: 'javascript:void(0)' }, 'junk']),
    };
    expect(loadSaved('u1', storage).map((item) => item.id)).toEqual(['b', 'a']);
    expect(loadSaved('u1', { getItem: () => '{oops' })).toEqual([]);
  });
});
