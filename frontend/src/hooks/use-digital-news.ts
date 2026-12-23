import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { digitalNewsService, type NewsArticleFilter } from '@/services/digital-news.service';

export const DIGITAL_NEWS_KEYS = {
  all: ['digital-news'] as const,
  overview: (days: number) => ['digital-news', 'overview', days] as const,
  articles: (filter: NewsArticleFilter) => ['digital-news', 'articles', filter] as const,
  search: (q: string, days: number) => ['digital-news', 'search', days, q] as const,
  aiInsight: (days: number, focus: string | null) => ['digital-news', 'ai-insight', days, focus ?? ''] as const,
};

/** The search box: asked once the words have 2 characters; the last answer stays while the next one comes. */
export function useDigitalNewsSearch(q: string, days: number) {
  const words = q.trim();
  return useQuery({
    queryKey: DIGITAL_NEWS_KEYS.search(words, days),
    queryFn: () => digitalNewsService.search(words, days),
    enabled: words.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
}

/**
 * The AI's reading of the trends (of the whole bulletin, or of the articles about `focus`). The server keeps one
 * analysis for everyone, so it is not asked again on focus or on a failure (the panel offers "Thử lại").
 */
export function useNewsAiInsight(days: number, focus: string | null, enabled = true) {
  return useQuery({
    queryKey: DIGITAL_NEWS_KEYS.aiInsight(days, focus),
    queryFn: () => digitalNewsService.aiInsight(days, focus),
    enabled,
    staleTime: 15 * 60_000,
    gcTime: 30 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    // A change in the news must not start another AI analysis by itself.
    meta: { realtime: false },
  });
}

/** Stories, domains, topics and sources of the last `days` days. The news changes every 2 hours at most. */
export function useDigitalNewsOverview(days: number) {
  return useQuery({
    queryKey: DIGITAL_NEWS_KEYS.overview(days),
    queryFn: () => digitalNewsService.overview(days),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

/** The news list, one page after another ("Xem thêm"); a new filter starts again from the first page. */
export function useDigitalNewsArticles(filter: Omit<NewsArticleFilter, 'pageIndex'>, enabled = true) {
  return useInfiniteQuery({
    queryKey: DIGITAL_NEWS_KEYS.articles(filter),
    queryFn: ({ pageParam }) => digitalNewsService.articles({ ...filter, pageIndex: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.pageIndex < last.totalPages ? last.pageIndex + 1 : undefined),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    enabled,
  });
}

/** Reads every source now; the page shows the new news at once. */
export function useRefreshDigitalNews() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: digitalNewsService.refresh,
    onSuccess: (result) => {
      if (result.refreshed) return queryClient.invalidateQueries({ queryKey: DIGITAL_NEWS_KEYS.all });
      return undefined;
    },
  });
}
