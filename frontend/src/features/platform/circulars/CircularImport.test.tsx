import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import apiClient from '@/services/api-client';
import {
  CircularImportError,
  platformCircularsService,
  type CircularDetail,
  type CircularImportResult,
} from '@/services/platform-circulars.service';
import { emptyContent } from '@/lib/circulars';
import { CircularCreateDialog } from './CircularCreateDialog';

/** One domain, one competency, requirements at every bậc the course levels cover. */
function framework() {
  const content = emptyContent();
  content.domains.push({
    number: 1, name: 'Dữ liệu', competencies: [{
      code: '1.1', name: 'Tìm kiếm', description: '',
      levels: [1, 2, 3, 4, 5, 6].map((bac) => ({ bac, tier: 'Bậc', context: '', outcomes: [`Yêu cầu ${bac}`] })),
    }],
  });
  return content;
}

const result: CircularImportResult = {
  info: { documentNumber: '05/2027/TT-BGDĐT', title: 'Sửa đổi Khung năng lực số', issuer: 'Bộ Giáo dục và Đào tạo', issuedOn: '2027-02-01', effectiveOn: null },
  content: framework(),
  problems: [],
  mismatches: [{ competency: '1.1', bac: 2, text: 'Yêu cầu 2' }],
  mismatchCount: 1,
  unreadDomains: [],
};

const sse = (...events: [string, unknown][]) => events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');

afterEach(() => vi.restoreAllMocks());

describe('importing a circular from a Word file', () => {
  it('reads the streamed steps and the result', async () => {
    vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: sse(['start', { characters: 1200 }], ['progress', { label: 'AI đang đọc', step: 0, steps: 3 }], ['done', result]),
    });
    const seen: string[] = [];
    const answer = await platformCircularsService.importFile(new File(['x'], 'tt.docx'), (e) => seen.push(e.kind));

    expect(seen).toEqual(['start', 'progress', 'done']);
    expect(answer.info.documentNumber).toBe('05/2027/TT-BGDĐT');
    const [path, body] = vi.mocked(apiClient.post).mock.calls[0];
    expect(path).toBe('/content-ai/circulars/import');
    expect((body as FormData).get('file')).toBeInstanceOf(File);
  });

  it('says why when the AI stops part-way', async () => {
    vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: sse(['start', { characters: 1200 }], ['error', { code: 'AI_UNAVAILABLE', message: 'AI dừng giữa chừng.' }]),
    });
    await expect(platformCircularsService.importFile(new File(['x'], 'tt.docx'), () => {})).rejects.toEqual(new CircularImportError('AI dừng giữa chừng.', 'AI_UNAVAILABLE'));
  });

  it('fills the dialog with what the AI read and creates the draft from it', async () => {
    vi.spyOn(platformCircularsService, 'importFile').mockImplementation(async (_file, onEvent) => {
      onEvent({ kind: 'progress', label: 'Đã đọc miền 1: Dữ liệu', step: 2, steps: 2 });
      return result;
    });
    const create = vi.spyOn(platformCircularsService, 'create').mockResolvedValue({ id: 'new' } as CircularDetail);
    const onCreated = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CircularCreateDialog circulars={[]} initialMode="word" onClose={() => {}} onCreated={onCreated} />
      </QueryClientProvider>,
    );

    const picker = document.querySelector<HTMLInputElement>('input[type="file"][accept*=".docx"]')!;
    fireEvent.change(picker, { target: { files: [new File(['x'], 'thong-tu-05.docx')] } });

    expect(await screen.findByText('1 yêu cầu AI chép khác nguyên văn trong file, cần rà lại:')).toBeInTheDocument();
    expect(screen.getByText(/1\.1 · bậc 2:/)).toBeInTheDocument();
    expect(screen.getByText('thong-tu-05.docx · 1 miền · 1 năng lực · 6 yêu cầu')).toBeInTheDocument();
    expect(screen.getByLabelText(/Số hiệu/)).toHaveValue('05/2027/TT-BGDĐT');
    expect(screen.getByLabelText('Ngày ban hành')).toHaveValue('2027-02-01');

    fireEvent.click(screen.getByRole('button', { name: 'Tạo thông tư' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ documentNumber: '05/2027/TT-BGDĐT', content: result.content, basedOnId: null }));
  });
});
