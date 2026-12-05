import type { ProctorSnapshot } from './proctor';

/**
 * Cảnh báo bằng giọng nói khi làm bài có giám sát: đọc to lời nhắc khi có bất thường (không thấy khuôn mặt, nhiều người,
 * nhìn ra ngoài, rời trang, tắt chia sẻ / camera / micro, nối màn hình phụ, dán nội dung). Chỉ nhắc — mọi sự việc vẫn do
 * nhật ký giám sát ghi lại. Có giọng tiếng Việt trên máy thì đọc bằng giọng đó (Web Speech API), không có thì phát tiếng
 * "bíp" để người làm bài nhìn lời nhắc trên màn hình — không để giọng tiếng Anh đọc sai câu tiếng Việt.
 */

export type VoiceAlertKind =
  | 'SCREEN'
  | 'CAMERA'
  | 'MIC'
  | 'AWAY'
  | 'MULTIPLE_FACES'
  | 'FACE_MISSING'
  | 'LOOKING_AWAY'
  | 'SECOND_SCREEN'
  | 'PASTE';

export const VOICE_TEXT: Record<VoiceAlertKind, string> = {
  SCREEN: 'Bạn đã ngừng chia sẻ màn hình. Bài làm đang tạm khóa, hãy chia sẻ lại toàn bộ màn hình.',
  CAMERA: 'Camera đã tắt. Bài làm đang tạm khóa, hãy bật lại camera.',
  MIC: 'Micro đã tắt. Bài làm đang tạm khóa, hãy bật lại micro.',
  AWAY: 'Bạn đang rời khỏi trang bài làm. Hãy quay lại ngay, việc rời trang được ghi vào nhật ký.',
  MULTIPLE_FACES: 'Có nhiều người trong khung hình. Bài làm chỉ được một người thực hiện.',
  FACE_MISSING: 'Không thấy khuôn mặt của bạn. Hãy ngồi vào giữa khung hình camera.',
  LOOKING_AWAY: 'Hãy nhìn vào màn hình bài làm.',
  SECOND_SCREEN: 'Máy đang nối thêm màn hình phụ. Hãy tháo màn hình phụ trong lúc làm bài.',
  PASTE: 'Thao tác dán nội dung đã được ghi vào nhật ký giám sát.',
};

/** Thứ tự ưu tiên khi nhiều bất thường cùng lúc: bài bị khóa trước, rồi rời trang, rồi khuôn mặt. */
const PRIORITY: VoiceAlertKind[] = ['SCREEN', 'CAMERA', 'MIC', 'AWAY', 'MULTIPLE_FACES', 'FACE_MISSING', 'LOOKING_AWAY', 'SECOND_SCREEN', 'PASTE'];

export const VOICE_RULES = {
  /** Bất thường còn kéo dài thì nhắc lại sau khoảng này. */
  repeatMs: 20_000,
  /** Hai lời nhắc cách nhau ít nhất chừng này (đủ đọc xong một câu), trừ khi lời sau quan trọng hơn. */
  gapMs: 5_000,
  /** Rời sang cửa sổ khác (hộp thoại quyền, thanh chia sẻ…) chừng này mới nhắc — tránh nhắc khi bấm nhầm ra ngoài. */
  windowAwayMs: 2_000,
  /** Nhắc một lần cho các thao tác đơn lẻ (dán, màn hình phụ) trong khoảng này. */
  eventCooldownMs: 30_000,
} as const;

export interface Speaker {
  /** Đọc (hoặc báo) một lời nhắc, cắt lời đang đọc. */
  say(text: string): void;
  cancel(): void;
}

/**
 * Chọn lời nhắc cần nói cho trạng thái giám sát hiện tại. Gọi lại mỗi khi trạng thái đổi và mỗi giây trong lúc làm bài (để
 * nhắc lại khi bất thường còn kéo dài).
 */
export class VoiceAlerts {
  private readonly lastSaid = new Map<VoiceAlertKind, number>();
  private lastAt = 0;
  private lastKind: VoiceAlertKind | null = null;
  private seenEvents = 0;
  private readonly speaker: Speaker;
  private readonly now: () => number;

  constructor(speaker: Speaker, now: () => number = Date.now) {
    this.speaker = speaker;
    this.now = now;
  }

  /** Trả về lời nhắc vừa nói (để kiểm thử), hoặc null. */
  update(snapshot: ProctorSnapshot, enabled = true): VoiceAlertKind | null {
    const now = this.now();
    const fresh = snapshot.events.slice(this.seenEvents);
    this.seenEvents = snapshot.events.length;
    if (!enabled || (snapshot.phase !== 'recording' && snapshot.phase !== 'locked')) return null;

    const due = new Set<VoiceAlertKind>();
    for (const reason of snapshot.lockReasons) due.add(reason);
    if (snapshot.away && snapshot.awaySince != null
      && (snapshot.away === 'TAB' || now - snapshot.awaySince >= VOICE_RULES.windowAwayMs)) due.add('AWAY');
    if (snapshot.faceAlert) due.add(snapshot.faceAlert);
    const persistent = new Set(due);
    for (const event of fresh) {
      if (event.kind === 'SECOND_SCREEN' || event.kind === 'PASTE') due.add(event.kind);
    }

    const kind = PRIORITY.find((k) => {
      if (!due.has(k)) return false;
      const said = this.lastSaid.get(k);
      const wait = persistent.has(k) ? VOICE_RULES.repeatMs : VOICE_RULES.eventCooldownMs;
      return said == null || now - said >= wait;
    });
    if (!kind) return null;
    const outranks = this.lastKind != null && PRIORITY.indexOf(kind) < PRIORITY.indexOf(this.lastKind);
    if (now - this.lastAt < VOICE_RULES.gapMs && !outranks) return null;

    this.lastSaid.set(kind, now);
    this.lastAt = now;
    this.lastKind = kind;
    this.speaker.say(VOICE_TEXT[kind]);
    return kind;
  }
}

/** Giọng tiếng Việt cài trên máy (Edge: HoaiMy / NamMinh; Windows: An…), nếu có. */
function vietnameseVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  return voices.find((v) => v.lang.toLowerCase().replace('_', '-').startsWith('vi')) ?? null;
}

let audio: AudioContext | null = null;

/** Hai tiếng bíp ngắn (dùng khi máy không có giọng tiếng Việt). */
function beep() {
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  audio ??= new AudioCtx();
  const context = audio;
  void context.resume?.().catch(() => undefined);
  [880, 660].forEach((frequency, index) => {
    const start = context.currentTime + index * 0.22;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.2);
  });
}

/** Trình duyệt có cách phát lời nhắc nào không (giọng đọc hoặc tiếng bíp). */
export function voiceAlertsSupported(): boolean {
  return typeof window !== 'undefined'
    && (typeof window.speechSynthesis !== 'undefined' || typeof window.AudioContext !== 'undefined');
}

/** Bộ phát trên trình duyệt: giọng tiếng Việt nếu có, không thì tiếng bíp. */
export function browserSpeaker(): Speaker {
  // Chrome nạp danh sách giọng không đồng bộ: gọi trước một lần để lúc cần đã có.
  window.speechSynthesis?.getVoices();
  return {
    say(text) {
      const synth = window.speechSynthesis;
      const voice = synth ? vietnameseVoice() : null;
      if (!synth || !voice || typeof SpeechSynthesisUtterance === 'undefined') {
        beep();
        return;
      }
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = 1;
      utterance.volume = 1;
      synth.speak(utterance);
    },
    cancel() {
      window.speechSynthesis?.cancel();
    },
  };
}
