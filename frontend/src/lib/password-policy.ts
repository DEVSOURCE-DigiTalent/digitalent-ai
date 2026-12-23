import commonPasswords from '@/lib/common-passwords.json';

/**
 * The one password rule of the platform, a copy of the backend `PasswordPolicy`:
 * at least 8 characters (spaces around do not count), at most 72 UTF-8 BYTES (BCrypt reads only 72),
 * not a common password nor one character repeated, not the account email. The "different from the current one"
 * rule is checked where a current password exists (change password). Sign-in does not use this rule.
 * `passwordStrength` adds advice on top (letter case, digits, symbols, 12+ characters): advice never blocks a password.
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

/** One character typed again and again ("aaaaaaaa", "11111111"): as easy to guess as a listed password. */
function isOneRepeatedCharacter(trimmed: string): boolean {
  const chars = [...trimmed.toLowerCase()];
  return chars.length > 0 && chars.every((char) => char === chars[0]);
}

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
  if (COMMON_SET.has(trimmed.toLowerCase()) || isOneRepeatedCharacter(trimmed)) issues.push('COMMON');

  const email = ctx.email?.trim().toLowerCase();
  if (email && trimmed.toLowerCase() === email) issues.push('SAME_AS_EMAIL');

  if (ctx.current && password === ctx.current) issues.push('SAME_AS_CURRENT');
  return issues;
}

/** What to tell the user about one broken rule; LENGTH says whether the password is too short or too long. */
export function passwordIssueText(password: string, issue: PasswordIssue): string {
  if (issue !== 'LENGTH') return PASSWORD_ISSUE_MESSAGES[issue];
  return utf8Bytes(password) > PASSWORD_MAX_BYTES
    ? 'Mật khẩu dài quá 72 byte (chữ có dấu tính 2 đến 3 byte), hãy rút ngắn.'
    : 'Mật khẩu cần ít nhất 8 ký tự, không tính khoảng trắng ở hai đầu.';
}

/** From this length a password counts as long in the advice; the rule itself asks for 8. */
export const PASSWORD_ADVISED_LENGTH = 12;

export type PasswordStrengthTone = 'idle' | 'weak' | 'fair' | 'good' | 'strong';

export interface PasswordStrength {
  /** The rules broken (same as `checkNewPassword`): any of them blocks the password. */
  issues: PasswordIssue[];
  score: 0 | 1 | 2 | 3 | 4;
  tone: PasswordStrengthTone;
  label: string;
  hint: string;
  /** Advice only: what makes an allowed password harder to guess. */
  advice: { mixedCase: boolean; digit: boolean; symbol: boolean; long: boolean };
}

function issueHint(password: string, issue: PasswordIssue): string {
  if (issue === 'LENGTH') {
    const missing = PASSWORD_MIN_LENGTH - password.trim().length;
    return missing > 0 ? `Còn thiếu ${missing} ký tự` : 'Quá 72 byte, chữ có dấu tính 2 đến 3 byte';
  }
  if (issue === 'COMMON') return 'Quá phổ biến hoặc chỉ lặp một ký tự';
  if (issue === 'SAME_AS_EMAIL') return 'Không được trùng email đăng nhập';
  return 'Phải khác mật khẩu hiện tại';
}

/**
 * The rules (blocking) and the strength (advice) of a new password, for the meter shown while typing.
 * A password that breaks a rule is "Chưa đạt"; an allowed one is rated by its kinds of characters and its length,
 * and one that contains the name part of the email is never rated above "Tạm được".
 */
export function passwordStrength(password: string, ctx: PasswordContext = {}): PasswordStrength {
  const trimmed = password.trim();
  const advice = {
    mixedCase: /\p{Ll}/u.test(password) && /\p{Lu}/u.test(password),
    digit: /\d/.test(password),
    symbol: /[^\p{L}\p{N}\s]/u.test(password),
    long: trimmed.length >= PASSWORD_ADVISED_LENGTH,
  };
  if (!password) {
    return { issues: [], score: 0, tone: 'idle', label: 'Chưa nhập', hint: 'Ít nhất 8 ký tự', advice };
  }

  const issues = checkNewPassword(password, ctx);
  if (issues.length > 0) {
    return { issues, score: 1, tone: 'weak', label: 'Chưa đạt', hint: issueHint(password, issues[0]), advice };
  }

  const emailName = ctx.email?.trim().toLowerCase().split('@')[0] ?? '';
  if (emailName.length >= 3 && trimmed.toLowerCase().includes(emailName)) {
    return { issues, score: 2, tone: 'fair', label: 'Tạm được', hint: 'Có tên trong email nên dễ đoán', advice };
  }

  const points = Number(advice.mixedCase) + Number(advice.digit) + Number(advice.symbol) + Number(advice.long);
  if (points >= 3) return { issues, score: 4, tone: 'strong', label: 'Mạnh', hint: 'Khó đoán', advice };
  if (points === 2) {
    return { issues, score: 3, tone: 'good', label: 'Khá', hint: 'Dài hơn hoặc thêm loại ký tự để mạnh hơn', advice };
  }
  return {
    issues,
    score: 2,
    tone: 'fair',
    label: 'Tạm được',
    hint: 'Thêm chữ hoa, chữ số hoặc ký tự đặc biệt',
    advice,
  };
}
