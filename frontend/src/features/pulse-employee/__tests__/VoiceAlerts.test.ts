import { describe, expect, it } from 'vitest';
import type { ProctorSnapshot } from '../exam/proctor';
import { VOICE_RULES, VOICE_TEXT, VoiceAlerts, type Speaker } from '../exam/voice-alerts';
import { mergeFaceBoxes } from '../exam/face-detector';

function snapshot(patch: Partial<ProctorSnapshot> = {}): ProctorSnapshot {
  return {
    screen: 'on', camera: 'on', mic: 'on', deviceError: null, phase: 'recording', sessionId: 's', startedAt: 0,
    lockReasons: [], events: [], pendingChunks: 0, uploadError: null, micLevel: 0, faceCheck: 'on', faceAlert: null,
    streamVersion: 1, away: null, awaySince: null, ...patch,
  };
}

function setup() {
  const said: string[] = [];
  let now = 100_000;
  const speaker: Speaker = { say: (text) => said.push(text), cancel: () => undefined };
  const alerts = new VoiceAlerts(speaker, () => now);
  return { said, alerts, advance: (ms: number) => { now += ms; }, at: () => now };
}

describe('VoiceAlerts', () => {
  it('speaks a face alert once, then again only while it lasts past the repeat interval', () => {
    const { said, alerts, advance } = setup();
    expect(alerts.update(snapshot({ faceAlert: 'MULTIPLE_FACES' }))).toBe('MULTIPLE_FACES');
    advance(1000);
    expect(alerts.update(snapshot({ faceAlert: 'MULTIPLE_FACES' }))).toBeNull();
    advance(VOICE_RULES.repeatMs);
    expect(alerts.update(snapshot({ faceAlert: 'MULTIPLE_FACES' }))).toBe('MULTIPLE_FACES');
    expect(said).toEqual([VOICE_TEXT.MULTIPLE_FACES, VOICE_TEXT.MULTIPLE_FACES]);
  });

  it('warns at once when the tab is left, but only after a moment for another window', () => {
    const { said, alerts, advance, at } = setup();
    expect(alerts.update(snapshot({ away: 'WINDOW', awaySince: at() }))).toBeNull();
    advance(VOICE_RULES.windowAwayMs);
    expect(alerts.update(snapshot({ away: 'WINDOW', awaySince: at() - VOICE_RULES.windowAwayMs }))).toBe('AWAY');

    const tab = setup();
    expect(tab.alerts.update(snapshot({ away: 'TAB', awaySince: tab.at() }))).toBe('AWAY');
    expect(said).toEqual([VOICE_TEXT.AWAY]);
  });

  it('puts a locked exam before a face alert and lets it cut in during the gap', () => {
    const { said, alerts, advance } = setup();
    alerts.update(snapshot({ faceAlert: 'LOOKING_AWAY' }));
    advance(1000);
    expect(alerts.update(snapshot({ phase: 'locked', lockReasons: ['SCREEN'], faceAlert: 'LOOKING_AWAY' }))).toBe('SCREEN');
    expect(said).toEqual([VOICE_TEXT.LOOKING_AWAY, VOICE_TEXT.SCREEN]);
  });

  it('mentions a paste or a second screen once from the log, and nothing when muted or not recording', () => {
    const { said, alerts, advance } = setup();
    const paste = { kind: 'PASTE' as const, offsetMs: 10, detail: 'ESSAY:420' };
    expect(alerts.update(snapshot({ events: [paste] }))).toBe('PASTE');
    advance(VOICE_RULES.gapMs);
    expect(alerts.update(snapshot({ events: [paste] }))).toBeNull();

    expect(alerts.update(snapshot({ events: [paste, { kind: 'SECOND_SCREEN', offsetMs: 20 }] }), false)).toBeNull();
    expect(alerts.update(snapshot({ phase: 'setup', faceAlert: 'FACE_MISSING' }))).toBeNull();
    expect(said).toEqual([VOICE_TEXT.PASTE]);
  });
});

describe('mergeFaceBoxes', () => {
  it('counts a face seen in both overlapping halves once', () => {
    const merged = mergeFaceBoxes([
      { x: 260, y: 100, w: 120, h: 120, score: 0.6 },
      { x: 255, y: 98, w: 125, h: 125, score: 0.7 },
      { x: 0, y: 250, w: 190, h: 190, score: 0.8 },
    ]);
    expect(merged).toHaveLength(2);
  });
});
