import { describe, expect, it } from 'vitest';

/** Every page source, read as text. */
const SOURCES = import.meta.glob('/src/features/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** A component that tracks unsaved input by one of these names must ask realtime to wait (useRealtimeHold). */
const TRACKS_UNSAVED = /const (dirty|isDirty|hasUnsavedChanges)\b|formState:\s*\{[^}]*\bisDirty\b|const changed = courses\.filter\(\(c\) => edits/;

const EXEMPT = new Set([
  // Password fields only: no server data ever fills them, and typing inside a form already holds refreshes.
  '/src/features/account/components/ChangePasswordCard.tsx',
  // Not on any route.
  '/src/features/competency/pages/PositionRequirementsPage.tsx',
]);

describe('editors with unsaved input', () => {
  const editors = Object.entries(SOURCES).filter(([path, source]) =>
    !path.includes('__tests__') && !path.includes('.test.') && !EXEMPT.has(path) && TRACKS_UNSAVED.test(source));

  it('finds the editors', () => {
    expect(editors.length).toBeGreaterThan(8);
  });

  it('all hold realtime refreshes while something is unsaved', () => {
    expect(editors.filter(([, source]) => !source.includes('useRealtimeHold(')).map(([path]) => path)).toEqual([]);
  });
});
