/**
 * Turns many "data changed" signals into few refreshes: signals close together become one, refreshes are kept
 * apart by a minimum gap, and nothing runs while the page must not change under the user.
 */
export interface RefreshSchedulerOptions {
  run: (session: boolean) => void;
  isBlocked: () => boolean;
  coalesceMs?: number;
  minGapMs?: number;
  retryMs?: number;
}

export function createRefreshScheduler({ run, isBlocked, coalesceMs = 400, minGapMs = 3000, retryMs = 1000 }: RefreshSchedulerOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = false;
  let session = false;
  let lastRun = Number.NEGATIVE_INFINITY;

  const arm = (delay: number) => { timer = setTimeout(fire, delay); };

  function fire() {
    timer = undefined;
    if (!pending) return;
    if (isBlocked()) {
      arm(retryMs);
      return;
    }
    const needsSession = session;
    pending = false;
    session = false;
    lastRun = Date.now();
    run(needsSession);
  }

  return {
    request(needsSession: boolean) {
      pending = true;
      session ||= needsSession;
      if (timer === undefined) arm(Math.max(coalesceMs, lastRun + minGapMs - Date.now()));
    },
    dispose() {
      clearTimeout(timer);
      timer = undefined;
      pending = false;
    },
  };
}
