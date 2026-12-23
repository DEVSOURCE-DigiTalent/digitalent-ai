/** The server sends a reset link at most once a minute per account (PasswordResetLinkSender.ResendInterval). */
export const RESEND_SECONDS = 60;

export interface Mailbox {
  name: string;
  url: string;
}

const MAILBOXES: readonly { domains: readonly string[]; mailbox: Mailbox }[] = [
  { domains: ['gmail.com', 'googlemail.com'], mailbox: { name: 'Gmail', url: 'https://mail.google.com/mail/u/0/#inbox' } },
  {
    domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.com.vn'],
    mailbox: { name: 'Outlook', url: 'https://outlook.live.com/mail/0/' },
  },
  { domains: ['yahoo.com', 'yahoo.com.vn', 'ymail.com'], mailbox: { name: 'Yahoo Mail', url: 'https://mail.yahoo.com/' } },
  { domains: ['icloud.com', 'me.com', 'mac.com'], mailbox: { name: 'iCloud Mail', url: 'https://www.icloud.com/mail' } },
];

/** Webmail of a public provider, so the visitor opens it in one click; a company domain gets none. */
export function mailboxFor(email: string): Mailbox | null {
  const domain = email.trim().toLowerCase().split('@')[1] ?? '';
  return MAILBOXES.find((entry) => entry.domains.includes(domain))?.mailbox ?? null;
}

export function resendLabel(secondsLeft: number): string {
  if (secondsLeft <= 0) return 'Gửi lại liên kết';
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = String(secondsLeft % 60).padStart(2, '0');
  return `Gửi lại sau ${minutes}:${seconds}`;
}
