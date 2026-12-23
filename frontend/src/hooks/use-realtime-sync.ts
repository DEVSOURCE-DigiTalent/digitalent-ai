import { useEffect } from 'react';
import { HubConnectionBuilder, LogLevel, type HubConnection } from '@microsoft/signalr';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useCurrentUser } from './use-current-user';
import { authService } from '@/services/auth.service';
import { isRefreshBlocked } from '@/lib/realtime/blockers';
import { createRefreshScheduler } from '@/lib/realtime/refresh-scheduler';

/** Payload of "ReceiveNotification" — khớp Api/Services/SignalRNotificationSender.cs */
export interface HubNotification {
  title: string;
  message: string;
  type: string;
  payload?: unknown;
  timestamp: string;
}

const RECEIVE_NOTIFICATION = 'ReceiveNotification';
const DATA_CHANGED = 'DataChanged';
const RECONNECT_DELAYS = [1000, 2000, 5000, 10000];

/** Never gives up: a restart or a deploy can take longer than any fixed number of attempts. */
export const reconnectDelay = (attempt: number): number => RECONNECT_DELAYS[attempt] ?? 30000;

/** Hub is served by the API origin: same origin via the Vite proxy, or the origin of VITE_API_BASE_URL. */
export function notificationHubUrl(apiBaseUrl: string = import.meta.env.VITE_API_BASE_URL || '/api/v1'): string {
  return /^https?:\/\//.test(apiBaseUrl) ? new URL('/hubs/notifications', apiBaseUrl).toString() : '/hubs/notifications';
}

function isExpired(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
    return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now();
  } catch {
    return false;
  }
}

/** An idle tab makes no API call that would refresh an expired token, so the hub asks for one itself. */
async function freshAccessToken(): Promise<string> {
  const token = localStorage.getItem('accessToken') ?? '';
  if (!token || !isExpired(token)) return token;
  await authService.getMe().catch(() => undefined);
  return localStorage.getItem('accessToken') ?? '';
}

/**
 * Reloads what is on screen. Only the queries in use are fetched again; the others are marked old and load when
 * their page opens. A page that must not change (someone is answering, or has unsaved input) holds the scheduler
 * with `useRealtimeHold`; the address alone says nothing, as an exam page also shows the result.
 */
function refreshData(queryClient: QueryClient) {
  void queryClient.invalidateQueries(
    { refetchType: 'active', predicate: (query) => query.meta?.realtime !== false },
    { cancelRefetch: false },
  );
}

/**
 * The one SignalR connection of the app, for every role and layout. "DataChanged" reloads the data on screen
 * (spec docs/specs/2026-12-22-realtime-data-sync.md); "ReceiveNotification" also shows a toast.
 */
export function useRealtimeSync() {
  const userId = useCurrentUser((s) => (s.isAuthenticated ? s.user?.id : undefined));
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId) return;

    let disposed = false;
    let connection: HubConnection | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let lastSession = '';

    const rereadSession = async () => {
      const me = (await authService.getMe()).data.data;
      const current = useCurrentUser.getState().user;
      if (disposed || !me || current?.id !== me.id) return;
      const snapshot = JSON.stringify(me);
      if (snapshot === lastSession) return;
      lastSession = snapshot;
      useCurrentUser.getState().setUser(me);
    };

    const scheduler = createRefreshScheduler({
      isBlocked: () => isRefreshBlocked(),
      run: (session) => {
        refreshData(queryClient);
        if (session) void rereadSession().catch(() => undefined);
      },
    });

    const start = (attempt: number) => {
      void connection
        ?.start()
        .then(() => {
          // Whatever changed while there was no connection was never announced.
          if (attempt > 0) scheduler.request(true);
        })
        .catch(() => {
          if (!disposed) retryTimer = setTimeout(() => start(attempt + 1), reconnectDelay(attempt));
        });
    };

    // StrictMode can clean up the initial effect before this microtask runs.
    queueMicrotask(() => {
      if (disposed) return;

      connection = new HubConnectionBuilder()
        .withUrl(notificationHubUrl(), { accessTokenFactory: freshAccessToken })
        .withAutomaticReconnect({ nextRetryDelayInMilliseconds: (context) => reconnectDelay(context.previousRetryCount) })
        .configureLogging(LogLevel.Warning)
        .build();

      connection.on(RECEIVE_NOTIFICATION, (notification: HubNotification) => {
        toast.info(notification.title, { description: notification.message });
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      });
      connection.on(DATA_CHANGED, (change?: { session?: boolean }) => scheduler.request(Boolean(change?.session)));
      connection.onreconnected(() => scheduler.request(true));
      connection.onclose(() => {
        if (!disposed) retryTimer = setTimeout(() => start(1), reconnectDelay(0));
      });

      start(0);
    });

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      scheduler.dispose();
      connection?.off(RECEIVE_NOTIFICATION);
      connection?.off(DATA_CHANGED);
      void connection?.stop();
    };
  }, [userId, queryClient]);
}
