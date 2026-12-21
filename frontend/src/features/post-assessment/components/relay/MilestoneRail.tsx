import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { addDays, daysBetween, formatDay, weekdayOf } from '../../lib/post-assessment';
import {
  axisOf,
  MILESTONES,
  moveMilestone,
  PHASES,
  type Axis,
  type MilestoneKey,
  type MoveLimits,
  type Schedule,
} from '../../lib/relay';
import '../../post-assessment-relay.css';

interface Props {
  schedule: Schedule;
  limits: MoveLimits;
  onChange: (schedule: Schedule) => void;
}

/** Short names on the rail; the date fields under it carry the full ones. */
const SHORT: Record<MilestoneKey, string> = { startDate: 'Bắt đầu', assignDueDate: 'Hạn giao', submitDueDate: 'Hạn nộp', reviewDueDate: 'Hạn chấm' };
/** A phase narrower than this (px) keeps its length in its title only. */
const LABEL_ROOM = 56;

/** A little room around the dates so the first and last can still be dragged out; it grows again after each drop. */
function railAxis(s: Schedule): Axis {
  const span = daysBetween(s.startDate, s.reviewDueDate);
  const pad = Math.max(3, Math.round(span * 0.08));
  return axisOf(addDays(s.startDate, -pad), addDays(s.reviewDueDate, pad + 1));
}

/** Middle of the day on the axis, 0..1. */
const at = (axis: Axis, day: string) => (daysBetween(axis.from, day) + 0.5) / axis.days;

/**
 * Step 3's road (plan §5.2): the 4 dates are handles on it. Drag them (mouse or finger), or focus one and use the arrows
 * (a day; Shift or Page Up / Down: a week). The start carries every deadline; a deadline stops one day from its
 * neighbours and shakes when it meets one. A preset or a typed date glides the handles to their new place.
 */
export function MilestoneRail({ schedule, limits, onChange }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [frozen, setFrozen] = useState<Axis | null>(null);
  const [dragging, setDragging] = useState<MilestoneKey | null>(null);
  const [nudge, setNudge] = useState<{ key: MilestoneKey; n: number } | null>(null);
  const [width, setWidth] = useState(0);
  const axis = frozen ?? railAxis(schedule);
  // a drag stays on the road it started on; a key may go past its ends (the road grows to follow)
  const dragLimits: MoveLimits = { ...limits, first: axis.from, last: addDays(axis.to, -1) };

  useEffect(() => {
    const el = track.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // a drag pushing against a neighbour shakes once, not on every pointer move
  const pressing = useRef(false);
  const move = (key: MilestoneKey, day: string, bounds: MoveLimits = limits) => {
    if (day === schedule[key]) return;
    const { schedule: next, blocked } = moveMilestone(schedule, key, day, bounds);
    if (blocked && !pressing.current) setNudge((current) => ({ key, n: (current?.n ?? 0) + 1 }));
    pressing.current = blocked && dragging !== null;
    if (next[key] !== schedule[key] || next.startDate !== schedule.startDate) onChange(next);
  };

  const dayAt = (clientX: number) => {
    const box = track.current!.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (clientX - box.left) / Math.max(box.width, 1)));
    return addDays(axis.from, Math.min(axis.days - 1, Math.floor(share * axis.days)));
  };

  const onPointerDown = (key: MilestoneKey) => (event: PointerEvent<HTMLDivElement>) => {
    if (key === 'startDate' && limits.startLocked) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setFrozen(axis); // the scale holds still under the finger
    setDragging(key);
  };
  const onPointerMove = (key: MilestoneKey) => (event: PointerEvent<HTMLDivElement>) => {
    if (dragging !== key) return;
    move(key, dayAt(event.clientX), dragLimits);
  };
  const endDrag = () => {
    pressing.current = false;
    setDragging(null);
    setFrozen(null);
  };

  const onKeyDown = (key: MilestoneKey) => (event: KeyboardEvent<HTMLDivElement>) => {
    const week = event.shiftKey || event.key === 'PageUp' || event.key === 'PageDown';
    const sign = { ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1 }[event.key];
    if (!sign) return;
    event.preventDefault();
    move(key, addDays(schedule[key], sign * (week ? 7 : 1)));
  };

  const places = MILESTONES.map((m) => at(axis, schedule[m.key]));
  const style = Object.fromEntries(places.map((p, i) => [`--p${i}`, p])) as CSSProperties;

  return (
    <div className={`pas-rl-drag${dragging ? ' is-dragging' : ''}`} style={style}>
      <div className="pas-rl-drag__track" ref={track}>
        <div className="pas-rl-drag__road" aria-hidden="true" />
        {PHASES.map((label, i) => {
          const days = daysBetween(schedule[MILESTONES[i]!.key], schedule[MILESTONES[i + 1]!.key]);
          const room = (places[i + 1]! - places[i]!) * width;
          return (
            <span
              key={label}
              className={`pas-rl-drag__phase${days <= 0 ? ' is-bad' : width > 0 && room < LABEL_ROOM ? ' is-tight' : ''}`}
              style={{ '--a': places[i], '--b': places[i + 1] } as CSSProperties}
              title={days > 0 ? `${label}: ${days} ngày` : `${label}: sai thứ tự`}
              aria-hidden="true"
            >
              {days > 0 ? `${days} ngày` : 'Sai thứ tự'}
            </span>
          );
        })}
        {MILESTONES.map((m, i) => {
          const locked = m.key === 'startDate' && Boolean(limits.startLocked);
          const day = schedule[m.key];
          return (
            <div
              key={m.key}
              role="slider"
              tabIndex={0}
              className={`pas-rl-handle pas-rl-handle--${i % 2 === 0 ? 'up' : 'down'}${locked ? ' is-locked' : ''}${dragging === m.key ? ' is-active' : ''}`}
              style={{ '--at': places[i] } as CSSProperties}
              aria-label={`${m.label} trên đường`}
              aria-valuemin={0}
              aria-valuemax={axis.days - 1}
              aria-valuenow={daysBetween(axis.from, day)}
              aria-valuetext={`${weekdayOf(day)}, ${formatDay(day)}`}
              aria-disabled={locked || undefined}
              onPointerDown={onPointerDown(m.key)}
              onPointerMove={onPointerMove(m.key)}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={locked ? undefined : onKeyDown(m.key)}
            >
              <span
                key={nudge?.key === m.key ? nudge.n : 0}
                className={`pas-rl-handle__knob${nudge?.key === m.key ? ' is-nudged' : ''}`}
                aria-hidden="true"
              />
              <span className="pas-rl-handle__tag" aria-hidden="true">{SHORT[m.key]} <b>{formatDay(day).slice(0, 5)}</b></span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
