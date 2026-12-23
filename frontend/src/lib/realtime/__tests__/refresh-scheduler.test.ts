import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRefreshScheduler } from '@/lib/realtime/refresh-scheduler';

describe('createRefreshScheduler', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const build = (isBlocked: () => boolean = () => false) => {
    const run = vi.fn();
    return { run, scheduler: createRefreshScheduler({ run, isBlocked, coalesceMs: 400, minGapMs: 3000, retryMs: 1000 }) };
  };

  it('turns a burst of signals into one refresh that remembers a session change', () => {
    const { run, scheduler } = build();

    scheduler.request(false);
    scheduler.request(true);
    scheduler.request(false);
    vi.advanceTimersByTime(400);

    expect(run.mock.calls).toEqual([[true]]);
  });

  it('keeps refreshes apart by the minimum gap without losing the later one', () => {
    const { run, scheduler } = build();
    scheduler.request(false);
    vi.advanceTimersByTime(400);

    scheduler.request(false);
    vi.advanceTimersByTime(2999);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);

    expect(run).toHaveBeenCalledTimes(2);
  });

  it('waits while the page must not change and catches up afterwards', () => {
    let blocked = true;
    const { run, scheduler } = build(() => blocked);

    scheduler.request(true);
    vi.advanceTimersByTime(10_000);
    expect(run).not.toHaveBeenCalled();

    blocked = false;
    vi.advanceTimersByTime(1000);

    expect(run.mock.calls).toEqual([[true]]);
  });

  it('does nothing after it is disposed', () => {
    const { run, scheduler } = build();
    scheduler.request(false);

    scheduler.dispose();
    vi.advanceTimersByTime(10_000);

    expect(run).not.toHaveBeenCalled();
  });
});
