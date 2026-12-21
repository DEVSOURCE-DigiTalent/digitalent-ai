import { useEffect, useRef, useState } from 'react';
import { Download, File as FileIcon, FileImage, FileSpreadsheet, FileText, Mic, Presentation, Trash2, Video } from 'lucide-react';
import { assessmentFileUrl, type AnswerFile, type AssessmentFile } from '@/services/assessment-paper.service';
import { formatBytes, formatDuration, isAudio, isVideo } from '../lib/paper';


function iconOf(contentType: string) {
  if (contentType.startsWith('audio/')) return Mic;
  if (contentType.startsWith('video/')) return Video;
  if (contentType.startsWith('image/')) return FileImage;
  if (/excel|spreadsheet/.test(contentType)) return FileSpreadsheet;
  if (/powerpoint|presentation/.test(contentType)) return Presentation;
  if (/word|pdf/.test(contentType)) return FileText;
  return FileIcon;
}

/**
 * A stored audio or video. A recording made by the browser has no length in its header (`duration` = Infinity): jumping to
 * its end once makes the player know it, so the bar can be dragged.
 */
export function MediaPlayer({ file, label }: { file: AssessmentFile; label: string }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [broken, setBroken] = useState(false);
  const src = assessmentFileUrl(file);
  useEffect(() => setBroken(false), [src]);

  const measure = () => {
    const media = ref.current;
    if (!media || media.duration !== Infinity) return;
    const back = () => {
      media.removeEventListener('timeupdate', back);
      media.currentTime = 0;
    };
    media.addEventListener('timeupdate', back);
    media.currentTime = 1e101;
  };

  if (broken) {
    return (
      <p className="pas-note">
        Trình duyệt không phát được file này. <a className="pas-link" href={src} download={file.fileName}>Tải về máy</a>
      </p>
    );
  }
  const props = {
    ref, src, controls: true, preload: 'metadata', 'aria-label': label, onLoadedMetadata: measure, onError: () => setBroken(true),
  } as const;
  return isAudio(file) ? <audio className="pas-audio" {...props} /> : <video className="pas-video" playsInline {...props} />;
}

/** A document: its name, size and what can be done with it. */
export function FileChip({ file, onRemove, removing }: { file: AssessmentFile; onRemove?: () => void; removing?: boolean }) {
  const Icon = iconOf(file.contentType);
  return (
    <div className="pas-filechip">
      <span className="pas-filechip__icon" aria-hidden="true"><Icon size={18} /></span>
      <span className="pas-filechip__name">
        <a href={assessmentFileUrl(file)} target="_blank" rel="noreferrer" title={file.fileName}>{file.fileName}</a>
        <small>{formatBytes(file.sizeBytes)}</small>
      </span>
      <a className="pas-iconbtn" href={assessmentFileUrl(file)} download={file.fileName} aria-label={`Tải ${file.fileName}`}><Download size={16} aria-hidden="true" /></a>
      {onRemove && (
        <button type="button" className="pas-iconbtn pas-iconbtn--danger" disabled={removing} onClick={onRemove} aria-label={`Bỏ ${file.fileName}`}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

const TRACK_LABEL = { FILE: 'File', CAMERA: 'Camera', SCREEN: 'Màn hình', AUDIO: 'Ghi âm' } as const;

/** What an employee handed in for a block: players side by side for a recording, chips for documents. */
export function AnswerFiles({ files }: { files: AnswerFile[] }) {
  const media = files.filter((f) => f.file && (isAudio(f.file) || isVideo(f.file)));
  const documents = files.filter((f) => f.file && !media.includes(f));
  return (
    <>
      {media.length > 0 && (
        <div className="pas-media" data-count={media.length}>
          {media.map((f) => (
            <figure key={f.id}>
              <MediaPlayer file={f.file!} label={TRACK_LABEL[f.kind]} />
              <figcaption>{TRACK_LABEL[f.kind]}{f.durationMs ? ` · ${formatDuration(f.durationMs)}` : ''}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {documents.length > 0 && <div className="pas-filelist">{documents.map((f) => <FileChip key={f.id} file={f.file!} />)}</div>}
    </>
  );
}

/** The live picture of a camera or a screen. */
export function LivePreview({ stream, label, mirrored }: { stream: MediaStream; label: string; mirrored?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} className={mirrored ? 'pas-video is-mirrored' : 'pas-video'} autoPlay muted playsInline aria-label={label} />;
}

/** Bars that move with the voice: the person sees that the microphone hears them. */
export function VoiceLevel({ stream }: { stream: MediaStream }) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const Context = window.AudioContext;
    if (!Context || stream.getAudioTracks().length === 0) return undefined;
    const context = new Context();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      const peak = data.reduce((max, v) => Math.max(max, Math.abs(v - 128)), 0);
      setLevel(Math.min(1, peak / 64));
    }, 100);
    return () => {
      window.clearInterval(timer);
      void context.close();
    };
  }, [stream]);
  return (
    <span className="pas-voice" role="img" aria-label={level > 0.06 ? 'Micro đang nghe thấy bạn' : 'Micro chưa nghe thấy gì'}>
      {[0.06, 0.18, 0.32, 0.5, 0.7].map((step) => <i key={step} className={level >= step ? 'is-on' : undefined} />)}
    </span>
  );
}
