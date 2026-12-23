import { useEffect } from 'react';
import { holdRealtime } from '@/lib/realtime/blockers';

/** Keeps realtime reloads away while `active`, for a page that holds unsaved changes. */
export function useRealtimeHold(active: boolean): void {
  useEffect(() => (active ? holdRealtime() : undefined), [active]);
}
