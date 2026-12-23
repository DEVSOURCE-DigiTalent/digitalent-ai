import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const signs = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@/services/sign-dictionary.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/sign-dictionary.service')>();
  return { ...actual, signDictionaryService: { ...actual.signDictionaryService, ...signs } };
});

import { SignGlossEditor } from '../sign-dictionary/SignGlossEditor';

describe('Mở một ký hiệu đã có', () => {
  it('shows the sign once it has loaded', async () => {
    signs.get.mockResolvedValue({
      id: 'sign-1', gloss: 'bảng tính', kind: 'WORD', status: 'DRAFT', video: null, sourceName: null, sourceUrl: null,
      licenseNote: null, hasMotion: false, motionFps: null, motionFrames: null, durationMs: null, motionStartMs: null,
      motionEndMs: null, mirrored: false, publishedAt: null, updatedAt: '2026-12-23T00:00:00Z', signLanguage: 'VSL',
      region: 'VN', variant: null, isPreferred: false, priority: 0, synonyms: [], consentConfirmed: false,
      signerName: null, videoDurationMs: null,
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SignGlossEditor glossId="sign-1" canManage onCreated={() => undefined} onArchived={() => undefined} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: /bảng tính/i })).toBeTruthy();
  });
});
