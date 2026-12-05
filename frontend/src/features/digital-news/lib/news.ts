import { BrainCircuit, Database, Lightbulb, MessagesSquare, PenTool, ShieldCheck, type LucideIcon } from 'lucide-react';
import { ROLES, type Role } from '@/lib/roles';
import type {
  NewsArticle,
  NewsKind,
  NewsRegion,
  NewsSourceHealth,
  NewsStory,
  NewsTopic,
} from '@/services/digital-news.service';

/** The 6 domains of Circular 02/2025, in the colours and icons of the course wheel (OW-23) and OW-21. */
export interface NewsDomainMeta {
  number: number;
  short: string;
  icon: LucideIcon;
  from: string;
  to: string;
}

export const NEWS_DOMAINS: readonly NewsDomainMeta[] = [
  { number: 1, short: 'Khai thác dữ liệu', icon: Database, from: '#5fd8cb', to: '#1f97c4' },
  { number: 2, short: 'Giao tiếp & hợp tác', icon: MessagesSquare, from: '#8fb6fb', to: '#4766e0' },
  { number: 3, short: 'Sáng tạo nội dung', icon: PenTool, from: '#ee9cf7', to: '#8d5cf6' },
  { number: 4, short: 'An toàn số', icon: ShieldCheck, from: '#6fdea4', to: '#11a07a' },
  { number: 5, short: 'Giải quyết vấn đề', icon: Lightbulb, from: '#fdb27a', to: '#e5603f' },
  { number: 6, short: 'Trí tuệ nhân tạo', icon: BrainCircuit, from: '#b6a6fb', to: '#6552e6' },
];

export const domainMeta = (number: number): NewsDomainMeta | undefined => NEWS_DOMAINS[number - 1];

export const KIND_LABELS: Record<NewsKind, string> = {
  GOVERNMENT: 'Cơ quan chính phủ',
  ORGANIZATION: 'Tổ chức quốc tế',
  PRESS: 'Báo chí',
  RESEARCH: 'Tạp chí khoa học',
  INDUSTRY: 'Phòng nghiên cứu công nghệ',
};

/** Kinds in the order a story's coverage lists them: the most official first. */
export const KIND_ORDER: readonly NewsKind[] = ['GOVERNMENT', 'ORGANIZATION', 'PRESS', 'RESEARCH', 'INDUSTRY'];

export const REGION_LABELS: Record<NewsRegion, string> = { VN: 'Trong nước', INTL: 'Quốc tế' };

export const HEALTH_LABELS: Record<NewsSourceHealth, string> = {
  OK: 'Đọc tốt',
  FAILING: 'Đang lỗi',
  WAITING: 'Chưa đọc',
};

/** Only http(s) links are rendered: an article link always leaves for the source's own site. */
export const safeUrl = (url: string | null | undefined): string | undefined =>
  url && /^https?:\/\//i.test(url) ? url : undefined;

export type Change =
  | { kind: 'new' }
  | { kind: 'flat' }
  | { kind: 'up' | 'down'; percent: number };

/** The change from the window before: "Mới" when there was nothing, ±n % otherwise (under 5 % = steady). */
export function changeOf(count: number, previous: number): Change {
  if (previous === 0) return count > 0 ? { kind: 'new' } : { kind: 'flat' };
  const percent = Math.round(((count - previous) / previous) * 100);
  if (Math.abs(percent) < 5) return { kind: 'flat' };
  return { kind: percent > 0 ? 'up' : 'down', percent: Math.abs(percent) };
}

export function changeText(change: Change, days: number): string {
  if (change.kind === 'new') return `Mới so với ${days} ngày trước`;
  if (change.kind === 'flat') return `Như ${days} ngày trước`;
  return `${change.kind === 'up' ? '▲' : '▼'} ${change.percent}% so với ${days} ngày trước`;
}

/** Where a domain's news leads, by who reads it: the course to buy (owner), to customise (R&D), or one's own path. */
export function domainLink(role: Role | undefined, domain: number): { to: string; label: string } | null {
  const code = `M${domain}-F`;
  if (role === ROLES.OWNER) return { to: `/enterprise/courses?focus=${code}`, label: 'Khóa học lĩnh vực này' };
  if (role === ROLES.RND) return { to: `/enterprise/rnd/courses?course=${code}`, label: 'Cập nhật nội dung khóa học' };
  if (role === ROLES.MANAGER || role === ROLES.EMPLOYEE) return { to: '/enterprise/me/path', label: 'Lộ trình của tôi' };
  return null;
}

/** Topics talked about in the window, most first, for the Vietnam ↔ world mirror. */
export function mirrorRows(topics: readonly NewsTopic[], limit = 10) {
  const rows = topics
    .filter((topic) => topic.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi'))
    .slice(0, limit);
  const scale = Math.max(0.0001, ...rows.flatMap((row) => [row.domesticShare, row.internationalShare]));
  return { rows, scale };
}

/** "Thế giới đi trước" and "Đặc thù trong nước": the topics one side talks about clearly more, widest gap first. */
export function mirrorSignals(topics: readonly NewsTopic[], limit = 2) {
  const gap = (topic: NewsTopic) => topic.internationalShare - topic.domesticShare;
  return {
    early: topics.filter((t) => t.signal === 'EARLY_SIGNAL').sort((a, b) => gap(b) - gap(a)).slice(0, limit),
    local: topics.filter((t) => t.signal === 'LOCAL_FOCUS').sort((a, b) => gap(a) - gap(b)).slice(0, limit),
  };
}

/** Topics up on the window before (new or ×1.5), largest rise first. */
export function risingTopics(topics: readonly NewsTopic[], limit = 5) {
  const rows = topics
    .filter((topic) => topic.trend === 'NEW' || topic.trend === 'RISING')
    .sort((a, b) => (b.count - b.previous) - (a.count - a.previous) || b.count - a.count)
    .slice(0, limit);
  const scale = Math.max(1, ...rows.flatMap((row) => [row.count, row.previous]));
  return { rows, scale };
}

/** The topics talked about most in the window, for when there is nothing yet to compare with. */
export function topTopics(topics: readonly NewsTopic[], limit = 5) {
  const rows = topics
    .filter((topic) => topic.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi'))
    .slice(0, limit);
  return { rows, scale: Math.max(1, ...rows.map((row) => row.count)) };
}

export const percent = (share: number) => {
  const value = share * 100;
  if (value > 0 && value < 1) return '<1%';
  return `${Math.round(value)}%`;
};

/** A story's sources by kind, most official first: "1 cơ quan chính phủ · 2 báo chí". */
export function coverageKinds(story: Pick<NewsStory, 'kinds'>): { kind: NewsKind; count: number }[] {
  return KIND_ORDER.filter((kind) => (story.kinds[kind] ?? 0) > 0).map((kind) => ({ kind, count: story.kinds[kind] ?? 0 }));
}

/** The articles of a story, one per source, the most official source first, then the earliest. */
export function storyArticles(story: NewsStory, byId: ReadonlyMap<string, NewsArticle>): NewsArticle[] {
  const seen = new Set<string>();
  return story.articleIds
    .map((id) => byId.get(id))
    .filter((article): article is NewsArticle => Boolean(article))
    .sort((a, b) =>
      KIND_ORDER.indexOf(a.source.kind) - KIND_ORDER.indexOf(b.source.kind)
      || a.publishedAt.localeCompare(b.publishedAt))
    .filter((article) => (seen.has(article.source.id) ? false : (seen.add(article.source.id), true)));
}

const VN_TIME = 'Asia/Ho_Chi_Minh';

/** "Thứ Bảy, 5 tháng 12, 2026" (Vietnam time, as the news days are counted). */
export const editionDate = (date: Date, locale = 'vi-VN') =>
  new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: VN_TIME }).format(date);

/** "10:32" Vietnam time. */
export const clockTime = (iso: string, locale = 'vi-VN') =>
  new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: VN_TIME }).format(new Date(iso));

/** "05/12" Vietnam time (built from the parts: vi-VN alone writes "05-12" on some engines). */
export function shortDate(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', timeZone: VN_TIME }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}`;
}

/**
 * The day the page can compare a window with the one before: once the sources were read since the start of the
 * window before (with the server's day of slack) — null when it already can, or nothing was read yet.
 */
export function comparisonFrom(overview: { collectingSince?: string | null; comparisonReady?: boolean; days: number }): string | null {
  if (overview.comparisonReady !== false || !overview.collectingSince) return null;
  const since = new Date(overview.collectingSince).getTime();
  return new Date(since + (2 * overview.days - 1) * 86_400_000).toISOString();
}

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/** A day of the rhythm chart (yyyy-MM-dd): "T5" on a week, "03/12" on a month. */
export function dayTick(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  if (days <= 7) return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

/** "Thứ Năm 03/12" for the tooltip and the table. */
export function dayName(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const name = weekday === 0 ? 'Chủ nhật' : `Thứ ${['', 'Hai', 'Ba', 'Tư', 'Năm', 'Sáu', 'Bảy'][weekday]}`;
  return `${name} ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

/** An even top so the middle tick is a whole number: 3 → 4, 7 → 8, 13 → 14. */
export const niceMax = (value: number) => (value <= 4 ? 4 : Math.ceil(value / 2) * 2);

/* ── The news list's filter, set by its own controls and by every section of the page ── */

export interface FeedFilter {
  domain?: number;
  topic?: string;
  region?: NewsRegion;
  kind?: NewsKind;
  /** One source (picked in the search box). */
  source?: { id: string; name: string };
  /** The articles of one story, every source (not collapsed). */
  story?: { id: string; title: string };
  policyOnly: boolean;
  /** The user's "Đọc sau" list instead of the news. */
  saved: boolean;
  search: string;
}

export const EMPTY_FILTER: FeedFilter = { policyOnly: false, saved: false, search: '' };

/* ── Đọc sau: kept in this browser only, per user ── */

export interface SavedNews {
  id: string;
  title: string;
  url: string;
  sourceName: string;
  region: NewsRegion;
  publishedAt: string;
  savedAt: string;
}

const SAVED_LIMIT = 60;
export const savedKey = (userId: string | undefined) => `dt-news-saved:${userId ?? 'anon'}`;

export function loadSaved(userId: string | undefined, storage: Pick<Storage, 'getItem'> = localStorage): SavedNews[] {
  try {
    const raw = storage.getItem(savedKey(userId));
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list)
      ? list.filter((item): item is SavedNews =>
        Boolean(item) && typeof item.id === 'string' && typeof item.title === 'string' && Boolean(safeUrl(item.url)))
      : [];
  } catch {
    return [];
  }
}

/** Adds the article first, or takes it away when it is already kept; at most 60 are kept. */
export function toggleSaved(list: readonly SavedNews[], article: NewsArticle, now: Date): SavedNews[] {
  if (list.some((item) => item.id === article.id)) return list.filter((item) => item.id !== article.id);
  const entry: SavedNews = {
    id: article.id,
    title: article.title,
    url: article.url,
    sourceName: article.source.name,
    region: article.source.region,
    publishedAt: article.publishedAt,
    savedAt: now.toISOString(),
  };
  return [entry, ...list].slice(0, SAVED_LIMIT);
}
