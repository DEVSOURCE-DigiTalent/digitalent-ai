import { useEffect, useRef, useState } from 'react';
import type { FaceSignalKind } from './face-signals';
import type { ProctorSnapshot } from './proctor';

/**
 * Cảnh báo bằng giọng nói trong bài làm có giám sát: máy đọc to lời nhắc khi người làm bài rời trang, không thấy khuôn
 * mặt, có người khác trong khung hình, bài bị tạm khóa, vừa dán nội dung hay nối thêm màn hình. Chỉ nhắc, không chặn:
 * các sự kiện vẫn được ghi vào nhật ký như trước. Dùng giọng tiếng Việt của trình duyệt (Web Speech API) khi có.
 */
export type VoiceWarningKind = FaceSignalKind | 'LEFT_PAGE' | 'LOCKED' | 'PASTE' | 'SECOND_SCREEN';

export const VOICE_WARNINGS: Record<VoiceWarningKind, string> = {
  LEFT_PAGE: 'Bạn đang rời khỏi trang làm bài. Hãy quay lại bài làm.',
  FACE_MISSING: 'Không thấy khuôn mặt của bạn. Hãy ngồi vào khung hình camera.',
  MULTIPLE_FACES: 'Có nhiều người trong khung hình. Chỉ người làm bài được ngồi trước camera.',
  LOOKING_AWAY: 'Hãy nhìn vào màn hình bài làm.',
  LOCKED: 'Bài làm đang tạm khóa. Hãy bật lại chia sẻ màn hình, camera và micro.',
  PASTE: 'Bạn vừa dán nội dung vào bài làm. Thao tác này đã được ghi lại.',
  SECOND_SCREEN: 'Máy đang dùng thêm một màn hình. Hãy chỉ dùng một màn hình khi làm bài.',
};

/** Cùng một lời nhắc không đọc lại trong khoảng này. */
export const VOICE_REPEAT_MS = 12_000;
/** Rời cửa sổ (sang ứng dụng khác, tab vẫn hiện) lâu hơn chừng này mới nhắc. */
const BLUR_GRACE_MS = 1_200;
const STORAGE_KEY = 'dt-exam-voice';

export interface Speaker {
  speak(text: string): void;
  cancel(): void;
}

/** Giọng đọc của trình duyệt; null khi trình duyệt không có Web Speech API. */
export function browserSpeaker(): Speaker | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return null;
  const synth = window.speechSynthesis;
  return {
    speak(text) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'vi-VN';
      const voice = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith('vi'));
      if (voice) utterance.voice = voice;
      synth.cancel();
      synth.speak(utterance);
    },
    cancel() {
      synth.cancel();
    },
  };
}

/** Đọc lời nhắc, mỗi loại tối đa một lần mỗi VOICE_REPEAT_MS. */
export class VoiceWarner {
  private readonly last = new Map<VoiceWarningKind, number>();
  private readonly speaker: Speaker | null;
  private readonly now: () => number;

  constructor(speaker: Speaker | null, now: () => number = () => Date.now()) {
    this.speaker = speaker;
    this.now = now;
  }

  get available(): boolean {
    return this.speaker != null;
  }

  warn(kind: VoiceWarningKind): boolean {
    if (!this.speaker) return false;
    const at = this.now();
    const previous = this.last.get(kind);
    if (previous != null && at - previous < VOICE_REPEAT_MS) return false;
    this.last.set(kind, at);
    this.speaker.speak(VOICE_WARNINGS[kind]);
    return true;
  }

  stop() {
    this.speaker?.cancel();
  }
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/**
 * Nghe trạng thái giám sát và đọc lời nhắc khi có bất thường. Bật sẵn; người làm bài tắt được (nhớ trên máy này).
 * `speaker` chỉ để kiểm thử.
 */
export function useVoiceWarnings(snapshot: ProctorSnapshot, speaker?: Speaker | null) {
  const [warner] = useState(() => new VoiceWarner(speaker === undefined ? browserSpeaker() : speaker));
  const [enabled, setEnabledState] = useState(readEnabled);
  const seenEvents = useRef(snapshot.events.length);
  const active = enabled && (snapshot.phase === 'recording' || snapshot.phase === 'locked');

  const setEnabled = (value: boolean) => {
    setEnabledState(value);
    try {
      localStorage.setItem(STORAGE_KEY, value ? 'on' : 'off');
    } catch {
      // không lưu được thì chỉ giữ trong phiên này
    }
    if (!value) warner.stop();
  };

  useEffect(() => () => warner.stop(), [warner]);

  useEffect(() => {
    if (active && snapshot.faceAlert) warner.warn(snapshot.faceAlert);
  }, [active, snapshot.faceAlert, warner]);

  useEffect(() => {
    if (enabled && snapshot.phase === 'locked') warner.warn('LOCKED');
  }, [enabled, snapshot.phase, warner]);

  // Sự kiện mới trong nhật ký: dán nội dung, nối thêm màn hình.
  useEffect(() => {
    const fresh = snapshot.events.slice(seenEvents.current);
    seenEvents.current = snapshot.events.length;
    if (!active) return;
    if (fresh.some((event) => event.kind === 'PASTE')) warner.warn('PASTE');
    if (fresh.some((event) => event.kind === 'SECOND_SCREEN')) warner.warn('SECOND_SCREEN');
  }, [active, snapshot.events, warner]);

  // Rời trang ngay lúc đó (nhật ký chỉ ghi khi quay lại): ẩn tab, hoặc sang cửa sổ khác lâu hơn BLUR_GRACE_MS.
  useEffect(() => {
    if (!active) return;
    let blurTimer: ReturnType<typeof setTimeout> | null = null;
    const clearBlur = () => {
      if (blurTimer != null) clearTimeout(blurTimer);
      blurTimer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') warner.warn('LEFT_PAGE');
    };
    const onBlur = () => {
      clearBlur();
      blurTimer = setTimeout(() => {
        if (document.visibilityState === 'visible' && !document.hasFocus()) warner.warn('LEFT_PAGE');
      }, BLUR_GRACE_MS);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', clearBlur);
    return () => {
      clearBlur();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', clearBlur);
    };
  }, [active, warner]);

  return { available: warner.available, enabled, setEnabled };
}
