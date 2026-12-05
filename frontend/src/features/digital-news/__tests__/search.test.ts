import { describe, expect, it } from 'vitest';
import { apiErrorCode, foldVi, highlightParts, loadRecent, pushRecent, readText, recentKey, searchWords } from '../lib/search';

const marked = (text: string, query: string) =>
  highlightParts(text, query).filter((part) => part.hit).map((part) => part.text);

describe('digital news search helpers', () => {
  it('folds Vietnamese the way the server does, keeping the length', () => {
    expect(foldVi('Đảm bảo AN TOÀN')).toBe('dam bao an toan');
    expect(foldVi('Lừa đảo').length).toBe('Lừa đảo'.length);
    expect(searchWords('  Lừa   đảo, lua!  ')).toEqual(['lua', 'dao']);
    expect(searchWords('a b c d e f g h i j')).toHaveLength(8);
  });

  it('marks the words where they start a word, accents optional, in any order', () => {
    expect(marked('Cảnh báo lừa đảo trực tuyến dịp Tết', 'dao lua')).toEqual(['lừa', 'đảo']);
    // "ai" starts no word of "Hai": nothing is marked.
    expect(marked('Hai doanh nghiệp ký kết', 'ai')).toEqual([]);
    expect(marked('Nghị quyết 57-NQ/TW về chuyển đổi số', 'nq 57')).toEqual(['57', 'NQ']);
    // The parts put back together are the text.
    expect(highlightParts('Tác tử AI', 'ai').map((part) => part.text).join('')).toBe('Tác tử AI');
    expect(highlightParts('Tin', '')).toEqual([{ text: 'Tin', hit: false }]);
  });

  it('keeps the last searches first, once each, at most six', () => {
    let list: string[] = [];
    for (const query of ['an ninh mạng', 'chatgpt', 'Lừa đảo', 'nghị quyết 57', 'EU AI Act', 'dữ liệu', 'tác tử']) {
      list = pushRecent(list, query);
    }
    expect(list).toHaveLength(6);
    expect(list[0]).toBe('tác tử');
    expect(list).not.toContain('an ninh mạng');
    // The same words typed another way move to the top instead of being added twice.
    list = pushRecent(list, '  lua   DAO ');
    expect(list[0]).toBe('lua DAO');
    expect(list.filter((item) => searchWords(item).join(' ') === 'lua dao')).toHaveLength(1);
    expect(pushRecent(list, 'a')).toEqual(list);
  });

  it('reads the recent searches of one user only, ignoring bad data', () => {
    const store = new Map<string, string>([
      [recentKey('u1'), JSON.stringify(['chatgpt', 3, 'x', 'an ninh'])],
      [recentKey('u2'), '{not json'],
    ]);
    const storage = { getItem: (key: string) => store.get(key) ?? null };
    expect(loadRecent('u1', storage)).toEqual(['chatgpt', 'an ninh']);
    expect(loadRecent('u2', storage)).toEqual([]);
    expect(loadRecent(undefined, storage)).toEqual([]);
  });

  it('reads the error code and says how much the AI read', () => {
    expect(apiErrorCode({ response: { data: { errors: [{ message: 'AI_NOT_CONFIGURED' }] } } })).toBe('AI_NOT_CONFIGURED');
    expect(apiErrorCode({ response: { data: { errors: [{ message: 'Bạn đã hỏi quá nhiều' }] } } })).toBeUndefined();
    expect(apiErrorCode(null)).toBeUndefined();
    expect(readText(18, 18)).toBe('AI đọc cả 18 tin');
    expect(readText(120, 238)).toBe('AI đọc 120 tin tiêu biểu trong 238 tin');
  });
});
