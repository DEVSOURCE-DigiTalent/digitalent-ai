import { describe, expect, it } from 'vitest';
import { nextDraftName, versionName, versionNameOf } from './version-name';

describe('version names', () => {
  it('names a published version by its number and a draft after the version it copies', () => {
    const all = [
      { versionNo: 1, status: 'CURRENT', basedOnVersionNo: null },
      { versionNo: 2, status: 'DRAFT', basedOnVersionNo: 1 },
      { versionNo: 3, status: 'DRAFT', basedOnVersionNo: 1 },
    ];
    expect(versionName(all[0]!, all)).toBe('1');
    expect(versionName(all[1]!, all)).toBe('1.1');
    expect(versionName(all[2]!, all)).toBe('1.2');
    expect(nextDraftName(all, 1)).toBe('1.3');
    expect(versionName({ versionNo: 4, status: 'DRAFT', basedOnVersionNo: null }, all)).toBe('4');
  });

  it('starts again at .1 for a newly published version, whatever older drafts are open', () => {
    // 1.1 was published as version 2; draft 1.2 (number 3) and 1.3 (number 4) are still open.
    const all = [
      { versionNo: 1, status: 'RETIRED', basedOnVersionNo: null },
      { versionNo: 2, status: 'CURRENT', basedOnVersionNo: 1 },
      { versionNo: 3, status: 'DRAFT', basedOnVersionNo: 1 },
      { versionNo: 4, status: 'DRAFT', basedOnVersionNo: 1 },
    ];
    expect(versionNameOf(2, all)).toBe('2');
    expect(versionNameOf(3, all)).toBe('1.2');
    expect(versionNameOf(4, all)).toBe('1.3');
    expect(nextDraftName(all, 2)).toBe('2.1');
    const withNew = [...all, { versionNo: 5, status: 'DRAFT', basedOnVersionNo: 2 }];
    expect(versionNameOf(5, withNew)).toBe('2.1');
    expect(versionNameOf(null, all)).toBe('—');
    expect(versionNameOf(9, all)).toBe('9');
  });

  it("keeps a draft's name when publishing moves its number", () => {
    // 1.1 (number 2) and 1.2 (number 3) were opened; 1.2 was published as version 2, so 1.1 moved to number 4.
    const all = [
      { versionNo: 1, status: 'RETIRED', basedOnVersionNo: null, createdAt: '2026-12-01T08:00:00Z' },
      { versionNo: 2, status: 'CURRENT', basedOnVersionNo: 1, createdAt: '2026-12-20T09:05:00Z' },
      { versionNo: 4, status: 'DRAFT', basedOnVersionNo: 1, createdAt: '2026-12-20T09:00:00Z' },
    ];
    expect(versionNameOf(4, all)).toBe('1.1');
    expect(versionNameOf(2, all)).toBe('2');
    expect(nextDraftName(all, 2)).toBe('2.1');
  });

  it('closes the gap when a draft is deleted', () => {
    const all = [
      { versionNo: 1, status: 'CURRENT', basedOnVersionNo: null },
      { versionNo: 2, status: 'DRAFT', basedOnVersionNo: 1 },
      { versionNo: 4, status: 'DRAFT', basedOnVersionNo: 1 },
    ];
    expect(versionNameOf(4, all)).toBe('1.2');
    expect(nextDraftName(all, 1)).toBe('1.3');
  });
});
