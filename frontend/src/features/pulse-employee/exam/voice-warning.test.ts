import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ProctorSnapshot } from './proctor';
import { VOICE_REPEAT_MS, VOICE_WARNINGS, VoiceWarner, useVoiceWarnings, type Speaker } from './voice-warning';

const snapshot = (overrides: Partial<ProctorSnapshot> = {}): ProctorSnapshot => ({
  screen: 'on',
  camera: 'on',
  mic: 'on',
  deviceError: null,
  phase: 'recording',
  sessionId: 's1',
  startedAt: 0,
  lockReasons: [],
  events: [{ kind: 'STARTED', offsetMs: 0 }],
  pendingChunks: 0,
  uploadError: null,
  micLevel: 0,
  faceCheck: 'on',
  faceAlert: null,
  streamVersion: 0,
  ...overrides,
});

const fakeSpeaker = () => ({ speak: vi.fn(), cancel: vi.fn() }) satisfies Speaker;

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe('voice warnings during a proctored exam', () => {
  it('says the same warning at most once every few seconds', () => {
    let now = 0;
    const speaker = fakeSpeaker();
    const warner = new VoiceWarner(speaker, () => now);

    expect(warner.warn('FACE_MISSING')).toBe(true);
    now = VOICE_REPEAT_MS - 1;
    expect(warner.warn('FACE_MISSING')).toBe(false);
    expect(warner.warn('LEFT_PAGE')).toBe(true);
    now = VOICE_REPEAT_MS;
    expect(warner.warn('FACE_MISSING')).toBe(true);
    expect(speaker.speak.mock.calls.map(([text]) => text)).toEqual([
      VOICE_WARNINGS.FACE_MISSING, VOICE_WARNINGS.LEFT_PAGE, VOICE_WARNINGS.FACE_MISSING,
    ]);
  });

  it('speaks when the face goes missing, the exam locks or something is pasted', () => {
    const speaker = fakeSpeaker();
    const { rerender } = renderHook(({ snap }) => useVoiceWarnings(snap, speaker), { initialProps: { snap: snapshot() } });
    expect(speaker.speak).not.toHaveBeenCalled();

    rerender({ snap: snapshot({ faceAlert: 'MULTIPLE_FACES' }) });
    expect(speaker.speak).toHaveBeenLastCalledWith(VOICE_WARNINGS.MULTIPLE_FACES);

    rerender({ snap: snapshot({ events: [{ kind: 'STARTED', offsetMs: 0 }, { kind: 'PASTE', offsetMs: 900, detail: 'ESSAY:240' }] }) });
    expect(speaker.speak).toHaveBeenLastCalledWith(VOICE_WARNINGS.PASTE);

    rerender({ snap: snapshot({ phase: 'locked', lockReasons: ['SCREEN'] }) });
    expect(speaker.speak).toHaveBeenLastCalledWith(VOICE_WARNINGS.LOCKED);
  });

  it('speaks as soon as the learner leaves the exam tab', () => {
    const speaker = fakeSpeaker();
    renderHook(() => useVoiceWarnings(snapshot(), speaker));
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    visibility.mockRestore();
    expect(speaker.speak).toHaveBeenCalledWith(VOICE_WARNINGS.LEFT_PAGE);
  });

  it('stays silent once turned off, remembered on this browser, and outside the exam', () => {
    const speaker = fakeSpeaker();
    const { result, rerender } = renderHook(({ snap }) => useVoiceWarnings(snap, speaker), { initialProps: { snap: snapshot() } });
    expect(result.current.available).toBe(true);
    expect(result.current.enabled).toBe(true);

    act(() => result.current.setEnabled(false));
    expect(speaker.cancel).toHaveBeenCalled();
    rerender({ snap: snapshot({ faceAlert: 'FACE_MISSING' }) });
    expect(speaker.speak).not.toHaveBeenCalled();
    expect(renderHook(() => useVoiceWarnings(snapshot(), speaker)).result.current.enabled).toBe(false);

    localStorage.clear();
    const finished = fakeSpeaker();
    renderHook(() => useVoiceWarnings(snapshot({ phase: 'finished', faceAlert: 'FACE_MISSING' }), finished));
    expect(finished.speak).not.toHaveBeenCalled();
  });

  it('is not offered when the browser cannot speak', () => {
    const { result } = renderHook(() => useVoiceWarnings(snapshot(), null));
    expect(result.current.available).toBe(false);
  });
});
