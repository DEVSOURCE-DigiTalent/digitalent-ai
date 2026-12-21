import commonPasswords from '@/lib/common-passwords.json';

/**
 * The one password rule of the platform, a copy of the backend `PasswordPolicy`:
 * at least 8 characters (spaces around do not count), at most 72 UTF-8 BYTES (BCrypt reads only 72),
 * not a common password, not the account email. The "different from the current one" rule is checked
 * where a current password exists (change password). Sign-in does not use this rule.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

export type PasswordIssue = 'LENGTH' | 'COMMON' | 'SAME_AS_EMAIL' | 'SAME_AS_CURRENT';

export const PASSWORD_ISSUE_MESSAGES: Record<PasswordIssue, string> = {
  LENGTH: 'Mật khẩu phải từ 8 ký tự và không quá 72 byte (chữ có dấu chiếm nhiều byte hơn).',
  COMMON: 'Mật khẩu quá phổ biến, hãy chọn mật khẩu khác.',
  SAME_AS_EMAIL: 'Mật khẩu không được trùng email đăng nhập.',
  SAME_AS_CURRENT: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
};

/** Same list as the backend, kept equal by a backend test. */
export const COMMON_PASSWORDS: readonly string[] = commonPasswords;
const COMMON_SET: ReadonlySet<string> = new Set(COMMON_PASSWORDS);

const encoder = new TextEncoder();

export function utf8Bytes(value: string): number {
  return encoder.encode(value).length;
}

export interface PasswordContext {
  email?: string;
  current?: string;
}

/** Every rule the password breaks, in a stable order: LENGTH, COMMON, SAME_AS_EMAIL, SAME_AS_CURRENT. */
export function checkNewPassword(password: string, ctx: PasswordContext = {}): PasswordIssue[] {
  const issues: PasswordIssue[] = [];
  const trimmed = password.trim();

  if (trimmed.length < PASSWORD_MIN_LENGTH || utf8Bytes(password) > PASSWORD_MAX_BYTES) issues.push('LENGTH');
  if (COMMON_SET.has(trimmed.toLowerCase())) issues.push('COMMON');

  const email = ctx.email?.trim().toLowerCase();
  if (email && trimmed.toLowerCase() === email) issues.push('SAME_AS_EMAIL');

  if (ctx.current && password === ctx.current) issues.push('SAME_AS_CURRENT');
  return issues;
}
