import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { translateUi } from '@/lib/i18n';
import type { InviteProgress } from '@/lib/trial-invite-sequence';
import { mailboxCount, mailboxOf, mailboxStates } from '@/lib/mail-route';
import './invite-mail-route.css';

/** Widths of the post office at the start of the street and of the survey flag at its end, in px. */
const OFFICE = 76;
const FINISH = 56;
/** Centre of a mailbox along the street, as a CSS length. */
const along = (fraction: number) => `calc(${OFFICE}px + (100% - ${OFFICE + FINISH}px) * ${fraction.toFixed(4)})`;

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!query) return;
    const change = () => setReduce(query.matches);
    query.addEventListener?.('change', change);
    return () => query.removeEventListener?.('change', change);
  }, []);
  return reduce;
}

/**
 * The invitation progress drawn as a postman's round: he leaves the post office, stops at each person's mailbox and
 * holds up their letter while the server sends it, drops it in (the flag goes up, red when the letter came back) and
 * rides to the next; at the end of the street the survey flag goes up. Decorative: the progress bar around it carries
 * the numbers for screen readers.
 */
export function MailRoute({ progress, closing }: { progress: InviteProgress; closing?: 'waiting' | 'running' }) {
  const streetRef = useRef<HTMLDivElement>(null);
  const [streetWidth, setStreetWidth] = useState(0);
  const [leftOffice, setLeftOffice] = useState(false);
  const [riding, setRiding] = useState(false);
  const reduce = usePrefersReducedMotion();
  const { done, total, outcomes = [], current } = progress;
  const finished = total > 0 && done >= total;

  useEffect(() => {
    const street = streetRef.current;
    if (!street) return;
    const measure = () => setStreetWidth(Math.max(0, street.clientWidth - OFFICE - FINISH));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(street);
    return () => observer.disconnect();
  }, []);

  // The postman starts at the post office and sets off on the next frame, so the first ride is seen.
  useEffect(() => {
    const id = requestAnimationFrame(() => setLeftOffice(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const boxes = mailboxCount(total, streetWidth);
  const states = mailboxStates(done, total, boxes, outcomes);
  const stop = finished ? 'finish' : `${mailboxOf(done, total, Math.max(boxes, 1))}`;
  // Where the postman stops, measured at the letter he holds up: at the post office door, over a mailbox, before
  // the survey flag. Leaving a mailbox uncovers it just as its flag goes up.
  const postmanAt = !leftOffice
    ? `${OFFICE / 2 + 10}px`
    : finished
      ? 'calc(100% - 64px)'
      : along((mailboxOf(done, total, Math.max(boxes, 1)) + 0.5) / Math.max(boxes, 1));

  // Riding between two stops: wheels turn, the letter goes back in the bag.
  useEffect(() => {
    if (reduce || !leftOffice) return;
    setRiding(true);
  }, [stop, leftOffice, reduce]);

  const lastBox = done > 0 && boxes > 0 ? mailboxOf(done - 1, total, boxes) : -1;
  const lastReturned = done > 0 && outcomes[done - 1] === 'returned';
  const sent = outcomes.filter((outcome) => outcome === 'sent').length || (outcomes.length ? 0 : done);

  return (
    <div
      ref={streetRef}
      className="tmr"
      data-riding={riding ? 'true' : 'false'}
      data-finished={finished ? 'true' : 'false'}
      data-reduce={reduce ? 'true' : 'false'}
      aria-hidden="true"
      style={{ '--tmr-office': `${OFFICE}px`, '--tmr-finish': `${FINISH}px` } as CSSProperties}
    >
      <PostOffice />

      {states.map((state, box) => (
        <span key={box} className="tmr-box" data-state={state} style={{ left: along((box + 0.5) / boxes) }}>
          <Mailbox />
        </span>
      ))}

      <FinishFlag up={finished} opening={closing === 'running'} />

      <div className="tmr-road" />
      <div className="tmr-trail" style={{ width: postmanAt }} />

      {lastBox >= 0 && !reduce && (
        <span
          key={`drop-${done}`}
          className="tmr-drop"
          data-returned={lastReturned ? 'true' : 'false'}
          style={{ left: along((lastBox + 0.5) / boxes) }}
        >
          <Letter />
        </span>
      )}

      <div
        className="tmr-postman"
        style={{ left: postmanAt }}
        onTransitionEnd={(event) => { if (event.propertyName === 'left') setRiding(false); }}
      >
        <Postman />
      </div>

      {(finished || current) && (
        <div className="tmr-bubble" style={{ left: `clamp(118px, ${postmanAt}, calc(100% - 118px))` }}>
          <span key={finished ? 'done' : done} className="tmr-bubble__in">
            {finished ? (
              <span className="tmr-bubble__done">
                {translateUi(`Phát xong ${sent} thư`)}
              </span>
            ) : current ? (
              <>
                <span className="tmr-bubble__to">{translateUi('Gửi')}</span>
                <span className="tmr-bubble__name">{current.fullName}</span>
                {current.department && <span className="tmr-bubble__dept">{current.department}</span>}
              </>
            ) : null}
          </span>
        </div>
      )}
    </div>
  );
}

function Mailbox() {
  return (
    <svg viewBox="0 0 30 44" width="24" height="35">
      <rect className="tmr-box__post" x="13.5" y="22" width="3" height="22" rx="1" />
      <path className="tmr-box__body" d="M4 25 V13 a9 9 0 0 1 9 -9 h4 a9 9 0 0 1 9 9 V25 Z" />
      <path className="tmr-box__slot" d="M9.5 13.5 h11" />
      <path className="tmr-box__back" d="M11 16 l4 -4 m-4 4 l4 4 m-4 -4 h8" />
      <g className="tmr-box__flag">
        <rect x="25" y="8" width="2.2" height="13" rx="1" />
        <rect x="25" y="8" width="7.5" height="5" rx="1" />
      </g>
    </svg>
  );
}

function Letter() {
  return (
    <svg viewBox="0 0 16 11" width="16" height="11">
      <rect x="0.75" y="0.75" width="14.5" height="9.5" rx="1.5" />
      <path d="M1.2 1.4 L8 6.2 L14.8 1.4" />
    </svg>
  );
}

function PostOffice() {
  return (
    <svg className="tmr-office" viewBox="0 0 64 56" width="64" height="56">
      <path className="tmr-office__roof" d="M4 22 L32 6 L60 22 Z" />
      <rect className="tmr-office__wall" x="9" y="22" width="46" height="32" rx="2" />
      <rect className="tmr-office__sign" x="20" y="27" width="24" height="15" rx="2" />
      <path className="tmr-office__sign-flap" d="M21.5 28.5 L32 36 L42.5 28.5" />
      <rect className="tmr-office__door" x="27" y="44" width="10" height="10" rx="1.5" />
    </svg>
  );
}

function FinishFlag({ up, opening }: { up: boolean; opening: boolean }) {
  return (
    <span className="tmr-finish" data-up={up ? 'true' : 'false'} data-opening={opening ? 'true' : 'false'}>
      <svg viewBox="0 0 40 72" width="34" height="62">
        <rect className="tmr-finish__pole" x="8" y="6" width="3" height="66" rx="1.5" />
        <circle className="tmr-finish__knob" cx="9.5" cy="5" r="3" />
        <g className="tmr-finish__flag">
          <path d="M11 9 H36 L30 17 L36 25 H11 Z" />
          <path className="tmr-finish__tick" d="M17 17 l4 4 l7 -8" />
        </g>
      </svg>
    </span>
  );
}

function Postman() {
  return (
    <svg viewBox="0 -16 74 68" width="64" height="59">
      {/* wheels */}
      <g className="tmr-wheel">
        <circle cx="16" cy="40" r="10" />
        <g className="tmr-spokes"><path d="M16 30 V50 M7.3 35 L24.7 45 M7.3 45 L24.7 35" /></g>
      </g>
      <g className="tmr-wheel">
        <circle cx="57" cy="40" r="10" />
        <g className="tmr-spokes"><path d="M57 30 V50 M48.3 35 L65.7 45 M48.3 45 L65.7 35" /></g>
      </g>
      {/* frame */}
      <path className="tmr-frame" d="M16 40 L31 40 L43 26 L24 26 Z M43 26 L57 40 M24 26 L22 20 M43 26 L46 19 H51" />
      <path className="tmr-seat" d="M17.5 20 H26" />
      {/* mail bag on the rack */}
      <rect className="tmr-bag" x="3" y="23" width="17" height="12" rx="3" />
      <path className="tmr-bag__flap" d="M3 27.5 H20" />
      {/* rider */}
      <path className="tmr-leg" d="M23 20 L32 30 L30 40" />
      <path className="tmr-body" d="M23 20 L33 8" />
      <path className="tmr-arm tmr-arm--bar" d="M32 10 L46 19" />
      <path className="tmr-arm tmr-arm--up" d="M32 10 L40 -2" />
      <circle className="tmr-head" cx="35.5" cy="3.5" r="4.6" />
      <path className="tmr-cap" d="M30.8 2.6 a4.8 4.8 0 0 1 9.4 0 Z M39.6 2.4 H44" />
      {/* the letter held up at a mailbox */}
      <g className="tmr-held">
        <rect x="36" y="-14.5" width="15" height="10.5" rx="1.6" />
        <path d="M36.6 -13.8 L43.5 -8.8 L50.4 -13.8" />
      </g>
    </svg>
  );
}
