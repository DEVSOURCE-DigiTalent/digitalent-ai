/** The AI sometimes numbers its pages ("Trang 4: …"); the builder numbers them itself. */
export function pageTitle(title: string): string {
  return title.replace(/^\s*trang\s*\d+\s*[:.\-–]\s*/i, '').trim();
}
