import { holdRealtime } from '@/lib/realtime/blockers';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HubConnectionBuilder } from '@microsoft/signalr';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { useCurrentUser } from '@/hooks/use-current-user';
import { ROLES } from '@/lib/roles';
import { notificationHubUrl, reconnectDelay, useRealtimeSync } from '@/hooks/use-realtime-sync';
import { authService } from '@/services/auth.service';

vi.mock('sonner', () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/auth.service', () => ({ authService: { getMe: vi.fn() } }));

// @microsoft/signalr đã được mock trong test/setup.ts; ở đây ghi đè builder để bắt handler
const handlers = new Map<string, (payload?: unknown) => void>();
let reconnected: (() => void) | undefined;
const connection = {
  on: vi.fn((event: string, handler: (payload?: unknown) => void) => handlers.set(event, handler)),
  off: vi.fn(),
  onreconnected: vi.fn((handler: () => void) => { reconnected = handler; }),
  onclose: vi.fn(),
  start: vi.fn(() => Promise.resolve()),
  stop: vi.fn(() => Promise.resolve()),
};
const builder = {
  withUrl: () => builder,
  withAutomaticReconnect: () => builder,
  configureLogging: () => builder,
  build: () => connection,
};

const me = { id: 'u-1', email: 'e@digitalent.ai', fullName: 'E', roles: [ROLES.EMPLOYEE], permissions: [] as string[] };

function render(reactStrictMode = false) {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, invalidate, ...renderHook(() => useRealtimeSync(), { wrapper, reactStrictMode }) };
}

const signIn = (isAuthenticated: boolean) =>
  useCurrentUser.setState({ user: isAuthenticated ? me : null, isAuthenticated });

const started = () => waitFor(() => expect(connection.start).toHaveBeenCalled());
const later = (ms: number) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });

describe('useRealtimeSync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    handlers.clear();
    reconnected = undefined;
    connection.start.mockImplementation(() => Promise.resolve());
    vi.mocked(HubConnectionBuilder).mockImplementation(() => builder as unknown as HubConnectionBuilder);
    vi.mocked(authService.getMe).mockResolvedValue({ data: { data: { ...me, permissions: ['x.read'] } } } as never);
    window.history.pushState({}, '', '/enterprise/me');
  });
  afterEach(() => { signIn(false); });

  it('does not connect when signed out', () => {
    signIn(false);
    render();
    expect(connection.start).not.toHaveBeenCalled();
  });

  it('reloads what is on screen when the server says data changed, without touching the session', async () => {
    signIn(true);
    const { invalidate } = render();
    await started();

    act(() => handlers.get('DataChanged')!({ session: false }));
    await later(600);

    expect(invalidate).toHaveBeenCalledOnce();
    expect(invalidate.mock.calls[0][0]).toMatchObject({ refetchType: 'active' });
    expect(authService.getMe).not.toHaveBeenCalled();
  });

  it('rereads the session when permissions or the organization changed', async () => {
    signIn(true);
    render();
    await started();

    act(() => handlers.get('DataChanged')!({ session: true }));
    await later(600);

    await waitFor(() => expect(useCurrentUser.getState().user?.permissions).toEqual(['x.read']));
  });

  it('reloads an assessment page too: its address is also where the result appears', async () => {
    window.history.pushState({}, '', '/enterprise/me/assessments/a1');
    signIn(true);
    const { invalidate } = render();
    await started();

    act(() => handlers.get('DataChanged')!({ session: false }));
    await later(600);

    expect(invalidate.mock.calls[0][0]).toMatchObject({ refetchType: 'active' });
  });

  it('waits while a page holds reloads, then catches up', async () => {
    signIn(true);
    const { invalidate } = render();
    await started();
    const release = holdRealtime();

    act(() => handlers.get('DataChanged')!({ session: false }));
    await later(600);
    expect(invalidate).not.toHaveBeenCalled();

    release();
    await later(1200);

    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('skips queries that ask not to be refreshed by signals', async () => {
    signIn(true);
    const { invalidate } = render();
    await started();

    act(() => handlers.get('DataChanged')!({ session: false }));
    await later(600);

    const predicate = invalidate.mock.calls[0][0]!.predicate!;
    expect(predicate({ meta: { realtime: false } } as never)).toBe(false);
    expect(predicate({ meta: undefined } as never)).toBe(true);
  });

  it('shows a toast and reloads the bell at once for a notification', async () => {
    signIn(true);
    const { invalidate } = render();
    await started();

    handlers.get('ReceiveNotification')!({ title: 'Hi', message: 'Other', type: 'INFO', timestamp: '' });

    expect(toast.info).toHaveBeenCalledWith('Hi', { description: 'Other' });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['notifications'] });
  });

  it('catches up after the connection comes back', async () => {
    signIn(true);
    const { invalidate } = render();
    await started();

    act(() => reconnected!());
    await later(600);

    expect(invalidate).toHaveBeenCalled();
  });

  it('tries again when the first connection fails', async () => {
    connection.start.mockImplementationOnce(() => Promise.reject(new Error('server down')));
    signIn(true);
    render();

    await waitFor(() => expect(connection.start).toHaveBeenCalledTimes(2), { timeout: 4000 });
  });

  it('starts only the live connection in React StrictMode and stops it on unmount', async () => {
    signIn(true);
    const { unmount } = render(true);
    await waitFor(() => expect(connection.start).toHaveBeenCalledOnce());
    expect(connection.stop).not.toHaveBeenCalled();

    unmount();

    expect(connection.stop).toHaveBeenCalledOnce();
  });

  it('never gives up reconnecting and waits at most 30 seconds', () => {
    expect([0, 1, 2, 3, 4, 50].map(reconnectDelay)).toEqual([1000, 2000, 5000, 10000, 30000, 30000]);
  });

  it('resolves the hub URL from the API base URL', () => {
    expect(notificationHubUrl('/api/v1')).toBe('/hubs/notifications');
    expect(notificationHubUrl('https://api.digitalent.ai/api/v1')).toBe('https://api.digitalent.ai/hubs/notifications');
  });
});
