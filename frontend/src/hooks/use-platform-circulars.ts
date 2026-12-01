import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { platformCircularsService, type CircularDetail } from '@/services/platform-circulars.service';
import { PLATFORM_ADMIN_KEY } from './use-platform-admin';

/** React Query hooks of "Thông tư cho AI" (PA-19). Keys live under the console key. */
const CIRCULARS = [...PLATFORM_ADMIN_KEY, 'circulars'] as const;

export const circularKeys = {
  all: CIRCULARS,
  list: () => [...CIRCULARS, 'list'] as const,
  detail: (id: string | undefined) => [...CIRCULARS, 'detail', id] as const,
};

export const useCirculars = () => useQuery({ queryKey: circularKeys.list(), queryFn: platformCircularsService.list });

export const useCircular = (id: string | undefined) =>
  useQuery({ queryKey: circularKeys.detail(id), queryFn: () => platformCircularsService.get(id!), enabled: Boolean(id) });

/**
 * Any change of a circular (create, save, publish, default, archive, restore): the answer replaces the cached circular,
 * the list is read again (another circular may have lost the default), and so are the builder's circular pickers.
 */
export function useCircularAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: () => Promise<CircularDetail>) => action(),
    onSuccess: async (circular) => {
      queryClient.setQueryData(circularKeys.detail(circular.id), circular);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CIRCULARS, predicate: (q) => q.queryKey[2] !== 'detail' }),
        queryClient.invalidateQueries({ queryKey: ['content-ai', 'circulars'] }),
      ]);
    },
  });
}
