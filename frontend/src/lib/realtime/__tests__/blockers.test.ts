import { afterEach, describe, expect, it } from 'vitest';
import { holdRealtime, isRefreshBlocked } from '@/lib/realtime/blockers';

const show = (html: string) => { document.body.innerHTML = html; };
const focus = (selector: string) => { document.querySelector<HTMLElement>(selector)!.focus(); };

describe('isRefreshBlocked', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('lets an ordinary page refresh, also while a search box outside a form has focus', () => {
    show('<input type="search" id="q" /><input id="filter" /><button id="b">x</button>');
    expect(isRefreshBlocked()).toBe(false);
    focus('#q');
    expect(isRefreshBlocked()).toBe(false);
    focus('#filter');
    expect(isRefreshBlocked()).toBe(false);
  });

  it('waits while the user is typing in a form field or a text area', () => {
    show('<form><input id="name" /><input type="checkbox" id="c" /></form><textarea id="t"></textarea>');
    focus('#name');
    expect(isRefreshBlocked()).toBe(true);
    focus('#t');
    expect(isRefreshBlocked()).toBe(true);
    focus('#c');
    expect(isRefreshBlocked()).toBe(false);
  });

  it('waits while a modal with fields is open, not for a read-only modal or a floating panel', () => {
    show('<div role="dialog" aria-modal="true"><p>Chi tiết</p></div><div role="dialog"><textarea></textarea></div>');
    expect(isRefreshBlocked()).toBe(false);
    show('<div role="dialog" aria-modal="true"><select><option>a</option></select></div>');
    expect(isRefreshBlocked()).toBe(true);
    show('<div aria-hidden="true"><div role="dialog" aria-modal="true"><input /></div></div>');
    expect(isRefreshBlocked()).toBe(false);
  });

  it('waits while a page holds it because of unsaved changes', () => {
    const release = holdRealtime();
    expect(isRefreshBlocked()).toBe(true);

    release();

    expect(isRefreshBlocked()).toBe(false);
  });
});
