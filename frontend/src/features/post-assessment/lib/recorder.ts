import { ChunkQueue, sleep } from '@/lib/chunk-queue';
import type { AnswerFile, AnswerFileKind, RecordingSource } from '@/services/assessment-paper.service';

/**
 * One answer recorded in the browser: the voice alone, the camera, the screen, or both. The microphone is always on (in
 * the camera's file, else in the screen's). Pieces go up while it records, so a closed tab loses seconds, not minutes; the
 * recording before this one stays the answer until this one is whole (the server's rule).
 */
export type RecorderPhase = 'idle' | 'asking' | 'ready' | 'recording' | 'finishing';

export interface RecorderSnapshot {
  phase: RecorderPhase;
  error: string | null;
  elapsedMs: number;
  /** Pieces still to send. */
  pending: number;
  offline: boolean;
  camera: MediaStream | null;
  screen: MediaStream | null;
  audio: MediaStream | null;
}

export interface RecorderApi {
  start(tracks: { kind: AnswerFileKind; contentType: string }[]): Promise<{ id: string; kind: AnswerFileKind }[]>;
  append(fileId: string, seq: number, chunk: Blob): Promise<unknown>;
  end(fileId: string, chunkCount: number, durationMs: number): Promise<AnswerFile[]>;
}

export interface RecorderOptions {
  mode: 'AUDIO' | 'VIDEO';
  source: RecordingSource;
  maxMs: number;
  api: RecorderApi;
  onChange: (snapshot: RecorderSnapshot) => void;
  onDone: (files: AnswerFile[]) => void;
}

const CHUNK_MS = 4000;
const DRAIN_MS = 15 * 60_000;
const VIDEO_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export const IDLE: RecorderSnapshot = {
  phase: 'idle', error: null, elapsedMs: 0, pending: 0, offline: false, camera: null, screen: null, audio: null,
};

export const canRecord = () =>
  typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof window.MediaRecorder !== 'undefined';
/** Phones have no screen sharing. */
export const canRecordScreen = () => canRecord() && typeof navigator.mediaDevices.getDisplayMedia === 'function';

const pickType = (types: string[]) => types.find((type) => window.MediaRecorder.isTypeSupported?.(type)) ?? '';

export function deviceErrorText(error: unknown, screen: boolean): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return screen
      ? 'Bạn chưa chọn màn hình để chia sẻ, hoặc trình duyệt đang chặn camera / micro.'
      : 'Trình duyệt đang chặn camera hoặc micro. Bấm biểu tượng bên trái địa chỉ trang để cho phép, rồi thử lại.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Không tìm thấy camera hoặc micro trên máy này.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'Camera hoặc micro đang được ứng dụng khác dùng. Hãy tắt ứng dụng đó rồi thử lại.';
  return 'Không mở được camera hoặc micro. Vui lòng thử lại.';
}

interface Segment {
  kind: AnswerFileKind;
  recorder: MediaRecorder;
  contentType: string;
  stopped: Promise<void>;
  queue: ChunkQueue | null;
  early: Blob[];
  fileId: string | null;
}

export class AnswerRecorder {
  private readonly options: RecorderOptions;
  private snapshot: RecorderSnapshot = IDLE;
  private segments: Segment[] = [];
  private startedAt = 0;
  private timer: number | undefined;
  private disposed = false;

  constructor(options: RecorderOptions) {
    this.options = options;
  }

  private set(patch: Partial<RecorderSnapshot>) {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    this.options.onChange(this.snapshot);
  }

  /** Asks for the devices and shows the preview; nothing is recorded yet. */
  async prepare(): Promise<boolean> {
    if (this.snapshot.phase !== 'idle') return false;
    const { mode, source } = this.options;
    const wantsScreen = mode === 'VIDEO' && source !== 'CAMERA';
    const wantsCamera = mode === 'VIDEO' && source !== 'SCREEN';
    this.set({ phase: 'asking', error: null });
    const opened: MediaStream[] = [];
    const keep = (stream: MediaStream) => {
      opened.push(stream);
      return stream;
    };
    try {
      // The screen first: the browser only opens its picker right after a click.
      const screen = wantsScreen
        ? keep(await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false }))
        : null;
      const devices = keep(await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: wantsCamera ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 25 }, facingMode: 'user' } : false,
      }));
      if (this.disposed) {
        opened.forEach(stopStream);
        return false;
      }
      // A device pulled out, or "Dừng chia sẻ" pressed: what was recorded so far is kept.
      opened.flatMap((s) => s.getTracks()).forEach((track) => track.addEventListener('ended', () => this.onTrackEnded()));
      this.set({ phase: 'ready', screen, camera: wantsCamera ? devices : null, audio: devices });
      return true;
    } catch (error) {
      opened.forEach(stopStream);
      this.set({ ...IDLE, error: deviceErrorText(error, wantsScreen) });
      return false;
    }
  }

  async start() {
    if (this.snapshot.phase !== 'ready') return;
    const { screen, camera, audio } = this.snapshot;
    const plans: { kind: AnswerFileKind; stream: MediaStream; types: string[] }[] = [];
    if (this.options.mode === 'AUDIO') plans.push({ kind: 'AUDIO', stream: audio!, types: AUDIO_TYPES });
    if (camera) plans.push({ kind: 'CAMERA', stream: camera, types: VIDEO_TYPES });
    if (screen) {
      const tracks = [...screen.getVideoTracks(), ...(camera ? [] : audio!.getAudioTracks())];
      plans.push({ kind: 'SCREEN', stream: new MediaStream(tracks), types: VIDEO_TYPES });
    }
    this.set({ phase: 'recording', error: null, elapsedMs: 0, pending: 0, offline: false });
    try {
      this.segments = plans.map((plan) => this.segment(plan));
      this.startedAt = performance.now();
      this.segments.forEach((s) => s.recorder.start(CHUNK_MS));
      this.timer = window.setInterval(() => this.tick(), 250);
      const files = await this.options.api.start(this.segments.map((s) => ({ kind: s.kind, contentType: s.contentType })));
      for (const segment of this.segments) {
        const file = files.find((f) => f.kind === segment.kind);
        if (!file) throw new Error('missing track');
        segment.fileId = file.id;
        segment.queue = new ChunkQueue((seq, blob) => this.options.api.append(file.id, seq, blob), () => this.refresh());
        segment.early.splice(0).forEach((blob) => segment.queue!.push(blob));
      }
    } catch {
      this.abort('Không bắt đầu ghi được. Vui lòng thử lại.');
    }
  }

  private segment({ kind, stream, types }: { kind: AnswerFileKind; stream: MediaStream; types: string[] }): Segment {
    const type = pickType(types);
    const recorder = new MediaRecorder(stream, {
      ...(type ? { mimeType: type } : {}),
      ...(kind === 'AUDIO' ? {} : { videoBitsPerSecond: 1_200_000 }),
      audioBitsPerSecond: 64_000,
    });
    const segment: Segment = {
      kind,
      recorder,
      contentType: (recorder.mimeType || type || (kind === 'AUDIO' ? 'audio/webm' : 'video/webm')).slice(0, 100),
      stopped: new Promise((resolve) => recorder.addEventListener('stop', () => resolve(), { once: true })),
      queue: null,
      early: [],
      fileId: null,
    };
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size === 0) return;
      if (segment.queue) segment.queue.push(event.data);
      else segment.early.push(event.data);
    });
    return segment;
  }

  private tick() {
    const elapsedMs = performance.now() - this.startedAt;
    this.set({ elapsedMs: Math.min(elapsedMs, this.options.maxMs) });
    if (elapsedMs >= this.options.maxMs) void this.stop();
  }

  private refresh() {
    const queues = this.segments.flatMap((s) => (s.queue ? [s.queue] : []));
    this.set({ pending: queues.reduce((sum, q) => sum + q.pending, 0), offline: queues.some((q) => Boolean(q.lastError) && !q.fatal) });
  }

  private onTrackEnded() {
    if (this.snapshot.phase === 'recording') void this.stop();
    else if (this.snapshot.phase === 'ready') this.abort('Thiết bị vừa ngắt. Hãy bật lại.');
  }

  /** Closes the recording and waits until every piece has arrived. */
  async stop() {
    if (this.snapshot.phase !== 'recording') return;
    const durationMs = Math.round(Math.min(performance.now() - this.startedAt, this.options.maxMs));
    window.clearInterval(this.timer);
    this.set({ phase: 'finishing', elapsedMs: durationMs });
    for (const { recorder } of this.segments) if (recorder.state !== 'inactive') recorder.stop();
    await Promise.all(this.segments.map((s) => Promise.race([s.stopped, sleep(5000)])));
    this.stopStreams();
    // The server may still be answering `start` when a very short recording is stopped.
    for (let i = 0; i < 100 && this.segments.some((s) => !s.queue) && !this.disposed; i += 1) await sleep(100);
    if (this.disposed) return;
    const whole = await Promise.all(this.segments.map((s) => s.queue?.drain(DRAIN_MS) ?? Promise.resolve(false)));
    if (this.disposed) return;
    if (whole.some((ok) => !ok)) {
      this.abort('Chưa tải được bản ghi lên. Kiểm tra mạng rồi ghi lại.');
      return;
    }
    try {
      let files: AnswerFile[] = [];
      for (const segment of this.segments) files = await this.options.api.end(segment.fileId!, segment.queue!.count, durationMs);
      this.segments = [];
      this.set({ ...IDLE });
      if (!this.disposed) this.options.onDone(files);
    } catch (error) {
      this.abort(messageOf(error) ?? 'Chưa lưu được bản ghi. Vui lòng ghi lại.');
    }
  }

  /** Stops everything without keeping this take. */
  private abort(error: string | null) {
    window.clearInterval(this.timer);
    for (const { recorder } of this.segments) if (recorder.state !== 'inactive') recorder.stop();
    this.segments = [];
    this.stopStreams();
    this.set({ ...IDLE, error });
  }

  cancel() {
    this.abort(null);
  }

  private stopStreams() {
    [this.snapshot.camera, this.snapshot.screen, this.snapshot.audio].forEach((s) => s && stopStream(s));
    this.set({ camera: null, screen: null, audio: null });
  }

  dispose() {
    this.abort(null);
    this.disposed = true;
  }
}

function stopStream(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

function messageOf(error: unknown): string | undefined {
  return (error as { response?: { data?: { message?: string } } } | null)?.response?.data?.message;
}

const EXTENSION: Record<string, string> = { 'audio/webm': '.weba', 'audio/mp4': '.m4a', 'audio/ogg': '.ogg' };

/** For the author who records the audio of a scenario: kept in the browser, then given back as one file. */
export function localRecorderApi(name: string, onFile: (file: File, durationMs: number) => void): RecorderApi {
  let pieces: Blob[] = [];
  let type = 'audio/webm';
  return {
    start: async (tracks) => {
      pieces = [];
      type = tracks[0]!.contentType.split(';')[0]!.trim();
      return tracks.map((t, i) => ({ id: String(i), kind: t.kind }));
    },
    append: async (_id, _seq, chunk) => { pieces.push(chunk); },
    end: async (_id, _count, durationMs) => {
      onFile(new File(pieces, `${name}${EXTENSION[type] ?? '.weba'}`, { type }), durationMs);
      return [];
    },
  };
}
