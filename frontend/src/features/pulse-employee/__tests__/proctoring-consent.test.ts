import { afterEach, describe, expect, it, vi } from 'vitest';
import apiClient from '@/services/api-client';
import { pulseService } from '@/services/pulse.service';
import { trialProgramService } from '@/services/trial-program.service';
import { PROCTORING_CONSENT_VERSION } from '../exam/consent';

describe('proctoring consent', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends the consent version when a pulse exam starts', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });

    await pulseService.startProctoring('course-1', 'FINAL', PROCTORING_CONSENT_VERSION);

    expect(post).toHaveBeenCalledWith('/me/pulse/courses/course-1/proctoring', { kind: 'FINAL', consentVersion: PROCTORING_CONSENT_VERSION });
  });

  it('sends the consent version when the trial exam starts', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });

    await trialProgramService.startExam(PROCTORING_CONSENT_VERSION);

    expect(post).toHaveBeenCalledWith('/me/trial-assessment/proctoring', { consentVersion: PROCTORING_CONSENT_VERSION });
  });

  it('matches the version the server accepts', () => {
    expect(PROCTORING_CONSENT_VERSION).toBe('2026-12-v1');
  });
});
