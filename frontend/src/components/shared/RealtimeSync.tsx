import { useRealtimeSync } from '@/hooks/use-realtime-sync';
import { useUiLanguage } from '@/lib/i18n';
import { USE_MOCK } from '@/services/mock/mock-config';

function Connected() {
  useUiLanguage();
  useRealtimeSync();
  return null;
}

/** Mounted once at the root so that every layout and role stays up to date; the demo mode has no server. */
export function RealtimeSync() {
  return USE_MOCK ? null : <Connected />;
}
