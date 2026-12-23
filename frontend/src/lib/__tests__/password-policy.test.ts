import { describe, expect, it } from 'vitest';
import {
  PASSWORD_ISSUE_MESSAGES,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  checkNewPassword,
  passwordIssueText,
  passwordStrength,
  utf8Bytes,
} from '../password-policy';

describe('checkNewPassword', () => {
  it('has the same limits as the backend PasswordPolicy', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(PASSWORD_MAX_BYTES).toBe(72);
  });

  it('accepts_72_bytes', () => {
    expect(checkNewPassword('ab'.repeat(36))).toEqual([]);
  });

  it('rejects_73_bytes', () => {
    expect(checkNewPassword(`${'ab'.repeat(36)}c`)).toEqual(['LENGTH']);
  });

  it('counts_accented_chars_as_bytes', () => {
    // "ệ" is 3 bytes in UTF-8: 24 of them are exactly 72 bytes, 25 are 75.
    expect(utf8Bytes('ệ')).toBe(3);
    expect(checkNewPassword(`${'ệ'.repeat(23)}abc`)).toEqual([]);
    expect(checkNewPassword(`${'ệ'.repeat(23)}abcd`)).toEqual(['LENGTH']);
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

  it('rejects one character typed again and again, like the backend', () => {
    expect(checkNewPassword('aaaaaaaa')).toEqual(['COMMON']);
    expect(checkNewPassword(' AaAaAaAa ')).toEqual(['COMMON']);
    expect(checkNewPassword('ếếếếếếếế')).toEqual(['COMMON']);
    expect(checkNewPassword('aaaaaaab')).toEqual([]);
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

describe('passwordIssueText', () => {
  it('tells a short password from a long one', () => {
    expect(passwordIssueText('abc', 'LENGTH')).toContain('ít nhất 8 ký tự');
    expect(passwordIssueText('ế'.repeat(30), 'LENGTH')).toContain('72 byte');
    expect(passwordIssueText('password', 'COMMON')).toBe(PASSWORD_ISSUE_MESSAGES.COMMON);
  });
});

describe('passwordStrength', () => {
  it('waits for input', () => {
    expect(passwordStrength('')).toMatchObject({ score: 0, tone: 'idle', label: 'Chưa nhập' });
  });

  it('marks a password the server would refuse as not accepted, with the reason', () => {
    expect(passwordStrength('abc')).toMatchObject({ tone: 'weak', label: 'Chưa đạt', hint: 'Còn thiếu 5 ký tự' });
    expect(passwordStrength('password').issues).toEqual(['COMMON']);
    expect(passwordStrength('ế'.repeat(30)).hint).toContain('72 byte');
    expect(passwordStrength('An@acme.vn', { email: 'an@acme.vn' }).issues).toEqual(['SAME_AS_EMAIL']);
  });

  it('never blocks an allowed password, only rates it', () => {
    expect(passwordStrength('matkhauthu')).toMatchObject({ issues: [], tone: 'fair', label: 'Tạm được' });
    expect(passwordStrength('matkhau-thu9')).toMatchObject({ issues: [], tone: 'strong', label: 'Mạnh' });
    expect(passwordStrength('Matkhauthu9')).toMatchObject({ issues: [], tone: 'good', label: 'Khá' });
  });

  it('keeps a password holding the name part of the email at fair', () => {
    const rated = passwordStrength('Nguyenvan#2026', { email: 'nguyenvan@acme.vn' });
    expect(rated).toMatchObject({ issues: [], tone: 'fair', hint: 'Có tên trong email nên dễ đoán' });
  });

  it('counts accented letters and symbols as the advice expects', () => {
    expect(passwordStrength('Đà Nẵng 2026!').advice).toEqual({ mixedCase: true, digit: true, symbol: true, long: true });
  });
});
