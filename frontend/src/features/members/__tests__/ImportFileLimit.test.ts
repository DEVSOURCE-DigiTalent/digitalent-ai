import { describe, expect, it } from 'vitest';
import { IMPORT_FILE_TOO_LARGE, MAX_IMPORT_FILE_BYTES, importFileError } from '../utils/employee-import-helper';
import { readParticipantFile } from '@/features/trial-program/lib/participant-file';

const fileOfSize = (bytes: number, name = 'nhan-vien.csv') =>
  ({ name, size: bytes, text: async () => 'Họ tên,Email\nAn,an@congty.vn' }) as unknown as File;

describe('import file size', () => {
  it('says the file is too large above 5 MB', () => {
    expect(MAX_IMPORT_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(IMPORT_FILE_TOO_LARGE).toBe('Tệp quá lớn (tối đa 5 MB).');
    expect(importFileError(fileOfSize(MAX_IMPORT_FILE_BYTES + 1))).toBe(IMPORT_FILE_TOO_LARGE);
  });

  it('accepts a file of exactly 5 MB and a small one', () => {
    expect(importFileError(fileOfSize(MAX_IMPORT_FILE_BYTES))).toBeNull();
    expect(importFileError(fileOfSize(1024))).toBeNull();
  });

  it('is enforced by the trial survey reader before it opens the file', async () => {
    await expect(readParticipantFile(fileOfSize(MAX_IMPORT_FILE_BYTES + 1))).rejects.toThrow(IMPORT_FILE_TOO_LARGE);
    await expect(readParticipantFile(fileOfSize(MAX_IMPORT_FILE_BYTES + 1, 'a.xlsx'))).rejects.toThrow(IMPORT_FILE_TOO_LARGE);
  });
});
