import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const circulars = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@/services/platform-circulars.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/platform-circulars.service')>();
  return { ...actual, platformCircularsService: { ...actual.platformCircularsService, ...circulars } };
});

import { CircularEditor } from '../circulars/CircularEditor';

const circular = (revision: number, title: string) => ({
  id: 'tt02', documentNumber: '02/2025/TT-BGDĐT', name: 'Thông tư 02/2025/TT-BGDĐT', title, issuer: null, issuedOn: null,
  effectiveOn: null, changeNote: null, status: 'DRAFT', isDefault: false, revision, updatedAt: '2026-12-23T00:00:00Z',
  content: { systemLevels: {}, note: null, domains: [] }, problems: [],
});

describe('Thông tư đang mở', () => {
  it('takes what was saved elsewhere, unless it is being edited here', async () => {
    let saved = circular(1, 'Khung năng lực số');
    circulars.get.mockImplementation(async () => saved);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <CircularEditor id="tt02" canManage onCopy={() => undefined} onDirtyChange={() => undefined} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Thông tin' }));
    expect(screen.getByDisplayValue('Khung năng lực số')).toBeTruthy();

    saved = circular(2, 'Khung năng lực số sửa đổi');
    await client.refetchQueries();
    await waitFor(() => expect(screen.getByDisplayValue('Khung năng lực số sửa đổi')).toBeTruthy());

    fireEvent.change(screen.getByDisplayValue('Khung năng lực số sửa đổi'), { target: { value: 'Đang sửa dở' } });
    saved = circular(3, 'Bản của người khác');
    await client.refetchQueries();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByDisplayValue('Đang sửa dở')).toBeTruthy();
  });
});
