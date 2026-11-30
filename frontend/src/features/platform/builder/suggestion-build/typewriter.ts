/**
 * Types out real HTML already in the page: the text nodes of `root` are emptied, then filled again a few characters at
 * a time; a block (paragraph, list item, heading) shows up only once its first character is typed, so no empty bullet
 * or blank paragraph waits ahead of the text. The caret follows the last character written.
 */
export interface Typewriter {
  /** Characters to type. */
  readonly total: number;
  /** Shows the first `count` characters; returns the caret element, placed right after them. */
  show(count: number): HTMLElement;
  /** Everything back as it was, caret removed. */
  finish(): void;
}

const BLOCKS = new Set(['P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE', 'TR']);

export function prepareTypewriter(root: HTMLElement, caretClass = 'ai-build-caret'): Typewriter {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; text: string; blocks: HTMLElement[] }[] = [];
  const waiting = new Set<HTMLElement>();
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    const node = current as Text;
    // Spacing between blocks is not typed: it stays, blocks are hidden until their text starts
    if (!node.data.trim()) continue;
    const blocks: HTMLElement[] = [];
    for (let el = node.parentElement; el && el !== root; el = el.parentElement) {
      if (BLOCKS.has(el.tagName)) blocks.push(el);
    }
    nodes.push({ node, text: node.data, blocks });
    node.data = '';
  }
  for (const el of root.querySelectorAll<HTMLElement>([...BLOCKS].join(','))) {
    el.dataset.typeWait = '';
    waiting.add(el);
  }

  const caret = root.ownerDocument.createElement('span');
  caret.className = caretClass;
  caret.setAttribute('aria-hidden', 'true');
  const total = nodes.reduce((sum, n) => sum + n.text.length, 0);

  const reveal = (blocks: HTMLElement[]) => {
    for (const el of blocks) {
      if (waiting.delete(el)) delete el.dataset.typeWait;
    }
  };

  return {
    total,
    show(count) {
      const target = Math.max(0, Math.min(total, Math.floor(count)));
      let left = target;
      let last: Text | null = null;
      for (const entry of nodes) {
        const take = Math.min(entry.text.length, left);
        const next = entry.text.slice(0, take);
        if (entry.node.data !== next) entry.node.data = next;
        if (take > 0) {
          reveal(entry.blocks);
          last = entry.node;
        }
        left -= take;
        if (left <= 0 && take < entry.text.length) break;
      }
      if (last) last.after(caret);
      else if (!caret.isConnected) root.prepend(caret);
      return caret;
    },
    finish() {
      for (const entry of nodes) entry.node.data = entry.text;
      reveal([...waiting]);
      caret.remove();
    },
  };
}
