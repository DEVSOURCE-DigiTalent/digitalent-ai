import { z } from 'zod';
import { COMMON_PASSWORDS as SHARED_COMMON_PASSWORDS, PASSWORD_ISSUE_MESSAGES, checkNewPassword } from '@/lib/password-policy';

/** Same list as the backend (`PasswordPolicy`); lives in `lib/password-policy.ts`. */
export const COMMON_PASSWORDS: readonly string[] = SHARED_COMMON_PASSWORDS;

/**
 * Password rule for sign-up, reset and invitation: the shared `checkNewPassword`
 * (8+ characters, at most 72 UTF-8 bytes, not a common password). Email non-collision is verified in form schemas.
 */
export const passwordSchema = z.string().superRefine((value, ctx) => {
  for (const issue of checkNewPassword(value)) {
    ctx.addIssue({ code: 'custom', message: PASSWORD_ISSUE_MESSAGES[issue] });
  }
});

export const requiredText = (label: string) => z.string().trim().min(1, `Nhập ${label.toLowerCase()}`);
