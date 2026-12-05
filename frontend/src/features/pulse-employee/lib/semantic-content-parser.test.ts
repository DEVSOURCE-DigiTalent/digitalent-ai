import { describe, expect, it } from 'vitest';
import { parseGlossary, parseObjectives, parsePitfalls, parseStepper } from './semantic-content-parser';

// A "Cảnh báo bẫy dữ liệu" section written in the course builder (HTML), as a learner saw it printed with its tags.
const BUILDER_PITFALLS = '<ul><li>Gõ cả câu hỏi dài thay vì từ khóa</li><li>Lặp lại cùng một từ khóa khi kết quả chưa đúng</li>'
  + '<li>Tin kết quả đầu tiên vì xếp trên cùng</li><li>Không lưu lại nguồn</li></ul>';

describe('semantic content parser', () => {
  it('reads the items of a list written in the builder instead of printing its tags', () => {
    const items = parsePitfalls(BUILDER_PITFALLS);
    expect(items).toEqual([
      'Gõ cả câu hỏi dài thay vì từ khóa',
      'Lặp lại cùng một từ khóa khi kết quả chưa đúng',
      'Tin kết quả đầu tiên vì xếp trên cùng',
      'Không lưu lại nguồn',
    ]);
    expect(items.join(' ')).not.toContain('<');
  });

  it('leaves HTML that is more than a list to the formatted text', () => {
    // [] = the card shows the body through RichText (paragraph kept, tags rendered, not printed).
    expect(parsePitfalls('<p>Lưu ý trước khi tìm:</p><ul><li>Không lưu lại nguồn</li></ul>')).toEqual([]);
    expect(parseObjectives('<p>Học xong bạn làm được việc này.</p>')).toEqual([]);
    expect(parseStepper('<p>1. Mở trình duyệt. 2. Gõ từ khóa.</p>')).toEqual([]);
  });

  it('reads objectives, steps and terms from builder lists too', () => {
    expect(parseObjectives('<ul><li>Tìm đúng nguồn</li><li><strong>Ghi</strong> ngày truy cập</li></ul>'))
      .toEqual(['Tìm đúng nguồn', 'Ghi ngày truy cập']);
    expect(parseStepper('<ol><li>Xác định nhu cầu. Cần gì, dùng làm gì.</li><li>Chọn từ khóa</li></ol>')).toEqual([
      { step: 1, title: 'Xác định nhu cầu', text: 'Cần gì, dùng làm gì.' },
      { step: 2, title: 'Bước 2', text: 'Chọn từ khóa' },
    ]);
    expect(parseGlossary('<ul><li>Dữ liệu số (Điều 2, TT 02/2025): dữ liệu ở dạng số</li></ul>'))
      .toEqual([{ name: 'Dữ liệu số', law: 'Điều 2, TT 02/2025', definition: 'dữ liệu ở dạng số' }]);
  });

  it('keeps reading the plain-text curriculum as before', () => {
    expect(parsePitfalls('Lỗi thường gặp: gõ câu dài; tin kết quả đầu')).toEqual(['gõ câu dài', 'tin kết quả đầu']);
    expect(parseObjectives('- Tìm đúng nguồn\n- Ghi ngày truy cập')).toEqual(['Tìm đúng nguồn', 'Ghi ngày truy cập']);
  });
});
