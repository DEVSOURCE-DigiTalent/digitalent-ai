import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Circle, Mic, MonitorUp, RotateCcw, Square, Upload } from 'lucide-react';
import type { AnswerFile, RecordingSource } from '@/services/assessment-paper.service';
import { audioRule, fileProblem, formatDuration, videoRule } from '../lib/paper';
import { AnswerRecorder, canRecord, canRecordScreen, IDLE, type RecorderApi, type RecorderSnapshot } from '../lib/recorder';
import { AnswerFiles, LivePreview, VoiceLevel } from './media';

/**
 * Records a voice or a video answer: open the devices → check the picture and the microphone → record → watch it again →
 * record again as often as wanted before handing in. A recording made on a phone can be sent instead when the block allows it.
 */
export function RecorderField({ mode, source, maxMinutes, files, api, disabled, onDone, onUpload, onBusyChange }: {
  mode: 'AUDIO' | 'VIDEO';
  source: RecordingSource;
  maxMinutes: number;
  files: AnswerFile[];
  /** Null = look only (the author's preview). */
  api: RecorderApi | null;
  disabled?: boolean;
  onDone: (files: AnswerFile[]) => void;
  /** Undefined = no file from elsewhere. */
  onUpload?: (file: File, onProgress: (percent: number) => void) => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [state, setState] = useState<RecorderSnapshot>(IDLE);
  const [again, setAgain] = useState(false);
  const [percent, setPercent] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const recorder = useRef<AnswerRecorder | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const busyChange = useRef(onBusyChange);
  busyChange.current = onBusyChange;

  const audio = mode === 'AUDIO';
  const maxMs = maxMinutes * 60_000;
  const supported = useMemo(() => canRecord() && (audio || source === 'CAMERA' || canRecordScreen()), [audio, source]);
  const busy = state.phase === 'recording' || state.phase === 'finishing' || percent !== null;

  useEffect(() => { busyChange.current?.(busy); }, [busy]);
  useEffect(() => () => {
    recorder.current?.dispose();
    recorder.current = null;
    busyChange.current?.(false);
  }, []);

  const open = async () => {
    if (!api) return;
    recorder.current?.dispose();
    recorder.current = new AnswerRecorder({
      mode, source, maxMs, api,
      onChange: setState,
      onDone: (result) => {
        setAgain(false);
        done.current(result);
      },
    });
    setUploadError(null);
    // A voice answer needs no picture to check: it starts at once.
    if (await recorder.current.prepare() && audio) await recorder.current.start();
  };

  const pick = async (file: File | undefined) => {
    if (!file || !onUpload) return;
    const problem = fileProblem(file, audio ? audioRule : videoRule);
    setUploadError(problem);
    if (problem) return;
    setPercent(0);
    try {
      await onUpload(file, setPercent);
      setAgain(false);
    } catch (error) {
      setUploadError((error as { response?: { data?: { message?: string } } }).response?.data?.message ?? 'Chưa tải được file. Vui lòng thử lại.');
    } finally {
      setPercent(null);
    }
  };

  const limit = `tối đa ${maxMinutes} phút`;
  const left = maxMs - state.elapsedMs;

  if (files.length > 0 && !again && state.phase === 'idle' && percent === null) {
    return (
      <div className="pas-rec">
        <AnswerFiles files={files} />
        {!disabled && api && (
          <div className="pas-rec__bar">
            <button type="button" className="pas-btn pas-btn--ghost" onClick={() => setAgain(true)}><RotateCcw size={15} aria-hidden="true" />{audio ? 'Ghi âm lại' : 'Quay lại'}</button>
            <span className="pas-muted">Bản này giữ nguyên tới khi có bản mới.</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="pas-rec" data-phase={state.phase}>
      {(state.camera || state.screen) && (
        <div className="pas-media" data-count={[state.camera, state.screen].filter(Boolean).length}>
          {state.screen && <LivePreview stream={state.screen} label="Màn hình đang chia sẻ" />}
          {state.camera && <LivePreview stream={state.camera} label="Hình từ camera" mirrored />}
        </div>
      )}

      {state.phase === 'idle' && percent === null && (
        <div className="pas-rec__start">
          <span className="pas-rec__icon" aria-hidden="true">{audio ? <Mic size={24} /> : source === 'CAMERA' ? <Camera size={24} /> : <MonitorUp size={24} />}</span>
          {supported ? (
            <button type="button" className="pas-btn pas-btn--primary" disabled={disabled || !api} onClick={() => void open()}>
              {audio ? 'Ghi âm' : source === 'CAMERA' ? 'Bật camera' : source === 'SCREEN' ? 'Chọn màn hình' : 'Bật camera và màn hình'}
            </button>
          ) : (
            <p className="pas-note">{source !== 'CAMERA' && !audio ? 'Điện thoại không quay được màn hình. Hãy làm phần này trên máy tính.' : 'Trình duyệt này không ghi được. Hãy dùng Chrome, Edge hoặc Safari mới.'}</p>
          )}
          {onUpload && (
            <button type="button" className="pas-btn pas-btn--ghost" disabled={disabled} onClick={() => input.current?.click()}>
              <Upload size={15} aria-hidden="true" />Tải file có sẵn
            </button>
          )}
          {again && <button type="button" className="pas-linkbtn" onClick={() => setAgain(false)}>Giữ bản cũ</button>}
          <small className="pas-muted">{limit}</small>
        </div>
      )}

      {state.phase === 'asking' && <p className="pas-note" role="status">Hãy bấm “Cho phép” trên trình duyệt.</p>}

      {state.phase === 'ready' && (
        <div className="pas-rec__bar">
          <button type="button" className="pas-btn pas-btn--rec" onClick={() => void recorder.current?.start()}><Circle size={13} fill="currentColor" aria-hidden="true" />Bắt đầu quay</button>
          <button type="button" className="pas-btn pas-btn--ghost" onClick={() => recorder.current?.cancel()}>Tắt</button>
          {state.audio && <VoiceLevel stream={state.audio} />}
          <span className="pas-muted">{limit}</span>
        </div>
      )}

      {state.phase === 'recording' && (
        <div className="pas-rec__bar is-live">
          <button type="button" className="pas-btn pas-btn--rec" onClick={() => void recorder.current?.stop()}><Square size={13} fill="currentColor" aria-hidden="true" />Dừng</button>
          <span className="pas-rec__time" role="timer" aria-label="Đã ghi">{formatDuration(state.elapsedMs)}<small> / {maxMinutes}:00</small></span>
          {state.audio && <VoiceLevel stream={state.audio} />}
          {left <= 30_000 && <span className="pas-rec__left" role="status">Còn {Math.ceil(left / 1000)} giây</span>}
          {state.offline && <span className="pas-rec__left" role="status">Mạng chập chờn, vẫn đang ghi</span>}
        </div>
      )}

      {state.phase === 'finishing' && (
        <p className="pas-note" role="status">
          {state.offline ? 'Mạng chập chờn, đang thử gửi lại. Đừng đóng trang.' : `Đang lưu bản ghi${state.pending > 0 ? ` · còn ${state.pending} phần` : '…'}`}
        </p>
      )}

      {percent !== null && <UploadBar percent={percent} />}
      {(state.error || uploadError) && <p className="pas-inline-error" role="alert">{state.error ?? uploadError}</p>}
      {onUpload && (
        <input
          ref={input}
          type="file"
          hidden
          accept={(audio ? audioRule : videoRule).extensions.join(',')}
          onChange={(event) => {
            void pick(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      )}
    </div>
  );
}

export function UploadBar({ percent }: { percent: number }) {
  return (
    <div className="pas-upload" role="progressbar" aria-label="Đang tải lên" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span style={{ width: `${percent}%` }} />
      <small>{percent < 100 ? `Đang tải lên ${percent}%` : 'Đang kiểm tra file…'}</small>
    </div>
  );
}
