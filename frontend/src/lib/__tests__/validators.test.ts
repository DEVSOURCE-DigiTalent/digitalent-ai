import { describe, expect, it } from 'vitest';
import { isEmail, isVnPhone, MAX_EMAIL_LENGTH } from '../validators';

describe('isEmail', () => {
  it.each(['a@b.vn', 'nguoi.dung+tag@congty.com.vn', ' owner@digitalent.ai '])('accepts %s', (value) => {
    expect(isEmail(value)).toBe(true);
  });

  it.each(['', '   ', 'a@b', 'a@', '@b.vn', 'two words@b.vn', 'a@b@c.vn', 'a@.vn'])('rejects "%s"', (value) => {
    expect(isEmail(value)).toBe(false);
  });

  it('rejects an address longer than the column and the API allow', () => {
    const local = 'a'.repeat(MAX_EMAIL_LENGTH - '@b.vn'.length);
    expect(isEmail(`${local}@b.vn`)).toBe(true);
    expect(isEmail(`${local}a@b.vn`)).toBe(false);
  });
});

describe('isVnPhone', () => {
  it.each(['0912345678', '+84912345678', '(028) 3822 1234', '091.234.5678', '091-234-5678'])('accepts %s', (value) => {
    expect(isVnPhone(value)).toBe(true);
  });

  it.each(['', '12345', 'abcdefghij', '0912 345 67x', '1'.repeat(31)])('rejects "%s"', (value) => {
    expect(isVnPhone(value)).toBe(false);
  });
});
