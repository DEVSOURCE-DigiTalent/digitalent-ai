import { useState } from 'react';
import { useCurrentUser } from './use-current-user';

const PHONE = '(max-width: 520px)';
const storageKey = (userId: string | null) => `dt-assistant-dock:${userId ?? 'guest'}`;

/** What this account last chose; before any choice the button starts tucked on phones, where it covers the most. */
function readTucked(userId: string | null): boolean {
  try {
    const stored = localStorage.getItem(storageKey(userId));
    if (stored) return stored === 'in';
  } catch {
    // Storage blocked: use the default for this screen size.
  }
  return window.matchMedia?.(PHONE).matches ?? false;
}

/** Whether the assistant button is tucked into the screen edge, remembered per account on this device. */
export function useAssistantDock(): { tucked: boolean; setTucked: (tucked: boolean) => void } {
  const userId = useCurrentUser((s) => s.user?.id ?? null);
  const [choice, setChoice] = useState(() => ({ userId, tucked: readTucked(userId) }));
  // Another account signed in within this tab: read its own choice.
  if (choice.userId !== userId) setChoice({ userId, tucked: readTucked(userId) });

  const setTucked = (tucked: boolean) => {
    setChoice({ userId, tucked });
    try {
      localStorage.setItem(storageKey(userId), tucked ? 'in' : 'out');
    } catch {
      // Storage blocked: the choice still holds until the page is reloaded.
    }
  };

  return { tucked: choice.tucked, setTucked };
}
