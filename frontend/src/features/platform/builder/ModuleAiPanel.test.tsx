import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { contentAiService, type ContentAiCircularOptions, type ModuleContentCheck, type SuggestionPiece } from '@/services/content-ai.service';
import type { CatalogCourseDetail, CatalogModule } from '@/services/platform-catalog.service';
import { CourseBuilderServiceContext, type CourseBuilderService } from './course-builder-service';
import { BlockAiNote, ModuleAiPanel, QuestionAiFlag, moduleAiInput, useModuleAi } from './ModuleAiPanel';

const module = {
  moduleId: 'm2', index: 1, title: 'Xác định nhu cầu',
  blocks: [
    { blockId: 'b1', index: 0, type: 'TEXT', bodyHtml: '<p>Bài 1</p>', asset: null, caption: null, altText: null, items: [] },
    { blockId: 'b2', index: 1, type: 'IMAGE', bodyHtml: null, asset: null, caption: null, altText: null, items: [] },
  ],
  questions: [{ questionId: 'q1', text: 'Câu có sẵn?', options: [{ optionId: 'o1', text: 'A', isCorrect: true }, { optionId: 'o2', text: 'B', isCorrect: false }] }],
} as unknown as CatalogModule;
const course = { code: 'M5-I', modules: [module] } as unknown as CatalogCourseDetail;
const competency = {
  code: '5.2', name: 'Xác định nhu cầu và giải pháp công nghệ', levelName: 'Trung cấp', bac: '3–4',
  outcomes: [{ id: '5.2-b3-1', bac: 3, text: 'Lựa chọn công cụ số' }, { id: '5.2-b3-2', bac: 3, text: 'Tùy chỉnh môi trường số' }],
};
const checkResult: ModuleContentCheck = {
  competencies: [competency], verdict: 'CAN_SUA', summary: 'Thiếu ví dụ thực tế.',
  outcomes: [
    { id: '5.2-b3-1', competencyCode: '5.2', bac: 3, text: 'Lựa chọn công cụ số', status: 'MET', evidence: 'có so sánh hai công cụ' },
    { id: '5.2-b3-2', competencyCode: '5.2', bac: 3, text: 'Tùy chỉnh môi trường số', status: 'MISSING', evidence: null },
  ],
  pages: [{ number: 1, status: 'PROBLEM', covers: ['5.2-b3-1'], notes: ['Chưa có ví dụ chọn phần mềm.'] }],
  issues: [{ kind: 'THIEU_VI_DU', detail: 'Không có ví dụ nơi làm việc.' }],
  questionProblems: [{ number: 1, problem: 'Hai đáp án cùng đúng.' }],
  suggestions: ['Thêm ví dụ chọn phần mềm bán hàng.'],
};

function Harness() {
  const edit = (fn: (v: number, c: string) => Promise<CatalogCourseDetail>) => fn(1, 'c1');
  const ai = useModuleAi(course, module, edit);
  return (
    <>
      <ModuleAiPanel ai={ai} editable moduleId={module.moduleId} />
      {module.blocks.map((b) => <BlockAiNote key={b.blockId} ai={ai} block={b} editable />)}
      {module.questions.map((q) => ai.questionFlags.get(q.questionId) && <QuestionAiFlag key={q.questionId} problem={ai.questionFlags.get(q.questionId)!} />)}
    </>
  );
}

const TT02 = { id: 'tt02', name: 'Thông tư 02/2025/TT-BGDĐT', title: 'Khung năng lực số', status: 'PUBLISHED' as const, isDefault: true, issuedOn: '2025-01-24', effectiveOn: '2025-03-11', changeNote: null };
const DRAFT = { id: 'tt05', name: 'Thông tư 05/2027/TT-BGDĐT', title: 'Sửa đổi', status: 'DRAFT' as const, isDefault: false, issuedOn: null, effectiveOn: null, changeNote: null };
/** DigiTalent staff (no company): drafts listed, the pick stays in the browser. */
const STAFF: ContentAiCircularOptions = { items: [TT02, DRAFT], company: false, canChoose: true, chosenId: null, chosenUnavailable: false, defaultId: 'tt02', effectiveId: 'tt02' };

function renderPanel(service: Partial<CourseBuilderService> = {}, circulars: ContentAiCircularOptions = STAFF) {
  if (!vi.isMockFunction(contentAiService.circulars)) vi.spyOn(contentAiService, 'circulars').mockResolvedValue(circulars);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CourseBuilderServiceContext.Provider value={service as CourseBuilderService}>
        <Harness />
      </CourseBuilderServiceContext.Provider>
    </QueryClientProvider>,
  );
}

describe('ModuleAiPanel', () => {
  afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear(); });

  it('sends the text pages and the questions of the module with its course code and position', () => {
    expect(moduleAiInput(course, module)).toEqual({
      courseCode: 'M5-I', moduleIndex: 1, moduleTitle: 'Xác định nhu cầu',
      lessons: [{ html: '<p>Bài 1</p>' }],
      questions: [{ text: 'Câu có sẵn?', options: [{ text: 'A', isCorrect: true }, { text: 'B', isCorrect: false }] }],
    });
  });

  it('marks the page and the question the AI found wrong, right under them', async () => {
    vi.spyOn(contentAiService, 'check').mockResolvedValue(checkResult);
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra theo Thông tư' }));
    const note = await screen.findByLabelText('AI nhận xét trang 1');
    expect(note).toHaveTextContent('AI · Trang 1: Cần sửa');
    expect(note).toHaveTextContent('Chưa có ví dụ chọn phần mềm.');
    expect(note).toHaveTextContent('Đáp ứng: Bậc 3 · Lựa chọn công cụ số');
    expect(screen.getByText('Hai đáp án cùng đúng.')).toBeInTheDocument();
    const result = screen.getByLabelText('Kết quả kiểm tra');
    expect(result).toHaveTextContent('Cần sửa');
    expect(result).toHaveTextContent('1 trang cần xem lại, 1 câu hỏi cần sửa');
    expect(screen.getByRole('button', { name: 'Kiểm tra lại' })).toBeInTheDocument();
  });

  it('rewrites one page and replaces it only when the author keeps the new version', async () => {
    vi.spyOn(contentAiService, 'check').mockResolvedValue(checkResult);
    const rewrite = vi.spyOn(contentAiService, 'rewritePage').mockResolvedValue({
      pageNumber: 1, title: 'Trang 1: Chọn phần mềm', html: '<p>Bản mới có ví dụ</p>', covers: [], note: 'Đã thêm ví dụ.',
    });
    const updateBlock = vi.fn().mockResolvedValue(course);
    renderPanel({ updateBlock });
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra theo Thông tư' }));
    const note = await screen.findByLabelText('AI nhận xét trang 1');
    fireEvent.click(within(note).getByRole('button', { name: 'Viết lại bằng AI' }));
    await within(note).findByText('Bản mới có ví dụ');
    expect(rewrite).toHaveBeenCalledWith(expect.objectContaining({ pageNumber: 1, notes: ['Chưa có ví dụ chọn phần mềm.'] }));
    expect(within(note).getByText(/Bản AI viết lại: Chọn phần mềm/)).toBeInTheDocument();
    expect(updateBlock).not.toHaveBeenCalled();
    fireEvent.click(within(note).getByRole('button', { name: 'Thay trang này bằng bản AI' }));
    await waitFor(() => expect(updateBlock).toHaveBeenCalledWith(1, 'c1', 'b1', { bodyHtml: '<p>Bản mới có ví dụ</p>' }));
    expect(await screen.findByText(/Đã thay trang bằng bản AI/)).toBeInTheDocument();
  });

  it('writes the suggestion in place as each page and question arrives', async () => {
    let finish: () => void = () => {};
    let send: (piece: SuggestionPiece) => void = () => {};
    vi.spyOn(contentAiService, 'suggestStream').mockImplementation((_input, onPiece) => {
      send = onPiece;
      return new Promise<void>((resolve) => { finish = resolve; });
    });
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý bằng AI' }));

    const box = await screen.findByLabelText('Gợi ý của AI');
    expect(box).toHaveTextContent('AI đang viết trang 1');
    expect(within(box).getByText('Trang gợi ý 1')).toBeInTheDocument();
    expect(screen.queryByText(/thường mất 10–40 giây/)).not.toBeInTheDocument();

    act(() => {
      send({ kind: 'start', competencies: [competency] });
      send({ kind: 'lesson', index: 0, lesson: { title: 'Trang 1: Chọn công cụ', html: '<p>Nội dung thật</p>' } });
    });
    expect(await within(box).findByText('Nội dung thật')).toBeInTheDocument();
    expect(within(box).getByText('Chọn công cụ')).toBeInTheDocument();
    expect(box).toHaveTextContent('Gợi ý của AI: 1 trang · 0 câu hỏi');
    expect(box).toHaveTextContent('AI đang viết trang 2');

    act(() => {
      send({ kind: 'question', index: 0, question: { text: 'Câu thật?', options: [{ text: 'Đúng', isCorrect: true }, { text: 'Sai', isCorrect: false }] } });
      send({ kind: 'note', note: 'Bám mức cơ bản.' });
      finish();
    });
    expect(await within(box).findByText('Câu thật?')).toBeInTheDocument();
    await waitFor(() => expect(box).not.toHaveTextContent('AI đang viết'));
    expect(within(box).getByText('Bám mức cơ bản.')).toBeInTheDocument();
    expect(within(box).queryByText(/Trang gợi ý \d/)).not.toBeInTheDocument();
  });

  it('shows an AI rewrite and a streamed page without executable markup', async () => {
    const hostile = '<p>Đề <strong>bài</strong></p><img src=x onerror="window.__xss=1"><script>window.__xss=2</script><a href="javascript:window.__xss=3">link</a>';
    vi.spyOn(contentAiService, 'check').mockResolvedValue(checkResult);
    vi.spyOn(contentAiService, 'rewritePage').mockResolvedValue({
      pageNumber: 1, title: 'Trang 1: Chọn phần mềm', html: hostile, covers: [], note: null,
    });
    vi.spyOn(contentAiService, 'suggestStream').mockImplementation(async (_input, onPiece) => {
      onPiece({ kind: 'start', competencies: [competency] });
      onPiece({ kind: 'lesson', index: 0, lesson: { title: 'Trang 1: Chọn công cụ', html: hostile } });
      onPiece({ kind: 'done' });
    });
    renderPanel({ updateBlock: vi.fn() });

    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra theo Thông tư' }));
    const note = await screen.findByLabelText('AI nhận xét trang 1');
    fireEvent.click(within(note).getByRole('button', { name: 'Viết lại bằng AI' }));
    await within(note).findByText('Thay trang này bằng bản AI', { selector: 'button' });
    const rewrite = note.querySelector('.ai-html') as HTMLElement;
    expect(rewrite).toHaveTextContent('Đề bài');

    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý bằng AI' }));
    const board = await screen.findByLabelText('Gợi ý của AI');
    await waitFor(() => expect(board.textContent).toContain('Đề bài'));

    for (const area of [rewrite, board]) {
      expect(area.querySelector('strong')).not.toBeNull();
      expect(area.querySelector('img, script')).toBeNull();
      expect(area.querySelector('a')?.hasAttribute('href')).toBe(false);
      expect(area.innerHTML).not.toMatch(/onerror|javascript:/i);
    }
  });

  it('falls back to the whole suggestion when the server cannot stream', async () => {
    vi.spyOn(contentAiService, 'suggestStream').mockRejectedValue({ response: { status: 404 } });
    const whole = vi.spyOn(contentAiService, 'suggest').mockResolvedValue({
      competencies: [competency], lessons: [{ title: 'Trang cũ', html: '<p>Cả gợi ý</p>' }], questions: [],
    });
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý bằng AI' }));

    expect(await screen.findByText('Cả gợi ý')).toBeInTheDocument();
    expect(whole).toHaveBeenCalled();
  });

  it('keeps the short waiting line for the check', async () => {
    vi.spyOn(contentAiService, 'check').mockReturnValue(new Promise(() => {}));
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra theo Thông tư' }));
    expect(await screen.findByText(/thường mất 10–40 giây/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Gợi ý của AI')).not.toBeInTheDocument();
  });

  it('adds a suggested question to the module only when the author asks', async () => {
    vi.spyOn(contentAiService, 'suggestStream').mockImplementation(async (_input, onPiece) => {
      onPiece({ kind: 'start', competencies: [competency] });
      onPiece({ kind: 'question', index: 0, question: { text: 'Câu gợi ý?', options: [{ text: 'Đúng', isCorrect: true }, { text: 'Sai', isCorrect: false }], explanation: 'Vì…' } });
      onPiece({ kind: 'done' });
    });
    const addQuestion = vi.fn().mockResolvedValue(course);
    renderPanel({ addQuestion });
    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý bằng AI' }));
    const result = await screen.findByLabelText('Gợi ý của AI');
    const add = await within(result).findByRole('button', { name: 'Thêm vào câu hỏi ôn tập' });
    expect(addQuestion).not.toHaveBeenCalled();
    fireEvent.click(add);
    await waitFor(() => expect(addQuestion).toHaveBeenCalledWith(1, 'c1', 'm2', {
      text: 'Câu gợi ý?', explanation: 'Vì…', options: [{ text: 'Đúng', isCorrect: true }, { text: 'Sai', isCorrect: false }],
    }));
    expect(await within(result).findByRole('button', { name: 'Đã thêm' })).toBeDisabled();
  });

  it('lets DigiTalent staff try a draft circular, kept in this browser and sent with each check', async () => {
    const check = vi.spyOn(contentAiService, 'check').mockResolvedValue({ ...checkResult, circular: { id: 'tt05', name: DRAFT.name, title: DRAFT.title } });
    renderPanel();
    const picker = await screen.findByLabelText('AI quét theo');
    expect(picker).toHaveValue('');
    expect(screen.getByRole('option', { name: 'Thông tư 05/2027/TT-BGDĐT · đang soạn' })).toBeInTheDocument();
    expect(screen.getByText('Chỉ trên trình duyệt này')).toBeInTheDocument();

    fireEvent.change(picker, { target: { value: 'tt05' } });
    await waitFor(() => expect(picker).toHaveValue('tt05'));
    expect(window.localStorage.getItem('dt-ai-circular')).toBe('tt05');
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra theo Thông tư' }));
    await waitFor(() => expect(check).toHaveBeenCalledWith(expect.objectContaining({ circularId: 'tt05', courseCode: 'M5-I' })));
    expect(await screen.findByText(/Kết quả theo Thông tư 05\/2027\/TT-BGDĐT/)).toBeInTheDocument();
  });

  it('saves a company choice for the whole company and lets the server use it', async () => {
    const company: ContentAiCircularOptions = { ...STAFF, items: [TT02, { ...DRAFT, status: 'PUBLISHED' }], company: true };
    const choose = vi.spyOn(contentAiService, 'chooseCircular').mockResolvedValue({ ...company, chosenId: 'tt05', effectiveId: 'tt05' });
    const check = vi.spyOn(contentAiService, 'check').mockResolvedValue({ ...checkResult, circular: { id: 'tt02', name: TT02.name, title: TT02.title } });
    renderPanel({}, company);
    const picker = await screen.findByLabelText('AI quét theo');
    expect(screen.getByText('Áp dụng cho cả công ty')).toBeInTheDocument();

    fireEvent.change(picker, { target: { value: 'tt05' } });
    await waitFor(() => expect(choose).toHaveBeenCalledWith('tt05'));
    await waitFor(() => expect(picker).toHaveValue('tt05'));
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra theo Thông tư' }));
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(check.mock.calls[0][0]).not.toHaveProperty('circularId');
    // The answer was made with another circular than the one picked now: said, not mixed up.
    expect(await screen.findByText(/khác thông tư đang chọn/)).toBeInTheDocument();
  });

  it('shows the company choice without a picker to whoever only views the courses', async () => {
    renderPanel({}, { ...STAFF, items: [TT02], company: true, canChoose: false, chosenId: 'gone', chosenUnavailable: true });
    expect(await screen.findByText('R&D chọn cho cả công ty')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'AI quét theo' })).not.toBeInTheDocument();
    expect(screen.getByText('Thông tư 02/2025/TT-BGDĐT')).toBeInTheDocument();
    expect(screen.getByText(/đã ngừng dùng, AI đang quét theo bản mặc định/)).toBeInTheDocument();
  });

  it('opens the whole circular to read, on the domain, level and competency of the module', async () => {
    const level = (bac: number) => ({ bac, tier: bac <= 2 ? 'Cơ bản' : bac <= 4 ? 'Trung cấp' : 'Nâng cao', context: 'Người học có thể:', outcomes: [`Yêu cầu bậc ${bac}`] });
    const read = vi.spyOn(contentAiService, 'circular').mockResolvedValue({
      ...TT02, documentNumber: '02/2025/TT-BGDĐT', issuer: 'Bộ GD&ĐT',
      content: {
        systemLevels: { 1: { name: 'Cơ bản', bac: [1, 2] }, 2: { name: 'Trung cấp', bac: [3, 4] }, 3: { name: 'Nâng cao', bac: [5, 6] } },
        domains: [
          { number: 1, name: 'Khai thác dữ liệu và thông tin', competencies: [{ code: '1.1', name: 'Tìm kiếm', description: '', levels: [level(1)] }] },
          { number: 5, name: 'Giải quyết vấn đề', competencies: [
            { code: '5.1', name: 'Giải quyết vấn đề kỹ thuật', description: '', levels: [1, 3, 5].map(level) },
            { code: '5.2', name: 'Xác định nhu cầu và giải pháp công nghệ', description: 'Chọn công cụ phù hợp.', levels: [1, 2, 3, 4, 5, 6].map(level) },
          ] },
        ],
      },
    });
    renderPanel({}, { ...STAFF, items: [TT02], company: true, canChoose: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Xem toàn văn' }));

    const dialog = await screen.findByRole('dialog', { name: 'Thông tư 02/2025/TT-BGDĐT' });
    expect(read).toHaveBeenCalledWith('tt02');
    expect(dialog).toHaveTextContent('Chỉ để đọc');
    // M5-I module 2 → domain 5, Trung cấp (bậc 3–4), competency 5.2.
    expect(within(dialog).getByRole('button', { name: /Miền 5/ })).toHaveAttribute('aria-current', 'true');
    expect(within(dialog).getByRole('button', { name: /Trung cấp/ })).toHaveAttribute('aria-pressed', 'true');
    const competency = within(dialog).getByText('Mô-đun đang sửa').closest('section')!;
    expect(competency).toHaveTextContent('5.2. Xác định nhu cầu và giải pháp công nghệ');
    expect(competency).toHaveTextContent('Yêu cầu bậc 3');
    expect(competency).toHaveTextContent('Yêu cầu bậc 4');
    expect(competency).not.toHaveTextContent('Yêu cầu bậc 5');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Tất cả bậc' }));
    expect(competency).toHaveTextContent('Yêu cầu bậc 6');
    fireEvent.click(within(dialog).getByRole('button', { name: /Miền 1/ }));
    expect(dialog).toHaveTextContent('1.1. Tìm kiếm');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
