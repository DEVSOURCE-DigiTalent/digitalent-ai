import { describe, expect, it } from 'vitest';
import {
  PASSWORD_ISSUE_MESSAGES,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  checkNewPassword,
  utf8Bytes,
} from '../password-policy';

describe('checkNewPassword', () => {
  it('has the same limits as the backend PasswordPolicy', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(PASSWORD_MAX_BYTES).toBe(72);
  });

  it('accepts_72_bytes', () => {
    expect(checkNewPassword('a'.repeat(72))).toEqual([]);
  });

  it('rejects_73_bytes', () => {
    expect(checkNewPassword('a'.repeat(73))).toEqual(['LENGTH']);
  });

  it('counts_accented_chars_as_bytes', () => {
    // "ệ" is 3 bytes in UTF-8: 24 of them are exactly 72 bytes, 25 are 75.
    expect(utf8Bytes('ệ')).toBe(3);
    expect(checkNewPassword('ệ'.repeat(24))).toEqual([]);
    expect(checkNewPassword('ệ'.repeat(25))).toEqual(['LENGTH']);
  });

  it('rejects_7_chars', () => {
    expect(checkNewPassword('abcdefg')).toEqual(['LENGTH']);
    expect(checkNewPassword('abcdefgh')).toEqual([]);
  });

  it('ignores surrounding spaces when counting the minimum, like the backend', () => {
    expect(checkNewPassword('  abcdef  ')).toEqual(['LENGTH']);
  });

  it('rejects_common', () => {
    expect(checkNewPassword('Password1')).toEqual(['COMMON']);
    expect(checkNewPassword(' matkhau1 ')).toEqual(['COMMON']);
  });

  it('rejects_email_equal_ignoring_case', () => {
    expect(checkNewPassword('Nguyen.Van@Acme.vn', { email: 'nguyen.van@acme.vn' })).toEqual(['SAME_AS_EMAIL']);
    expect(checkNewPassword('Nguyen.Van@Acme.vn', { email: 'other@acme.vn' })).toEqual([]);
    expect(checkNewPassword('Nguyen.Van@Acme.vn', { email: '' })).toEqual([]);
  });

  it('rejects_same_as_current', () => {
    expect(checkNewPassword('Khac-Mat-Khau-9', { current: 'Khac-Mat-Khau-9' })).toEqual(['SAME_AS_CURRENT']);
    expect(checkNewPassword('Khac-Mat-Khau-9', { current: 'khac-mat-khau-9' })).toEqual([]);
    expect(checkNewPassword('Khac-Mat-Khau-9', { current: '' })).toEqual([]);
  });

  it('returns_all_issues_in_stable_order', () => {
    // No common password is shorter than 8, so LENGTH and COMMON never meet; each pair is checked in order.
    expect(checkNewPassword('abc', { email: 'abc', current: 'abc' })).toEqual(['LENGTH', 'SAME_AS_EMAIL', 'SAME_AS_CURRENT']);
    expect(checkNewPassword('12345678', { email: '12345678', current: '12345678' })).toEqual([
      'COMMON',
      'SAME_AS_EMAIL',
      'SAME_AS_CURRENT',
    ]);
  });

  it('has one message per issue, with no dash characters', () => {
    expect(Object.keys(PASSWORD_ISSUE_MESSAGES).sort()).toEqual(['COMMON', 'LENGTH', 'SAME_AS_CURRENT', 'SAME_AS_EMAIL']);
    for (const message of Object.values(PASSWORD_ISSUE_MESSAGES)) expect(message).not.toMatch(/[–—]/);
  });
});
