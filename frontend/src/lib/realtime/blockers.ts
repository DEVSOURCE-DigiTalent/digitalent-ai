/** When the screen must not be reloaded under the user's hands. */
const holds = new Set<symbol>();

/** For a page with unsaved changes; call the returned function to release. */
export function holdRealtime(): () => void {
  const hold = Symbol('realtime-hold');
  holds.add(hold);
  return () => { holds.delete(hold); };
}

const FIELDS = 'textarea, select, [contenteditable="true"], input:not([type="hidden"]):not([type="search"])';
const NOT_TYPED = new Set(['search', 'checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color', 'hidden']);

function isTypingIn(element: Element): boolean {
  if (element instanceof HTMLTextAreaElement) return true;
  if (element.closest('[contenteditable="true"]')) return true;
  // A lone filter box outside a form does not hold anything back: its page is a list that should stay fresh.
  return element instanceof HTMLInputElement && !NOT_TYPED.has(element.type) && element.form !== null;
}

/** Modal dialogs only: a floating panel such as the assistant stays open for a long time and must not freeze the page. */
function hasOpenFormDialog(doc: Document): boolean {
  return Array.from(doc.querySelectorAll('[aria-modal="true"], dialog[open]')).some(
    (dialog) => !dialog.closest('[hidden], [aria-hidden="true"], [inert]') && dialog.querySelector(FIELDS) !== null,
  );
}

export function isRefreshBlocked(doc: Document = document): boolean {
  if (doc.visibilityState === 'hidden' || holds.size > 0) return true;
  const active = doc.activeElement;
  return (active !== null && isTypingIn(active)) || hasOpenFormDialog(doc);
}
