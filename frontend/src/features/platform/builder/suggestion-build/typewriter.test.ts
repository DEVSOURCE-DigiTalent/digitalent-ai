import { describe, expect, it } from 'vitest';
import { prepareTypewriter } from './typewriter';

function page() {
  const root = document.createElement('div');
  root.innerHTML = '<h3>Mục</h3>\n<p>Xin <strong>chào</strong></p>\n<ul><li>Một</li><li>Hai</li></ul>';
  return root;
}
const waiting = (root: HTMLElement) => [...root.querySelectorAll('[data-type-wait]')].map((el) => el.tagName);

describe('typing out real HTML', () => {
  it('hides every block until its first character is typed', () => {
    const root = page();
    const writer = prepareTypewriter(root);
    expect(writer.total).toBe('MụcXin chàoMộtHai'.length);
    writer.show(0);
    expect(waiting(root)).toEqual(['H3', 'P', 'UL', 'LI', 'LI']);

    const caret = writer.show(5); // "Mục" + "Xi"
    expect(root.querySelector('h3')!.textContent).toBe('Mục');
    expect(root.querySelector('p')!.textContent).toBe('Xi');
    expect(waiting(root)).toEqual(['UL', 'LI', 'LI']);
    expect(caret.previousSibling?.textContent).toBe('Xi');
  });

  it('follows the text into inline elements and list items', () => {
    const root = page();
    const writer = prepareTypewriter(root);
    writer.show('MụcXin chàoM'.length);
    expect(root.querySelector('strong')!.textContent).toBe('chào');
    expect(root.querySelectorAll('li')[0].textContent).toContain('M');
    expect(waiting(root)).toEqual(['LI']);
  });

  it('puts everything back when finished', () => {
    const root = page();
    const before = root.innerHTML;
    const writer = prepareTypewriter(root);
    writer.show(3);
    writer.finish();
    expect(root.innerHTML).toBe(before);
  });
});
