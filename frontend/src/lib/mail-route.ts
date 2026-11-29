import type { InviteOutcome } from './trial-invite-sequence';

/** The street of the invitation progress (MailRoute): one mailbox per person, or per group when the street is short. */
export type MailboxState = 'waiting' | 'sent' | 'returned';

/** A mailbox needs this much street, in px; a shorter street groups several people per mailbox. */
export const MAILBOX_MIN_WIDTH = 46;

export function mailboxCount(total: number, streetWidth: number): number {
  if (total <= 0) return 0;
  const fit = streetWidth > 0 ? Math.max(1, Math.floor(streetWidth / MAILBOX_MIN_WIDTH)) : 12;
  return Math.min(total, fit);
}

/** The mailbox of the person at `index` (sending order). */
export function mailboxOf(index: number, total: number, boxes: number): number {
  return Math.min(boxes - 1, Math.floor((index * boxes) / total));
}

/** A mailbox is delivered once everyone in it is answered; any refused letter marks it returned. */
export function mailboxStates(done: number, total: number, boxes: number, outcomes: InviteOutcome[] = []): MailboxState[] {
  const states: MailboxState[] = [];
  for (let box = 0; box < boxes; box++) {
    let people = 0;
    let answered = 0;
    let returned = 0;
    for (let i = 0; i < total; i++) {
      if (mailboxOf(i, total, boxes) !== box) continue;
      people++;
      if (i < done) answered++;
      if (outcomes[i] === 'returned') returned++;
    }
    states.push(answered < people ? 'waiting' : returned > 0 ? 'returned' : 'sent');
  }
  return states;
}
