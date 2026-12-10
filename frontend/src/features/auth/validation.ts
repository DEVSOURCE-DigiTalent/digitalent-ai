import { z } from 'zod';

export const COMMON_PASSWORDS = [
  '12345678',
  '123456789',
  '1234567890',
  '123456789012',
  '1234567890123',
  'matkhau1',
  'matkhau12',
  'matkhau123',
  'matkhau12345',
  'matkhau123456',
  'password',
  'password1',
  'password12',
  'password1234',
  'password12345',
  'qwertyui',
  'qwertyuiop',
  'qwertyuiop12',
  '11111111',
  '111111111111',
  '00000000',
  '000000000000',
];

/** Most bytes (UTF-8) of a password: all BCrypt reads on the server, so a longer one is refused, not cut. */
export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_LENGTH_MESSAGE = 'Mật khẩu cần từ 8 ký tự và tối đa 72 byte (chữ có dấu chiếm 2–3 byte).';

/** UTF-8 size of a password: a letter with a Vietnamese mark takes 2–3 bytes. */
export const passwordBytes = (value: string) => new TextEncoder().encode(value).length;
export const isPasswordTooLong = (value: string) => passwordBytes(value) > PASSWORD_MAX_BYTES;

/**
 * One password rule for every form (server `PasswordPolicy`): at least 8 characters, at most 72 bytes,
 * not a common password. Email non-collision is verified in form schemas.
 */
export const passwordSchema = z
  .string()
  .min(8, 'Mật khẩu cần ít nhất 8 ký tự')
  .refine((value) => !isPasswordTooLong(value), PASSWORD_LENGTH_MESSAGE)
  .refine(
    (value) => !COMMON_PASSWORDS.includes(value.toLowerCase().trim()),
    'Mật khẩu quá phổ biến, vui lòng chọn mật khẩu an toàn hơn',
  );

export const requiredText = (label: string) => z.string().trim().min(1, `Nhập ${label.toLowerCase()}`);
