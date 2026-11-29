import type { TrialInviteResult, TrialParticipantRow } from '@/services/trial-program.service';

/**
 * Sending survey invitations one person at a time, so the page can show real progress: the server sends one e-mail
 * per row and a whole list in one request gave no sign of how long it would take.
 */
export interface InviteProgress {
  /** Rows answered by the server (invited or refused). */
  done: number;
  total: number;
  /** Milliseconds since the first request, to estimate the time left. */
  elapsedMs: number;
  /** The person being sent to now, in sending order; null once every row is answered. */
  current?: Pick<TrialParticipantRow, 'fullName' | 'department' | 'position'> | null;
  /** One entry per answered row, in sending order: invited, or refused by the server (e.g. the e-mail has an account). */
  outcomes?: InviteOutcome[];
}

export type InviteOutcome = 'sent' | 'returned';

/** The request stopped (network, server error) after some rows: what was already done, and why it stopped. */
export class InviteInterruptedError extends Error {
  readonly partial: TrialInviteResult;
  readonly reason: unknown;

  constructor(partial: TrialInviteResult, reason: unknown) {
    super('Invitations stopped before the end of the list.');
    this.name = 'InviteInterruptedError';
    this.partial = partial;
    this.reason = reason;
  }
}

const isManager = (row: TrialParticipantRow) => row.role?.toUpperCase() === 'MANAGER';

/**
 * Managers first, the rest in list order: a new department exists once its manager is invited, so its employees sent
 * afterwards are accepted — the order the server uses inside one request.
 */
export function orderForInvite(rows: TrialParticipantRow[]): TrialParticipantRow[] {
  return [...rows.filter(isManager), ...rows.filter((row) => !isManager(row))];
}

export async function inviteInSequence(
  rows: TrialParticipantRow[],
  send: (row: TrialParticipantRow) => Promise<TrialInviteResult>,
  onProgress: (progress: InviteProgress) => void,
  now: () => number = Date.now,
): Promise<TrialInviteResult> {
  const ordered = orderForInvite(rows);
  const result: TrialInviteResult = { invited: [], rejected: [] };
  const outcomes: InviteOutcome[] = [];
  const startedAt = now();
  const who = (index: number) => {
    const row = ordered[index];
    return row ? { fullName: row.fullName, department: row.department, position: row.position } : null;
  };
  onProgress({ done: 0, total: ordered.length, elapsedMs: 0, current: who(0), outcomes: [] });
  for (const [index, row] of ordered.entries()) {
    try {
      const outcome = await send(row);
      result.invited.push(...outcome.invited);
      result.rejected.push(...outcome.rejected);
      outcomes.push(outcome.invited.length === 0 && outcome.rejected.length > 0 ? 'returned' : 'sent');
    } catch (reason) {
      throw new InviteInterruptedError(result, reason);
    }
    onProgress({
      done: index + 1,
      total: ordered.length,
      elapsedMs: now() - startedAt,
      current: who(index + 1),
      outcomes: [...outcomes],
    });
  }
  return result;
}

/** Whole percent, never 100 before everything is done. */
export function progressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  if (done >= total) return 100;
  return Math.min(99, Math.floor((done / total) * 100));
}

/** "còn khoảng 20 giây" from the average time per finished step; null until a first step has finished. */
export function timeLeftText(progress: { done: number; total: number; elapsedMs: number }): string | null {
  const { done, total, elapsedMs } = progress;
  if (done <= 0 || done >= total) return null;
  const seconds = Math.max(1, Math.round(((elapsedMs / done) * (total - done)) / 1000));
  if (seconds < 60) return `còn khoảng ${seconds} giây`;
  return `còn khoảng ${Math.round(seconds / 60)} phút`;
}
