import { PERMISSIONS } from '../../../../hooks/use-permission';
import { route } from '../router';

/**
 * Mock of DigitalNewsController. Real news is read by the backend from the sources' RSS / Atom feeds (a browser cannot
 * read them: the sites do not allow it), so demo mode shows an empty bulletin and says why; no news is made up.
 */
const DOMAINS = ['Khai thác dữ liệu và thông tin', 'Giao tiếp và hợp tác trong môi trường số', 'Sáng tạo nội dung số',
  'An toàn', 'Giải quyết vấn đề', 'Ứng dụng trí tuệ nhân tạo'];

/** Every day of the window at 0 (yyyy-MM-dd). */
function emptyDays(days: number) {
  const today = new Date();
  return Array.from({ length: days }, (_, index) => {
    const day = new Date(today.getTime() - (days - 1 - index) * 86_400_000);
    return { date: day.toISOString().slice(0, 10), domestic: 0, international: 0 };
  });
}

route('GET', '/digital-news/overview', ({ query }) => {
  const days = Number(query.days) === 30 ? 30 : 7;
  const today = new Date();
  return {
    generatedAt: today.toISOString(),
    lastRefreshAt: null,
    refreshMinutes: 120,
    days,
    totals: {
      articles: 0, previousArticles: 0, domestic: 0, international: 0, policies: 0, sharedStories: 0,
      activeSources: 0, domesticSources: 0, internationalSources: 0,
    },
    daily: emptyDays(days),
    domains: DOMAINS.map((name, index) => ({
      number: index + 1, name, count: 0, previous: 0, domestic: 0, international: 0, topTopics: [], leadArticleId: null,
    })),
    topics: [],
    stories: [],
    policyArticleIds: [],
    sources: [],
    articles: [],
  };
}, { permission: PERMISSIONS.DIGITAL_NEWS_READ });

route('GET', '/digital-news/articles', ({ query }) => ({
  items: [],
  pageIndex: Number(query.pageIndex) || 1,
  pageSize: Number(query.pageSize) || 12,
  totalItems: 0,
  totalPages: 0,
}), { permission: PERMISSIONS.DIGITAL_NEWS_READ });

route('POST', '/digital-news/refresh', () => ({
  refreshed: false, reason: 'DEMO', nextAllowedAt: null, lastRefreshAt: null, sources: 0, succeeded: 0, failed: 0, newArticles: 0,
}), { permission: PERMISSIONS.DIGITAL_NEWS_REFRESH });

/** The search box finds nothing in an empty bulletin. */
route('GET', '/digital-news/search', ({ query }) => {
  const days = [7, 30, 90].includes(Number(query.days)) ? Number(query.days) : 7;
  return {
    query: String(query.q ?? '').trim(), days, total: 0, domestic: 0, international: 0, stories: 0, policies: 0,
    daily: emptyDays(days), topTopics: [], topSources: [], articles: [], topics: [], domains: [], sources: [], documents: [],
  };
}, { permission: PERMISSIONS.DIGITAL_NEWS_READ });

/** The AI is never asked about news that does not exist: too few articles. */
route('GET', '/digital-news/ai-insight', ({ query }) => {
  const q = String(query.q ?? '').trim();
  return {
    status: 'NOT_ENOUGH_NEWS', days: Number(query.days) === 30 ? 30 : 7, focus: q || null, generatedAt: new Date().toISOString(),
    model: null, articles: 0, articlesRead: 0, comparable: false, outdated: false, headline: '', summary: '',
    trends: [], signals: [], actions: [],
  };
}, { permission: PERMISSIONS.DIGITAL_NEWS_READ });
