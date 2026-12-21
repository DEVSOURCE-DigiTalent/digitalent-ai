import { describe, expect, it } from 'vitest';
import { hasDangerousScheme, safeHref } from '../safe-url';

describe('safeHref', () => {
  it.each([
    ['/enterprise/dashboard?x=1', '/enterprise/dashboard?x=1'],
    ['/', '/'],
    ['https://app.example.com/a', 'https://app.example.com/a'],
    ['HTTP://APP.EXAMPLE.COM/a', 'HTTP://APP.EXAMPLE.COM/a'],
    ['http://localhost:5173/x', 'http://localhost:5173/x'],
    ['  https://app.example.com/a  ', 'https://app.example.com/a'],
  ])('keeps %j as a link', (input, expected) => {
    expect(safeHref(input)).toBe(expected);
  });

  it.each([
    'JaVaScRiPt:alert(1)',
    ' javascript:x',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    '//evil.example/x',
    '/\\evil.example/x',
    '\\\\evil.example\\x',
    'data:text/html,x',
    'vbscript:x',
    'file:///etc/passwd',
    'ftp://example.com/x',
    'trang cá nhân',
    'example.com/x',
    'https://',
    '',
    '   ',
  ])('gives no link for %j', (input) => {
    expect(safeHref(input)).toBeUndefined();
  });

  it('gives no link for null and undefined', () => {
    expect(safeHref(null)).toBeUndefined();
    expect(safeHref(undefined)).toBeUndefined();
  });
});

describe('hasDangerousScheme', () => {
  it.each([
    'javascript:alert(1)',
    '  JaVaScRiPt:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,x',
    'vbscript:x',
    'file:///etc/passwd',
    'blob:https://x/y',
  ])('flags %j', (input) => {
    expect(hasDangerousScheme(input)).toBe(true);
  });

  it.each([
    'Trang Lộ trình, khi bấm Bắt đầu khóa An toàn thông tin',
    'Lỗi: không mở được bài',
    'Trang chủ: nút Đăng nhập',
    '/enterprise/me/courses',
    'https://app.example.com/a',
    '',
    null,
    undefined,
  ])('lets %j through', (input) => {
    expect(hasDangerousScheme(input)).toBe(false);
  });
});
