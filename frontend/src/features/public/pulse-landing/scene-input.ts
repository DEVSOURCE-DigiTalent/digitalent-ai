/** Keys pressed in a form field or its list belong to the field, not to the scenes of the landing page. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable="true"], [role="listbox"], [aria-haspopup="listbox"]') !== null
  );
}

/** An open list scrolls by itself: neither the wheel nor a swipe over it turns the scene. */
export function isListScroll(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[role="listbox"]') !== null;
}
