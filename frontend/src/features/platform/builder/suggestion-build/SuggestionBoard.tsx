import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { FastForward, Plus, Sparkles } from 'lucide-react';
import type { ModuleContentSuggestion } from '@/services/content-ai.service';
import { usePrefersReducedMotion } from '@/features/public/landing/hooks/use-prefers-reduced-motion';
import type { ModuleAi } from '../use-module-ai';
import { BUILD_CURSORS, CursorLayer } from './cursor-layer';
import { pageTitle } from './page-title';
import { prepareTypewriter } from './typewriter';
import './suggestion-board.css';
import { sanitizeHtml } from '@/lib/sanitize-html';

/** What the AI is asked for in one suggestion (GeminiService.SuggestionPrompt). */
const REQUESTED_PAGES = 4;
const REQUESTED_QUESTIONS = 10;

type Lesson = ModuleContentSuggestion['lessons'][number];
type Question = ModuleContentSuggestion['questions'][number];
type Mode = 'static' | 'build' | 'hidden';
type Speed = MutableRefObject<number>;

const easeOut = (p: number) => 1 - (1 - p) ** 3;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** Seconds since `active` turned on (0 while off). */
function useElapsed(active: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) return;
    const start = Date.now();
    setSeconds(0);
    const timer = window.setInterval(() => setSeconds((Date.now() - start) / 1000), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return seconds;
}

/**
 * "Gợi ý của AI" written in place: the suggestion streams in piece by piece (each page, each question as soon as the
 * AI has written it) and the named cursors build every real piece where it stays — the writer draws the page's frame
 * and types its title, the editor types its text, the question maker drags each question in and ticks its answer.
 * Pieces that arrive while another is being built wait their turn; the queue speeds the typing up so the page never
 * lags far behind the AI, and "Hiện hết ngay" shows everything at once. With reduced motion pieces appear as they come.
 */
export function SuggestionBoard({ ai, editable, streaming }: { ai: ModuleAi; editable: boolean; streaming: boolean }) {
  const lessons = ai.suggestion?.lessons ?? [];
  const questions = ai.suggestion?.questions ?? [];
  const total = lessons.length + questions.length;
  const reduced = usePrefersReducedMotion();
  const [built, setBuilt] = useState(() => (streaming ? 0 : total));
  const [skip, setSkip] = useState(false);
  const elapsed = useElapsed(streaming);
  const boardRef = useRef<HTMLDivElement>(null);
  const layer = useRef(new CursorLayer()).current;
  const speed = useRef(1);

  // A new suggestion starts: build it from the first piece
  useEffect(() => {
    if (!streaming) return;
    setBuilt(0);
    setSkip(false);
  }, [streaming]);

  // Arrival order of the pieces (pages come first in the AI's answer, but nothing relies on it)
  const order = useRef<string[]>([]);
  if (total < order.current.length) order.current = [];
  const known = (prefix: string) => order.current.filter((key) => key[0] === prefix).length;
  for (let i = known('l'); i < lessons.length; i++) order.current.push(`l${i}`);
  for (let i = known('q'); i < questions.length; i++) order.current.push(`q${i}`);

  const animate = !reduced && !skip;
  const shown = animate ? Math.min(built, total) : total;
  const modeOf = (key: string): Mode => {
    const step = order.current.indexOf(key);
    if (step < shown) return 'static';
    return step === shown && animate ? 'build' : 'hidden';
  };
  const backlog = Math.max(0, total - shown - 1);
  // Faster while pieces wait (the AI writes a whole module in ~10 s), but never too fast to follow: at most 3×,
  // 4.5× once the AI is done; "Hiện hết ngay" is there for whoever does not want to watch
  speed.current = Math.min(3, 1 + 0.25 * backlog) * (streaming ? 1 : 1.5);
  const building = animate && shown < total;
  const finishBuild = () => setBuilt((b) => b + 1);

  // The cursors stay while there is work, then head off
  const working = animate && (streaming || building);
  const [present, setPresent] = useState(working);
  useEffect(() => {
    if (working) {
      setPresent(true);
      return;
    }
    layer.leave();
    const timer = window.setTimeout(() => setPresent(false), 800);
    return () => window.clearTimeout(timer);
  }, [working, layer]);

  useEffect(() => {
    if (!present) return;
    layer.attach(boardRef.current);
    let frame = requestAnimationFrame(function loop(now) {
      layer.tick(now);
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [present, layer]);

  const waiting = streaming && shown >= total;
  const nextPage = waiting && lessons.length < REQUESTED_PAGES && questions.length === 0 ? lessons.length + 1 : null;
  const nextQuestion = waiting && nextPage === null && questions.length < REQUESTED_QUESTIONS ? questions.length + 1 : null;
  const live = !streaming ? null
    : lessons.length < REQUESTED_PAGES && questions.length === 0 ? `đang viết trang ${lessons.length + 1}`
      : questions.length < REQUESTED_QUESTIONS ? `đang viết câu hỏi ${questions.length + 1}` : 'đang hoàn tất';

  return (
    <details className="ai-details ai-suggestions" open aria-label="Gợi ý của AI">
      <summary>
        Gợi ý của AI: {lessons.length} trang · {questions.length} câu hỏi
        {live && <span className="ai-board__live"><Sparkles size={13} aria-hidden="true" />AI {live} · {clock(elapsed)}</span>}
      </summary>
      <div className="ai-board" ref={boardRef}>
        {building && (backlog > 0 || !streaming) && (
          <div className="ai-board__toolbar">
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setSkip(true)}>
              <FastForward size={14} aria-hidden="true" />Hiện hết ngay
            </button>
          </div>
        )}
        {ai.suggestion?.note && <p className="ai-note">{ai.suggestion.note}</p>}

        {lessons.map((lesson, n) => {
          const key = `l${n}`;
          const mode = modeOf(key);
          if (mode === 'hidden') return null;
          return (
            <LessonCard
              key={key} lesson={lesson} index={n} mode={mode} speed={speed} layer={layer} onBuilt={finishBuild}
              canAdd={editable && !ai.added.has(key)} added={ai.added.has(key)} onAdd={() => void ai.addLesson(key, lesson.html)}
            />
          );
        })}
        {nextPage !== null && <PendingPage number={nextPage} layer={present ? layer : null} />}

        {(questions.length > 0 || nextQuestion !== null) && (
          <ol className="ai-questions">
            {questions.map((question, n) => {
              const key = `q${n}`;
              const mode = modeOf(key);
              if (mode === 'hidden') return null;
              return (
                <QuestionCard
                  key={key} question={question} mode={mode} speed={speed} layer={layer} onBuilt={finishBuild}
                  canAdd={editable && !ai.added.has(key)} added={ai.added.has(key)} onAdd={() => void ai.addQuestion(key, question)}
                />
              );
            })}
            {nextQuestion !== null && <PendingQuestion number={nextQuestion} layer={present ? layer : null} />}
          </ol>
        )}

        {present && (
          <div className="ai-board__cursors" aria-hidden="true">
            {BUILD_CURSORS.map(({ id, name, color }) => (
              <span key={id} ref={(el) => layer.register(id, el)} className="ai-board__cursor" style={{ ['--cursor' as string]: color }}>
                <svg viewBox="0 0 16 20" width="16" height="20"><path d="M1 1 L1 16 L5 12.4 L8 19 L10.6 17.8 L7.7 11.4 L13 11.4 Z" /></svg>
                <span className="ai-board__name">{name}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

/** Runs `step(seconds)` every frame until it returns true; the seconds follow the build speed. */
function useBuildLoop(active: boolean, speed: Speed, step: (dt: number) => boolean, deps: unknown[]) {
  useLayoutEffect(() => {
    if (!active) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (Math.min(64, now - last) / 1000) * speed.current;
      last = now;
      if (!step(dt)) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ...deps]);
}

function LessonCard({ lesson, index, mode, speed, layer, onBuilt, canAdd, added, onAdd }: {
  lesson: Lesson; index: number; mode: Mode; speed: Speed; layer: CursorLayer; onBuilt: () => void;
  canAdd: boolean; added: boolean; onAdd: () => void;
}) {
  const cardRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const title = pageTitle(lesson.title) || `Trang ${index + 1}`;
  const building = mode === 'build';
  const run = useRef<{ phase: number; p: number; writer?: ReturnType<typeof prepareTypewriter> }>({ phase: 0, p: 0 });

  // The server cleaned this HTML with the same sanitizer as the TEXT blocks.
  useLayoutEffect(() => {
    const body = bodyRef.current!;
    const titleEl = titleRef.current!;
    const card = cardRef.current;
    body.innerHTML = sanitizeHtml(lesson.html);
    if (!building) {
      titleEl.textContent = title;
      return;
    }
    titleEl.textContent = '';
    const writer = prepareTypewriter(body);
    run.current = { phase: 0, p: 0, writer };
    return () => {
      writer.finish();
      card?.style.removeProperty('--reveal');
      titleEl.textContent = title;
    };
  }, [lesson.html, title, building]);

  useBuildLoop(building, speed, (dt) => {
    const card = cardRef.current;
    const state = run.current;
    if (!card || !state.writer) return true;
    if (state.phase === 0) {
      // The writer drags the page's frame out from its top left corner
      state.p = Math.min(1, state.p + dt / 0.45);
      const r = easeOut(state.p);
      card.style.setProperty('--reveal', String(r));
      const start = layer.pointOf(card, 'start');
      if (start) layer.aim('writer', { x: start.x + card.offsetWidth * r, y: start.y + card.offsetHeight * r }, true);
      if (state.p >= 1) { state.phase = 1; state.p = 0; card.style.removeProperty('--reveal'); }
    } else if (state.phase === 1) {
      state.p += dt * 40;
      titleRef.current!.textContent = title.slice(0, Math.floor(state.p));
      layer.aim('writer', layer.pointOf(titleRef.current!, 'end', 3, 6));
      if (state.p >= title.length) { state.phase = 2; state.p = 0; }
    } else if (state.phase === 2) {
      state.p += dt * 240;
      const caret = state.writer.show(state.p);
      layer.aim('editor', layer.pointOf(caret, 'end', 2, 7));
      if (state.p >= state.writer.total) { state.phase = 3; }
    } else {
      state.writer.finish();
      onBuilt();
      return true;
    }
    return false;
  }, [lesson.html, title]);

  return (
    <article ref={cardRef} className="ai-suggest" data-building={building || undefined}>
      <div className="ai-suggest__head">
        <h4>Trang gợi ý: <span ref={titleRef} /></h4>
        <button type="button" className="btn btn-ghost btn-small" disabled={!canAdd || mode !== 'static'} onClick={onAdd}>
          <Plus size={14} aria-hidden="true" />{added ? 'Đã thêm' : 'Thêm thành trang mới'}
        </button>
      </div>
      <div className="ai-html" ref={bodyRef} />
    </article>
  );
}

function QuestionCard({ question, mode, speed, layer, onBuilt, canAdd, added, onAdd }: {
  question: Question; mode: Mode; speed: Speed; layer: CursorLayer; onBuilt: () => void;
  canAdd: boolean; added: boolean; onAdd: () => void;
}) {
  const building = mode === 'build';
  const cardRef = useRef<HTMLLIElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const optionRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const [revealed, setRevealed] = useState(building ? 0 : question.options.length);
  const [ticked, setTicked] = useState(!building);
  const run = useRef({ phase: 0, p: 0 });
  const correct = question.options.findIndex((o) => o.isCorrect);

  useLayoutEffect(() => {
    if (!building) {
      setRevealed(question.options.length);
      setTicked(true);
      return;
    }
    const textEl = textRef.current!;
    run.current = { phase: 0, p: 0 };
    setRevealed(0);
    setTicked(false);
    textEl.textContent = '';
    return () => { textEl.textContent = question.text; };
  }, [building, question.text, question.options.length]);

  useBuildLoop(building, speed, (dt) => {
    const card = cardRef.current;
    const state = run.current;
    if (!card) return true;
    if (state.phase === 0) {
      // Dragged in from the right
      state.p = Math.min(1, state.p + dt / 0.4);
      const r = easeOut(state.p);
      card.style.transform = `translateX(${(1 - r) * 56}px)`;
      card.style.opacity = String(r);
      layer.aim('quiz', layer.pointOf(card, 'start', 22, 16), true);
      if (state.p >= 1) { state.phase = 1; state.p = 0; card.style.removeProperty('transform'); card.style.removeProperty('opacity'); }
    } else if (state.phase === 1) {
      state.p += dt * 110;
      textRef.current!.textContent = question.text.slice(0, Math.floor(state.p));
      layer.aim('quiz', layer.pointOf(textRef.current!, 'end', 3, 6));
      if (state.p >= question.text.length) { state.phase = 2; state.p = 0; }
    } else if (state.phase === 2) {
      state.p += dt / 0.16;
      const count = Math.min(question.options.length, Math.floor(state.p) + 1);
      setRevealed(count);
      const li = optionRefs.current[count - 1];
      if (li) layer.aim('quiz', layer.pointOf(li, 'end', 4, 4));
      if (state.p >= question.options.length) { state.phase = 3; state.p = 0; }
    } else if (state.phase === 3) {
      // The right answer is ticked
      state.p += dt / 0.35;
      const li = optionRefs.current[correct];
      if (li) layer.aim('quiz', layer.pointOf(li, 'start', 10, li.offsetHeight / 2), state.p > 0.6);
      if (state.p >= 1) { setTicked(true); state.phase = 4; state.p = 0; }
    } else {
      state.p += dt / 0.25;
      if (state.p >= 1) { onBuilt(); return true; }
    }
    return false;
  }, [question.text]);

  return (
    <li ref={cardRef} data-building={building || undefined}>
      <p><span ref={textRef}>{building ? null : question.text}</span></p>
      <ul>
        {question.options.map((o, i) => (
          <li key={i} data-correct={(o.isCorrect && ticked) || undefined} data-type-wait={i >= revealed || undefined}>
            <span ref={(el) => { optionRefs.current[i] = el; }}>
              {String.fromCharCode(65 + i)}. {o.text}{o.isCorrect && ticked ? ' ✓' : ''}
            </span>
          </li>
        ))}
      </ul>
      {question.explanation && ticked && <small>{question.explanation}</small>}
      <button type="button" className="btn btn-ghost btn-small" disabled={!canAdd || mode !== 'static'} onClick={onAdd}>
        <Plus size={14} aria-hidden="true" />{added ? 'Đã thêm' : 'Thêm vào câu hỏi ôn tập'}
      </button>
    </li>
  );
}

/** The page the AI is writing now: an empty frame the writer keeps a hand on until the page arrives. */
function PendingPage({ number, layer }: { number: number; layer: CursorLayer | null }) {
  const ref = useRef<HTMLElement>(null);
  usePendingAim(ref, layer, 'writer');
  return (
    <article ref={ref} className="ai-suggest ai-suggest--pending" aria-live="polite">
      <div className="ai-suggest__head"><h4>Trang gợi ý {number}</h4><span>AI đang viết…</span></div>
      <div className="ai-pending-lines" aria-hidden="true"><span /><span /><span /></div>
    </article>
  );
}

function PendingQuestion({ number, layer }: { number: number; layer: CursorLayer | null }) {
  const ref = useRef<HTMLLIElement>(null);
  usePendingAim(ref, layer, 'quiz');
  return <li ref={ref} className="ai-question--pending" aria-live="polite">Câu {number} · AI đang viết…</li>;
}

function usePendingAim(ref: MutableRefObject<HTMLElement | null>, layer: CursorLayer | null, cursor: 'writer' | 'quiz') {
  useEffect(() => {
    if (!layer) return;
    let frame = requestAnimationFrame(function loop(now) {
      const el = ref.current;
      if (el) {
        const corner = layer.pointOf(el, 'corner', -28 + Math.sin(now / 520) * 6, -14 + Math.cos(now / 610) * 4);
        layer.aim(cursor, corner);
      }
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [ref, layer, cursor]);
}
