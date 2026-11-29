/**
 * The named cursors over the suggestion box. Builders say where a cursor should be each frame (the corner of a box
 * being drawn, the caret of a line being typed); the layer eases each cursor there, and parks the cursors nobody is
 * using just behind the one at work, in the space below the line being written (still empty while it is typed).
 * Positions are in pixels from the top left of the box.
 */
export type BuildCursorId = 'writer' | 'editor' | 'quiz';

export const BUILD_CURSORS: readonly { id: BuildCursorId; name: string; color: string }[] = [
  { id: 'writer', name: 'Soạn bài', color: '#0f8f84' },
  { id: 'editor', name: 'Biên tập', color: '#7c6cf0' },
  { id: 'quiz', name: 'Ra câu hỏi', color: '#c27803' },
];

type Spot = { x: number; y: number; pressing: boolean; at: number };

export class CursorLayer {
  private readonly targets = new Map<BuildCursorId, Spot>();
  private readonly current = new Map<BuildCursorId, { x: number; y: number }>();
  private readonly elements = new Map<BuildCursorId, HTMLElement>();
  private board: HTMLElement | null = null;
  private anchorX = 24;
  private anchorY = 24;
  private lastId: BuildCursorId | null = null;
  private leaving = false;

  attach(board: HTMLElement | null) {
    this.board = board;
  }

  register(id: BuildCursorId, element: HTMLElement | null) {
    if (element) this.elements.set(id, element);
    else this.elements.delete(id);
  }

  /** A point in the box from an element's box: `end` = right edge at mid-height (a caret), `corner` = bottom right. */
  pointOf(element: Element, where: 'end' | 'corner' | 'start' = 'end', dx = 0, dy = 0): { x: number; y: number } | null {
    if (!this.board) return null;
    const b = this.board.getBoundingClientRect();
    const r = element.getBoundingClientRect();
    const x = where === 'start' ? r.left : r.right;
    const y = where === 'corner' ? r.bottom : where === 'start' ? r.top : r.top + r.height / 2;
    return { x: x - b.left + dx, y: y - b.top + dy };
  }

  /** Where the cursor should be now. */
  aim(id: BuildCursorId, point: { x: number; y: number } | null, pressing = false) {
    if (!point) return;
    this.targets.set(id, { ...point, pressing, at: performance.now() });
    this.anchorX = point.x;
    this.anchorY = point.y;
    this.lastId = id;
    this.leaving = false;
  }

  /** Every cursor heads off the top right (the work is done). */
  leave() {
    this.leaving = true;
  }

  /** One animation frame: ease towards the targets, park the idle ones. */
  tick(now = performance.now()) {
    const width = this.board?.clientWidth ?? 600;
    let idle = 0;
    BUILD_CURSORS.forEach(({ id }, i) => {
      const element = this.elements.get(id);
      if (!element) return;
      const spot = this.targets.get(id);
      const busy = spot && now - spot.at < 160;
      let goal: { x: number; y: number };
      if (this.leaving) goal = { x: width + 60, y: -40 - i * 18 };
      else if (busy) goal = spot;
      else {
        // Questions are short lines: wait in the empty right part of the card. Pages: just below the line being
        // typed, which is still empty. Name tags (~90 px) stay inside the box and do not overlap each other.
        const k = idle++;
        goal = this.lastId === 'quiz'
          ? { x: Math.max(12, width - 230 + k * 110), y: this.anchorY - 8 + k * 6 }
          : { x: Math.min(width - 120, Math.max(12, this.anchorX + 48 + k * 58)), y: this.anchorY + 26 + k * 26 };
      }
      const from = this.current.get(id) ?? { x: goal.x, y: goal.y + 30 };
      const ease = this.leaving ? 0.12 : busy ? 0.45 : 0.12;
      const next = { x: from.x + (goal.x - from.x) * ease, y: from.y + (goal.y - from.y) * ease };
      this.current.set(id, next);
      element.style.transform = `translate(${next.x}px, ${next.y}px)`;
      element.style.opacity = this.leaving ? '0' : '1';
      element.toggleAttribute('data-pressing', Boolean(busy && spot.pressing));
    });
  }
}
