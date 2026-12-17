import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronRight, Clapperboard, Frame, Pause, Play, SkipForward, X } from 'lucide-react';
import { ReportBlueprint } from './ReportBlueprint';
import type { ReportDocument } from './report-document';
import { coverFrame, draftLayout, FRAME_MS, prefersReducedMotion, REVEAL_MS, WAVE_MS } from './report-motion';

const chapters = ['Tải dữ liệu', 'Dựng khung', 'Dựng nội dung', 'Xem trước'];

export function ReportPlayback({ report, loadingDetails, onFinish, onSkip, onCancel }: {
  report?: ReportDocument;
  loadingDetails?: ReactNode;
  onFinish: () => void;
  onSkip: () => void;
  onCancel: () => void;
}) {
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [follow, setFollow] = useState(true);
  const surface = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const clock = useRef({ step: 0, remaining: FRAME_MS });
  const ready = report !== undefined;
  const layout = report && draftLayout(report.sections);
  const active = layout?.waves[step - 1];
  const done = Boolean(layout && step > layout.waves.length);
  const phase = !ready ? 'loading' : done ? 'final' : active ? 'draw' : 'frame';
  const chapter = !ready ? 0 : done ? 3 : active ? 2 : 1;
  const chapterDuration = done ? REVEAL_MS : active && layout ? layout.waves.length * WAVE_MS : FRAME_MS;
  const next = layout?.waves[step];
  const pageTurn = Boolean(active && active.page > (layout?.waves[step - 2]?.page ?? 0));
  const frame = (!follow || done ? layout?.overview : active?.frame) ?? coverFrame;

  useLayoutEffect(() => {
    if (ready) svg.current?.setCurrentTime?.(0);
  }, [ready]);

  useLayoutEffect(() => {
    if (!ready) return;
    if (paused) svg.current?.pauseAnimations?.();
    else svg.current?.unpauseAnimations?.();
    const animations = surface.current?.getAnimations?.({ subtree: true }) ?? [];
    for (const animation of animations) {
      if (paused) animation.pause();
      else if (animation.playState === 'paused') animation.play();
    }
  }, [paused, ready, step, follow]);

  useEffect(() => {
    if (!ready) return;
    if (prefersReducedMotion()) {
      onFinish();
      return;
    }
    if (clock.current.step !== step) clock.current = { step, remaining: done ? REVEAL_MS : WAVE_MS };
    if (paused) return;
    const started = performance.now();
    const timer = window.setTimeout(() => {
      if (done) onFinish();
      else setStep((current) => current + 1);
    }, clock.current.remaining);
    return () => {
      window.clearTimeout(timer);
      clock.current.remaining = Math.max(0, clock.current.remaining - (performance.now() - started));
    };
  }, [step, ready, done, paused, onFinish]);

  const title = !ready ? 'Đang chuẩn bị dữ liệu' : done ? 'Đã dựng xong báo cáo' : active
    ? 'Đang vẽ biểu đồ và điền dữ liệu' : 'Đang vẽ khung trang';
  const focus = active?.blocks.map(({ section }) => section.title).join(' · ') ?? report?.title;
  const nextTitle = next?.blocks.map(({ section }) => section.title).join(' · ');

  return <div ref={surface} className="rs-playback" data-paused={paused} data-story-phase={phase}>
    <header className="rs-playback-bar">
      <div className="rs-playback-stage">
        <Frame size={20} aria-hidden="true" />
        <div className="rs-story-title" role="status" key={`${phase}-${step}`}>
          <strong>{title}</strong>
          {focus && <span>{pageTurn && active ? `Trang ${active.page + 1} · ` : ''}{focus}</span>}
        </div>
      </div>
      <div className="rs-playback-actions rs-toolbar-actions">
        {ready ? <>
          <label><input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} />Theo dõi nét vẽ</label>
          <button type="button" onClick={() => setPaused(!paused)}>
            {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
            {paused ? 'Tiếp tục' : 'Tạm dừng'}
          </button>
        </> : <button type="button" onClick={onCancel}><X size={16} aria-hidden="true" />Hủy</button>}
        <button type="button" onClick={onSkip}><SkipForward size={16} aria-hidden="true" />Bỏ qua hiệu ứng</button>
      </div>
    </header>
    <div className="rs-story-track">
      <ol className="rs-story-chapters" aria-label="Các bước dựng báo cáo">
        {chapters.map((label, index) => <li key={label} aria-current={index === chapter ? 'step' : undefined}
          data-complete={index < chapter}>
          {index < chapter ? <Check size={14} aria-hidden="true" /> : <i aria-hidden="true" />}{label}
          {ready && index === chapter && <span className="rs-chapter-progress" aria-hidden="true"
            style={{ animationDuration: `${chapterDuration}ms` }} />}
        </li>)}
      </ol>
      <div className="rs-story-cue" key={`${phase}-${step}`}>
        {ready ? <><Clapperboard size={14} aria-hidden="true" />
          <span>{done ? 'Đang mở bản xem trước' : nextTitle ? `Tiếp theo · ${nextTitle}` : 'Tiếp theo · Bản xem trước'}</span>
          <ChevronRight size={14} aria-hidden="true" />
        </> : loadingDetails}
      </div>
    </div>
    <div className="rs-playback-viewport" data-phase={phase} data-wave={step} data-page-turn={pageTurn}>
      <div className="rs-camera-matte" aria-hidden="true" />
      <div className="rs-awaiting-draft" aria-hidden="true"><div><i /><i /><i /><i /><i /></div></div>
      {report && layout && <ReportBlueprint report={report} layout={layout} frame={frame}
        spotlight={follow ? active : undefined} svgRef={svg} />}
    </div>
  </div>;
}
