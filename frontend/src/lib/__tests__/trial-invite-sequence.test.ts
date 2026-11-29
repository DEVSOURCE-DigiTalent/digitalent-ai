import { describe, expect, it } from 'vitest';
import type { TrialInviteResult, TrialParticipantRow } from '@/services/trial-program.service';
import {
  inviteInSequence,
  InviteInterruptedError,
  orderForInvite,
  progressPercent,
  timeLeftText,
  type InviteProgress,
} from '../trial-invite-sequence';

const row = (email: string, role = 'EMPLOYEE'): TrialParticipantRow =>
  ({ email, fullName: email, department: 'Kế toán', position: 'Kế toán', role });
const invited = (r: TrialParticipantRow): TrialInviteResult => ({ invited: [{ email: r.email, fullName: r.fullName }], rejected: [] });

describe('sending survey invitations one by one', () => {
  it('sends managers first, then the others in list order', () => {
    const order = orderForInvite([row('a'), row('tp', 'MANAGER'), row('b'), row('tp2', 'manager')]).map((r) => r.email);
    expect(order).toEqual(['tp', 'tp2', 'a', 'b']);
  });

  it('reports progress after each person and merges the answers', async () => {
    const seen: InviteProgress[] = [];
    let clock = 0;
    const result = await inviteInSequence(
      [row('a'), row('b'), row('tp', 'MANAGER')],
      async (r) => {
        clock += 2000;
        return r.email === 'b' ? { invited: [], rejected: [{ email: 'b', reason: 'Email đã có tài khoản.' }] } : invited(r);
      },
      (p) => seen.push(p),
      () => clock,
    );

    expect(seen.map((p) => `${p.done}/${p.total}`)).toEqual(['0/3', '1/3', '2/3', '3/3']);
    expect(seen[1].elapsedMs).toBe(2000);
    // who is being sent to now (sending order: the manager first), and how each answered row went
    expect(seen.map((p) => p.current?.fullName ?? null)).toEqual(['tp', 'a', 'b', null]);
    expect(seen[3].outcomes).toEqual(['sent', 'sent', 'returned']);
    expect(result.invited.map((i) => i.email)).toEqual(['tp', 'a']);
    expect(result.rejected).toEqual([{ email: 'b', reason: 'Email đã có tài khoản.' }]);
  });

  it('stops on an error and says who was already invited', async () => {
    const failure = new Error('Network Error');
    const run = inviteInSequence(
      [row('a'), row('b'), row('c')],
      async (r) => { if (r.email === 'b') throw failure; return invited(r); },
      () => {},
    );

    const error = await run.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InviteInterruptedError);
    expect((error as InviteInterruptedError).partial.invited.map((i) => i.email)).toEqual(['a']);
    expect((error as InviteInterruptedError).reason).toBe(failure);
  });
});

describe('progress text', () => {
  it('shows whole percents and reaches 100 only at the end', () => {
    expect(progressPercent(0, 11)).toBe(0);
    expect(progressPercent(10, 11)).toBe(90);
    expect(progressPercent(1, 300)).toBe(0);
    expect(progressPercent(299, 300)).toBe(99);
    expect(progressPercent(11, 11)).toBe(100);
    expect(progressPercent(0, 0)).toBe(0);
  });

  it('estimates the time left from the average so far', () => {
    expect(timeLeftText({ done: 0, total: 10, elapsedMs: 0 })).toBeNull();
    expect(timeLeftText({ done: 2, total: 10, elapsedMs: 6000 })).toBe('còn khoảng 24 giây');
    expect(timeLeftText({ done: 1, total: 30, elapsedMs: 15000 })).toBe('còn khoảng 7 phút');
    expect(timeLeftText({ done: 10, total: 10, elapsedMs: 30000 })).toBeNull();
  });
});
