import { z } from 'zod';
import commonPasswords from '@/lib/common-passwords.json';

/** Same list as the backend (`PasswordPolicy`): `src/lib/common-passwords.json`, kept equal by a backend test. */
export const COMMON_PASSWORDS: readonly string[] = commonPasswords;

/**
 * Standard password policy: At least 8 characters, up to 128 characters,
 * blocks common passwords. Email non-collision is verified in form schemas.
 */
export const passwordSchema = z
  .string()
  .min(8, 'Mật khẩu cần ít nhất 8 ký tự')
  .max(128, 'Mật khẩu tối đa 128 ký tự')
  .refine(
    (value) => !COMMON_PASSWORDS.includes(value.toLowerCase().trim()),
    'Mật khẩu quá phổ biến, vui lòng chọn mật khẩu an toàn hơn',
  );

export const requiredText = (label: string) => z.string().trim().min(1, `Nhập ${label.toLowerCase()}`);
