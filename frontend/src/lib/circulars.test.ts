import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CircularContent } from '@/services/platform-circulars.service';
import {
  CircularFileError,
  bacLabel,
  circularCounts,
  circularFile,
  circularFileName,
  circularName,
  circularProblems,
  emptyContent,
  competencyNotes,
  levelBacs,
  newCompetency,
  newLevel,
  outcomesFromText,
  parseCircularFile,
} from './circulars';

/** One domain, one competency with requirements at bậc 1–6 (every bậc the course levels cover). */
function small(): CircularContent {
  const content = emptyContent();
  content.domains.push({
    number: 1,
    name: 'Dữ liệu',
    competencies: [{
      code: '1.1',
      name: 'Tìm kiếm',
      description: '',
      levels: [1, 2, 3, 4, 5, 6].map((bac) => ({ bac, tier: 'Bậc', context: '', outcomes: [`Yêu cầu ${bac}`] })),
    }],
  });
  return content;
}

describe('circular rules (mirror of CircularRules.cs)', () => {
  it('names a circular from its number', () => {
    expect(circularName(' 02/2025/TT-BGDĐT ')).toBe('Thông tư 02/2025/TT-BGDĐT');
    expect(circularName('Thông tư 05/2027/TT-BGDĐT')).toBe('Thông tư 05/2027/TT-BGDĐT');
    expect(circularFileName('02/2025/TT-BGDĐT')).toBe('thong-tu-02-2025-tt-bgddt.json');
  });

  it('starts empty on the course levels of Circular 02', () => {
    const content = emptyContent();
    expect([1, 2, 3].map((l) => levelBacs(content, l))).toEqual([[1, 2], [3, 4], [5, 6]]);
    expect(circularProblems(content)).toEqual([expect.objectContaining({ severity: 'GAP', message: 'Thông tư chưa có miền năng lực nào.' })]);
  });

  it('tells errors (no save) from gaps (no publishing) and warnings', () => {
    const content = small();
    content.domains[0].competencies.push({ code: '2.1', name: '', description: '', levels: [] });
    content.domains[0].competencies.push({ code: '1.1', name: 'Trùng', description: '', levels: [] });
    content.domains[0].competencies[0].levels[3].outcomes = ['   '];
    const problems = circularProblems(content);

    expect(problems.filter((p) => p.severity === 'ERROR').map((p) => p.message)).toEqual(expect.arrayContaining([
      'Có hai năng lực cùng mã 1.1.',
      'Năng lực 2.1 nằm trong miền 1 nên mã phải bắt đầu bằng 1.',
    ]));
    expect(problems).toContainEqual(expect.objectContaining({ severity: 'GAP', competency: '1.1', bac: 4 }));
    expect(problems).toContainEqual(expect.objectContaining({ severity: 'GAP', competency: '2.1', message: 'Năng lực 2.1 chưa có tên.' }));
    expect(problems.find((p) => p.severity === 'WARNING')?.message).toMatch(/M2, M3, M4, M5, M6/);
  });

  it('only asks for requirements at the bậc the course levels cover', () => {
    const content = small();
    content.systemLevels['3'].bac = [5];
    content.domains[0].competencies[0].levels = content.domains[0].competencies[0].levels.filter((l) => l.bac !== 6);
    expect(circularProblems(content).filter((p) => p.severity !== 'WARNING')).toEqual([]);
    expect(newCompetency(content, 1).code).toBe('1.2');
    expect(newCompetency(content, 1).levels.map((l) => l.bac)).toEqual([1, 2, 3, 4, 5]);
  });

  it('words a new level like the rest of the circular at that bậc', () => {
    const content = small();
    content.domains[0].competencies[0].levels[2] = { bac: 3, tier: 'Trung cấp', context: 'Với các vấn đề đơn giản, người học có thể:', outcomes: ['x'] };
    expect(newLevel(content, 3)).toEqual({ bac: 3, tier: 'Trung cấp', context: 'Với các vấn đề đơn giản, người học có thể:', outcomes: [] });
    // Nothing written at that bậc yet: the course level's name, no context.
    expect(newLevel(emptyContent(), 5)).toEqual({ bac: 5, tier: 'Nâng cao', context: '', outcomes: [] });
  });

  it('says the missing requirements of a competency once', () => {
    const content = small();
    content.domains[0].competencies[0].levels.splice(1, 3);
    const notes = competencyNotes(circularProblems(content).filter((p) => p.competency === '1.1'));
    expect(notes).toEqual([{ severity: 'GAP', message: 'Chưa có yêu cầu cần đạt ở bậc 2, 3, 4.' }]);
  });

  it('labels bậc and reads requirements one per line', () => {
    expect(bacLabel([3, 4])).toBe('3–4');
    expect(bacLabel([3, 5])).toBe('3, 5');
    expect(bacLabel([4])).toBe('4');
    expect(outcomesFromText('  Một \n\n Hai\r\n')).toEqual(['Một', 'Hai']);
  });
});

describe('circular JSON file', () => {
  it('reads the file the backend shipped with Circular 02 as a complete circular', () => {
    const text = readFileSync(resolve(process.cwd(), '../backend/src/DigiTalent.Infrastructure/AI/Frameworks/tt02-2025-framework.json'), 'utf8');
    const { info, content } = parseCircularFile(text);
    expect(info.documentNumber).toBe('02/2025/TT-BGDĐT');
    expect(info.title).toBe('Khung năng lực số cho người học');
    expect(circularCounts(content)).toEqual({ domains: 6, competencies: 24, outcomes: 421 });
    expect(circularProblems(content).filter((p) => p.severity !== 'WARNING')).toEqual([]);
  });

  it('writes a file it can read back, identity included', () => {
    const content = small();
    const text = circularFile({
      documentNumber: '05/2027/TT-BGDĐT', title: 'Sửa đổi', issuer: 'Bộ GD&ĐT', issuedOn: '2027-02-01', effectiveOn: '2027-03-15', changeNote: 'Thêm 1.2', content,
    });
    const back = parseCircularFile(text);
    expect(back.info).toEqual({ documentNumber: '05/2027/TT-BGDĐT', title: 'Sửa đổi', issuer: 'Bộ GD&ĐT', issuedOn: '2027-02-01', effectiveOn: '2027-03-15', changeNote: 'Thêm 1.2' });
    expect(back.content.domains).toEqual(content.domains.map((d) => ({ ...d, overview: null, description: null })));
  });

  it('says what is wrong with a file instead of importing it', () => {
    expect(() => parseCircularFile('{ not json')).toThrow(CircularFileError);
    expect(() => parseCircularFile('[]')).toThrow('File JSON phải là một đối tượng { … }.');
    expect(() => parseCircularFile('{"systemLevels":{}}')).toThrow('File chưa có danh sách miền năng lực ("domains").');
  });
});
