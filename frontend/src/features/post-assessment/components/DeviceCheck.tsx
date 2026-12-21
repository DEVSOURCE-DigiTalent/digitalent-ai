import { useEffect, useRef, useState } from 'react';
import { Camera, CircleAlert, Mic } from 'lucide-react';

const SECONDS = 5;
const HEARD = 0.06;

type Phase = 'idle' | 'asking' | 'live' | 'heard' | 'quiet' | 'error';

/** Five seconds of camera and microphone before the paper starts, so nobody begins a recording without a device that works. */
export function DeviceCheck({ camera }: { camera: boolean }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [left, setLeft] = useState(SECONDS);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const meter = useRef<HTMLElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);
  useEffect(() => {
    if (phase === 'live' && video.current && stream.current) video.current.srcObject = stream.current;
  }, [phase]);

  const fail = (text: string) => {
    setError(text);
    setPhase('error');
  };

  const run = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      fail('Trình duyệt này không bật được camera hoặc micro. Hãy dùng Chrome, Edge hoặc Safari mới.');
      return;
    }
    setPhase('asking');
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true, video: camera });
    } catch {
      fail('Chưa bật được thiết bị. Hãy bấm “Cho phép” trên trình duyệt, rồi thử lại.');
      return;
    }
    stream.current = media;
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const context = Context ? new Context() : null;
    const analyser = context?.createAnalyser();
    if (context && analyser) {
      analyser.fftSize = 512;
      context.createMediaStreamSource(media).connect(analyser);
    }
    const samples = new Uint8Array(analyser?.fftSize ?? 0);
    let peak = 0;
    let frame = 0;
    const tick = () => {
      if (analyser) {
        analyser.getByteTimeDomainData(samples);
        let top = 0;
        for (const value of samples) top = Math.max(top, Math.abs(value - 128) / 128);
        peak = Math.max(peak, top);
        meter.current?.style.setProperty('--level', String(Math.min(1, top * 2.5)));
      }
      frame = requestAnimationFrame(tick);
    };
    const finish = () => {
      cancelAnimationFrame(frame);
      window.clearInterval(timer);
      media.getTracks().forEach((track) => track.stop());
      void context?.close();
      stream.current = null;
      cleanup.current = null;
    };
    let seconds = SECONDS;
    setLeft(seconds);
    const timer = window.setInterval(() => {
      seconds -= 1;
      setLeft(seconds);
      if (seconds <= 0) {
        finish();
        setPhase(peak >= HEARD ? 'heard' : 'quiet');
      }
    }, 1000);
    cleanup.current = finish;
    tick();
    setPhase('live');
  };

  const working = phase === 'asking' || phase === 'live';
  return (
    <div className="pas-dc">
      <div className="pas-dc__head">
        <span className="pas-dc__icons" aria-hidden="true">{camera && <Camera size={16} />}<Mic size={16} /></span>
        <strong>Kiểm tra {camera ? 'camera và micro' : 'micro'}</strong>
        <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={working} onClick={() => void run()}>
          {phase === 'idle' ? 'Bật thử 5 giây' : working ? `Đang thử… ${phase === 'live' ? left : ''}` : 'Thử lại'}
        </button>
      </div>
      {phase === 'live' && (
        <div className="pas-dc__live">
          {camera && <video ref={video} muted playsInline autoPlay aria-label="Hình từ camera của bạn" />}
          <span className="pas-dc__meter" ref={meter} role="img" aria-label="Mức âm thanh từ micro"><i /></span>
          <small>Hãy nói vài câu để thử micro.</small>
        </div>
      )}
      {phase === 'heard' && <p className="pas-dc__result is-ok" role="status">Thiết bị dùng được. Micro nghe thấy bạn.</p>}
      {phase === 'quiet' && <p className="pas-dc__result is-warn" role="status"><CircleAlert size={14} aria-hidden="true" />Chưa nghe thấy tiếng. Thử nói gần micro hơn rồi kiểm tra lại.</p>}
      {phase === 'error' && <p className="pas-dc__result is-warn" role="alert"><CircleAlert size={14} aria-hidden="true" />{error}</p>}
    </div>
  );
}
