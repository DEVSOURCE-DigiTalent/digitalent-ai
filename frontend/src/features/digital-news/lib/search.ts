import type { NewsAiDirection } from '@/services/digital-news.service';

/**
 * Helpers of the search box and of the AI panel (no React). Words are compared as the server does: lower case, no
 * accents ("đ" = "d"), each word of the search at the start of a word of the text, in any order.
 */

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** One character folded the way the server folds it: "Ệ" → "e", "Đ" → "d". Same length as its input. */
function foldChar(char: string): string {
  if (char === 'đ' || char === 'Đ') return 'd';
  return char.normalize('NFD').charAt(0).toLowerCase();
}

/** The text folded character by character (indexes match the NFC text). */
export function foldVi(text: string): string {
  let folded = '';
  for (const char of text.normalize('NFC')) folded += char.length === 1 ? foldChar(char) : char;
  return folded;
}

/** The words of a search, folded, each once, at most 8. */
export function searchWords(query: string): string[] {
  const words = foldVi(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return [...new Set(words)].slice(0, 8);
}

export interface TextPart {
  text: string;
  hit: boolean;
}

/**
 * The text cut where the words of the search start a word (for `<mark>`): "Lừa đảo trực tuyến" with "lua" →
 * [Lừa][ đảo trực tuyến]. Overlapping hits merge.
 */
export function highlightParts(text: string, query: string): TextPart[] {
  const source = text.normalize('NFC');
  const words = searchWords(query);
  if (words.length === 0 || !source) return [{ text: source, hit: false }];
  const chars = Array.from(source);
  const folded = chars.map((char) => (char.length === 1 ? foldChar(char) : char));
  const flat = folded.join('');
  // Map positions of the folded string (code units) back to characters.
  const startOfChar: number[] = [];
  let offset = 0;
  for (const part of folded) {
    startOfChar.push(offset);
    offset += part.length;
  }

  const hit = new Array<boolean>(chars.length).fill(false);
  for (const word of words) {
    let from = 0;
    for (;;) {
      const at = flat.indexOf(word, from);
      if (at < 0) break;
      const index = startOfChar.indexOf(at);
      const before = index > 0 ? chars[index - 1] : '';
      if (index >= 0 && (index === 0 || !LETTER_OR_DIGIT.test(before))) {
        const end = startOfChar.indexOf(at + word.length);
        const last = end < 0 ? chars.length : end;
        for (let i = index; i < last; i++) hit[i] = true;
      }
      from = at + 1;
    }
  }

  const parts: TextPart[] = [];
  chars.forEach((char, i) => {
    const previous = parts[parts.length - 1];
    if (previous && previous.hit === hit[i]) previous.text += char;
    else parts.push({ text: char, hit: hit[i] });
  });
  return parts;
}

/* ── Recent searches: this browser only, per user ── */

const RECENT_LIMIT = 6;
export const recentKey = (userId: string | undefined) => `dt-news-search:${userId ?? 'anon'}`;

export function loadRecent(userId: string | undefined, storage: Pick<Storage, 'getItem'> = localStorage): string[] {
  try {
    const raw = storage.getItem(recentKey(userId));
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string' && item.trim().length >= 2).slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

/** The search first; the same words typed another way (accents, case) are kept once. */
export function pushRecent(list: readonly string[], query: string): string[] {
  const text = query.trim().replace(/\s+/g, ' ');
  if (text.length < 2) return [...list];
  const key = searchWords(text).join(' ');
  return [text, ...list.filter((item) => searchWords(item).join(' ') !== key)].slice(0, RECENT_LIMIT);
}

/* ── The AI panel ── */

export const DIRECTION_LABELS: Record<NewsAiDirection, string> = {
  RISING: 'Đang lên',
  NEW: 'Mới xuất hiện',
  ONGOING: 'Tiếp diễn',
  FADING: 'Đang lắng',
};

/** The machine code of a failed request (`errors[0].message`), e.g. AI_NOT_CONFIGURED. */
export function apiErrorCode(error: unknown): string | undefined {
  const data = (error as { response?: { data?: { errors?: { message?: string }[] } } } | null)?.response?.data;
  const code = data?.errors?.[0]?.message;
  return typeof code === 'string' && /^[A-Z_]+$/.test(code) ? code : undefined;
}

/** "AI đọc 120 trong 238 tin" / "AI đọc cả 18 tin". */
export function readText(read: number, total: number): string {
  return read >= total ? `AI đọc cả ${total} tin` : `AI đọc ${read} tin tiêu biểu trong ${total} tin`;
}
