import { afterEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../api-client';
import { contentAiService, SuggestionStreamError, type SuggestionPiece } from '../content-ai.service';

const input = { courseCode: 'M1-F', moduleIndex: 0, lessons: [], questions: [] };
const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

/** Answers like the browser does: the text grows chunk by chunk, then the whole text resolves. */
function streamed(chunks: string[]) {
  return vi.spyOn(apiClient, 'post').mockImplementation(async (_url, _body, config) => {
    let text = '';
    for (const chunk of chunks) {
      text += chunk;
      config?.onDownloadProgress?.({ event: { target: { responseText: text } } } as never);
    }
    return { data: text } as never;
  });
}

afterEach(() => vi.restoreAllMocks());

describe('the streamed AI suggestion', () => {
  it('hands each piece on as soon as its event is complete', async () => {
    const lesson = event('lesson', { index: 0, lesson: { title: 'Mục tiêu', html: '<p>A</p>' } });
    const post = streamed([
      event('start', { competencies: [{ code: '1.1' }] }),
      lesson.slice(0, 20), lesson.slice(20),
      event('question', { index: 0, question: { text: 'Q?', options: [] } }),
      event('note', { note: 'n', model: 'm' }) + event('done', {}),
    ]);
    const pieces: SuggestionPiece[] = [];

    await contentAiService.suggestStream(input, (p) => pieces.push(p));

    expect(post).toHaveBeenCalledWith('/content-ai/module/suggest/stream', input, expect.objectContaining({ responseType: 'text' }));
    expect(pieces.map((p) => p.kind)).toEqual(['start', 'lesson', 'question', 'note', 'done']);
    expect(pieces[1]).toMatchObject({ kind: 'lesson', index: 0, lesson: { title: 'Mục tiêu' } });
  });

  it('keeps what came and reports a stop part-way', async () => {
    streamed([
      event('start', { competencies: [] }),
      event('lesson', { index: 0, lesson: { title: 'A', html: '<p>a</p>' } }),
      event('error', { code: 'AI_UNAVAILABLE', message: 'AI dừng giữa chừng.' }),
    ]);
    const pieces: SuggestionPiece[] = [];

    const error = await contentAiService.suggestStream(input, (p) => pieces.push(p)).catch((e: unknown) => e);

    expect(pieces.map((p) => p.kind)).toEqual(['start', 'lesson']);
    expect(error).toBeInstanceOf(SuggestionStreamError);
    expect(error).toMatchObject({ code: 'AI_UNAVAILABLE', partial: true, message: 'AI dừng giữa chừng.' });
  });

  it('gives a refused request its usual JSON error body', async () => {
    vi.spyOn(apiClient, 'post').mockRejectedValue({ response: { status: 400, data: '{"message":"Chưa cấu hình khóa AI (Gemini)."}' } });

    const error = await contentAiService.suggestStream(input, () => {}).catch((e: unknown) => e);

    expect(error).toMatchObject({ response: { data: { message: 'Chưa cấu hình khóa AI (Gemini).' } } });
  });
});
