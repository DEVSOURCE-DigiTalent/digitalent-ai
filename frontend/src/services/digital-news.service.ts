import apiClient from './api-client';
import type { ApiResponse, PagedList } from '@/types/api';

/**
 * Bản tin năng lực số & AI (`/digital-news`): news the backend reads from official RSS / Atom feeds in Vietnam and abroad
 * every 2 hours, sorted by rules into the 6 domains of Circular 02/2025. Only titles, summaries and links are stored;
 * the full articles stay on the sources' sites.
 */
export type NewsKind = 'GOVERNMENT' | 'ORGANIZATION' | 'PRESS' | 'RESEARCH' | 'INDUSTRY';
export type NewsRegion = 'VN' | 'INTL';
/** EARLY_SIGNAL = talked about abroad clearly more than in Vietnam; LOCAL_FOCUS = the other way round. */
export type NewsSignal = 'EARLY_SIGNAL' | 'LOCAL_FOCUS' | 'SHARED';
export type NewsTrend = 'NEW' | 'RISING' | 'STEADY' | 'FADING';
export type NewsSourceHealth = 'OK' | 'FAILING' | 'WAITING';

export interface NewsSourceRef {
  id: string;
  code: string;
  name: string;
  kind: NewsKind;
  region: NewsRegion;
  language: 'vi' | 'en';
}

/** Another source that told the same story. */
export interface NewsCoverage {
  articleId: string;
  sourceName: string;
  kind: NewsKind;
  region: NewsRegion;
  url: string;
  publishedAt: string;
}

export interface NewsArticle {
  id: string;
  title: string;
  summary?: string | null;
  url: string;
  imageUrl?: string | null;
  publishedAt: string;
  source: NewsSourceRef;
  /** Circular 02 domains 1–6. */
  domains: number[];
  /** Topic codes (labels in the overview's `topics`). */
  topics: string[];
  isPolicy: boolean;
  /** Document numbers named in the title: "02/2025/TT-BGDĐT", "EU AI Act"… */
  documentRefs: string[];
  storyId: string;
  /** Sources that told this story (1 = only this one). */
  storySourceCount: number;
  alsoReportedBy: NewsCoverage[];
}

export interface NewsTotals {
  articles: number;
  /** Articles of the window before (same length), for the change. */
  previousArticles: number;
  domestic: number;
  international: number;
  policies: number;
  /** Stories told by two sources or more. */
  sharedStories: number;
  activeSources: number;
  domesticSources: number;
  internationalSources: number;
}

export interface NewsDay {
  /** yyyy-MM-dd, Vietnam time. */
  date: string;
  domestic: number;
  international: number;
}

export interface NewsDomain {
  number: number;
  name: string;
  count: number;
  previous: number;
  domestic: number;
  international: number;
  topTopics: string[];
  leadArticleId?: string | null;
}

export interface NewsTopic {
  code: string;
  label: string;
  domain: number;
  count: number;
  previous: number;
  domestic: number;
  international: number;
  /** Share of the domestic articles that have a topic. */
  domesticShare: number;
  internationalShare: number;
  signal?: NewsSignal | null;
  trend: NewsTrend;
}

export interface NewsStory {
  id: string;
  title: string;
  leadArticleId: string;
  articleIds: string[];
  sourceCount: number;
  domesticSources: number;
  internationalSources: number;
  /** Sources per kind. */
  kinds: Partial<Record<NewsKind, number>>;
  domains: number[];
  topics: string[];
  firstSeen: string;
  lastSeen: string;
}

export interface NewsSource {
  id: string;
  code: string;
  name: string;
  publisher: string;
  kind: NewsKind;
  region: NewsRegion;
  language: 'vi' | 'en';
  homeUrl: string;
  health: NewsSourceHealth;
  lastSuccessAt?: string | null;
  latestArticleAt?: string | null;
  /** Articles kept in the window. */
  articles: number;
}

export interface DigitalNewsOverview {
  generatedAt: string;
  lastRefreshAt?: string | null;
  refreshMinutes: number;
  days: number;
  /** When the first article was read (null = nothing read yet). */
  collectingSince?: string | null;
  /**
   * True once the sources were also read during the window before: only then do `previous` counts and topic trends
   * compare anything (until then every trend is STEADY).
   */
  comparisonReady?: boolean;
  totals: NewsTotals;
  daily: NewsDay[];
  domains: NewsDomain[];
  topics: NewsTopic[];
  stories: NewsStory[];
  policyArticleIds: string[];
  sources: NewsSource[];
  /** Every article the stories, domains and policies point to. */
  articles: NewsArticle[];
}

export interface NewsArticleFilter {
  pageIndex?: number;
  pageSize?: number;
  days?: number;
  domain?: number;
  topic?: string;
  region?: NewsRegion;
  kind?: NewsKind;
  sourceId?: string;
  storyId?: string;
  policyOnly?: boolean;
  search?: string;
  /** One card per story (default); false lists every article. */
  collapse?: boolean;
}

export interface NewsRefreshResult {
  refreshed: boolean;
  /** COOLDOWN = read a moment ago; RUNNING = a reading is under way; DEMO = mock mode. */
  reason?: 'COOLDOWN' | 'RUNNING' | 'DEMO' | null;
  nextAllowedAt?: string | null;
  lastRefreshAt?: string | null;
  sources: number;
  succeeded: number;
  failed: number;
  newArticles: number;
}

/* ── The search box (GET /digital-news/search) ── */

export interface NewsSearchTopic {
  code: string;
  label: string;
  domain: number;
  /** Matching articles with the topic (topTopics), or every article of the window with it (topics). */
  count: number;
}

export interface NewsSearchDomain {
  number: number;
  name: string;
  /** Articles of the window in the domain. */
  count: number;
}

export interface NewsSearchSource {
  id: string;
  name: string;
  kind: NewsKind;
  region: NewsRegion;
  count: number;
}

/** A document number a word names ("57" → "57-NQ/TW") and its latest article. */
export interface NewsSearchDocument {
  reference: string;
  count: number;
  articleId: string;
  title: string;
  url: string;
  publishedAt: string;
}

/** What the window says about the words typed (any order, accents optional), and where to go from there. */
export interface NewsSearchResult {
  query: string;
  days: number;
  total: number;
  domestic: number;
  international: number;
  stories: number;
  policies: number;
  daily: NewsDay[];
  topTopics: NewsSearchTopic[];
  topSources: NewsSearchSource[];
  /** The best matches, one per story. */
  articles: NewsArticle[];
  topics: NewsSearchTopic[];
  domains: NewsSearchDomain[];
  sources: NewsSearchSource[];
  documents: NewsSearchDocument[];
}

/* ── The AI's reading of the trends (GET /digital-news/ai-insight) ── */

export type NewsAiDirection = 'RISING' | 'NEW' | 'ONGOING' | 'FADING';
/** When a company should react to a trend: now, prepare within 3–6 months, keep an eye on it (the rings of the map). */
export type NewsAiHorizon = 'NOW' | 'NEXT' | 'WATCH';
/** When an action should be done: within 30 days, 3 months, the year (the lanes of the plan). */
export type NewsAiWhen = 'NOW' | 'QUARTER' | 'YEAR';

/** An article a trend rests on (always a real one: the server drops what cites none). */
export interface NewsAiEvidence {
  articleId: string;
  title: string;
  url: string;
  sourceName: string;
  kind: NewsKind;
  region: NewsRegion;
  publishedAt: string;
}

export interface NewsAiTrend {
  title: string;
  direction: NewsAiDirection;
  explanation: string;
  /** What it means for the company and its people. */
  implication: string;
  domains: number[];
  topics: string[];
  evidence: NewsAiEvidence[];
  sources: number;
  domestic: number;
  international: number;
  /** 1 worth knowing · 2 notable for some roles · 3 high (absent from an older server: read as 2). */
  impact?: 1 | 2 | 3;
  horizon?: NewsAiHorizon;
}

export interface NewsAiSignal {
  title: string;
  explanation: string;
  /** The competency domains it concerns (the map puts it in the first one, on the watch ring). */
  domains?: number[];
  evidence: NewsAiEvidence[];
}

export interface NewsAiAction {
  title: string;
  detail: string;
  domain?: number | null;
  /** 1-based numbers of the trends it follows from. */
  trends: number[];
  when?: NewsAiWhen;
}

export interface NewsAiInsight {
  /** NOT_ENOUGH_NEWS = too few articles: the AI was not asked. */
  status: 'READY' | 'NOT_ENOUGH_NEWS';
  days: number;
  focus?: string | null;
  generatedAt: string;
  model?: string | null;
  /** Articles of the window (about the focus) and how many the AI read (one per story). */
  articles: number;
  articlesRead: number;
  comparable: boolean;
  /** News came in after this analysis; a new one is made later. */
  outdated: boolean;
  headline: string;
  summary: string;
  trends: NewsAiTrend[];
  signals: NewsAiSignal[];
  actions: NewsAiAction[];
}

async function unwrap<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  const response = await request;
  return response.data.data as T;
}

/** Drops empty filters so the query string stays short. */
function params(filter: NewsArticleFilter): Record<string, string | number | boolean> {
  const result: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    result[key] = value as string | number | boolean;
  }
  if (filter.collapse === false) result.collapse = false;
  return result;
}

export const digitalNewsService = {
  overview: (days: number) => unwrap<DigitalNewsOverview>(apiClient.get('/digital-news/overview', { params: { days } })),
  articles: (filter: NewsArticleFilter) =>
    unwrap<PagedList<NewsArticle>>(apiClient.get('/digital-news/articles', { params: params(filter) })),
  /** Reads every source now (owner, R&D); at most once every few minutes. */
  refresh: () => unwrap<NewsRefreshResult>(apiClient.post('/digital-news/refresh')),
  /** The search box: counts, best articles, and the topics / domains / sources / documents the words name. */
  search: (q: string, days: number) =>
    unwrap<NewsSearchResult>(apiClient.get('/digital-news/search', { params: { q, days } })),
  /**
   * The AI's reading of the window (or of the articles about `q`). The first reading may take up to a minute; then the
   * server keeps it for everyone. Errors carry AI_NOT_CONFIGURED / AI_UNAVAILABLE / AI_RATE_LIMITED.
   */
  aiInsight: (days: number, q?: string | null) =>
    unwrap<NewsAiInsight>(apiClient.get('/digital-news/ai-insight', { params: q ? { days, q } : { days } })),
};
