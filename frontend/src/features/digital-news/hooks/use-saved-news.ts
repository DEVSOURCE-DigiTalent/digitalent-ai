import { useCallback, useEffect, useState } from 'react';
import type { NewsArticle } from '@/services/digital-news.service';
import { loadSaved, savedKey, toggleSaved, type SavedNews } from '../lib/news';

/** "Đọc sau": articles the user keeps, in this browser only (nothing is sent to the server). */
export function useSavedNews(userId: string | undefined) {
  const [saved, setSaved] = useState<SavedNews[]>(() => loadSaved(userId));

  useEffect(() => {
    setSaved(loadSaved(userId));
    const onStorage = (event: StorageEvent) => {
      if (event.key === savedKey(userId)) setSaved(loadSaved(userId));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId]);

  const toggle = useCallback((article: NewsArticle) => {
    setSaved((current) => {
      const next = toggleSaved(current, article, new Date());
      try {
        localStorage.setItem(savedKey(userId), JSON.stringify(next));
      } catch {
        // A full or blocked storage keeps the list for this visit only.
      }
      return next;
    });
  }, [userId]);

  const remove = useCallback((id: string) => {
    setSaved((current) => {
      const next = current.filter((item) => item.id !== id);
      try {
        localStorage.setItem(savedKey(userId), JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [userId]);

  return { saved, toggle, remove, isSaved: (id: string) => saved.some((item) => item.id === id) };
}
