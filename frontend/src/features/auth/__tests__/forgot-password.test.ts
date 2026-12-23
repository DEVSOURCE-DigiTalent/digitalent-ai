import { describe, expect, it } from 'vitest';
import { mailboxFor, resendLabel } from '../forgot-password';

describe('mailboxFor', () => {
  it('opens Gmail for a Gmail address, whatever the case or spaces', () => {
    expect(mailboxFor('  An.Nguyen@Gmail.com ')?.name).toBe('Gmail');
  });

  it('knows Outlook and Yahoo addresses', () => {
    expect(mailboxFor('a@hotmail.com')?.name).toBe('Outlook');
    expect(mailboxFor('a@yahoo.com.vn')?.name).toBe('Yahoo Mail');
  });

  it('gives no shortcut for a company domain or a malformed address', () => {
    expect(mailboxFor('ke.toan@thienphucfood.com.vn')).toBeNull();
    expect(mailboxFor('khong-co-a-cong')).toBeNull();
  });
});

describe('resendLabel', () => {
  it('counts down in minutes and seconds', () => {
    expect(resendLabel(60)).toBe('Gửi lại sau 1:00');
    expect(resendLabel(9)).toBe('Gửi lại sau 0:09');
  });

  it('offers to send again once the minute is over', () => {
    expect(resendLabel(0)).toBe('Gửi lại liên kết');
    expect(resendLabel(-3)).toBe('Gửi lại liên kết');
  });
});
