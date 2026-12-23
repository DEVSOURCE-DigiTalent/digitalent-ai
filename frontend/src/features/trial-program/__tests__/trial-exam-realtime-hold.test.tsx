import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TrialExam } from '@/features/trial-program/components/TrialExam';
import { isRefreshBlocked } from '@/lib/realtime/blockers';

// jsdom cannot record a screen: the controller reports that the recording is running.
vi.mock('@/features/pulse-employee/exam/proctor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/pulse-employee/exam/proctor')>();
  class RecordingController extends actual.ProctorController {
    constructor(...args: ConstructorParameters<typeof actual.ProctorController>) {
      super(...args);
      const running = { ...this.getSnapshot(), phase: 'recording' as const };
      this.getSnapshot = () => running;
    }
  }
  return { ...actual, ProctorController: RecordingController };
});

describe('TrialExam and realtime reloads', () => {
  it('holds reloads while the survey exam is being recorded', () => {
    const { unmount } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter><TrialExam organizationName="Acme" choiceCount={90} /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(isRefreshBlocked()).toBe(true);

    unmount();

    expect(isRefreshBlocked()).toBe(false);
  });
});
