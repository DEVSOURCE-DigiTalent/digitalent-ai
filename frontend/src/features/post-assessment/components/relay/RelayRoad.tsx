import type { CSSProperties } from 'react';
import { formatDay, phases, todayInVietnam } from '../../lib/post-assessment';
import { MILESTONES, ownAxis, roadOf, todayOn, type Axis, type MilestoneKey, type Schedule } from '../../lib/relay';
import '../../post-assessment-relay.css';

export type RoadTone = 'live' | 'draft' | 'past';

interface Props {
  schedule: Schedule;
  /** The axis the road is drawn on; its own days by default. */
  axis?: Axis;
  today?: string;
  tone?: RoadTone;
  /** `full`: phase lengths above, the 4 dates below, today marked. `bar`: the road alone (list rows). */
  variant?: 'full' | 'bar';
  /** A date that slipped (assign due date passed with departments left): a warning dot on it. */
  warnAt?: MilestoneKey;
  /** Read by screen readers instead of the drawing. */
  label?: string;
}

/** Share of each phase already behind today: a segment fills from its left edge (transform, so it can glide). */
function fills(cuts: [number, number], passed: number): number[] {
  const edges = [0, cuts[0], cuts[1], 1];
  return [0, 1, 2].map((i) => {
    const from = edges[i]!;
    const to = edges[i + 1]!;
    return to > from ? Math.min(1, Math.max(0, (passed - from) / (to - from))) : 0;
  });
}

/**
 * The campaign's road: three phases (Giao bài, Làm bài, Chấm) between its 4 dates, filled up to today. Drawn the same
 * way on the list (a bar on the axis shared by every campaign) and on the campaign page (its own days, with the dates).
 */
export function RelayRoad({ schedule, axis, today = todayInVietnam(), tone = 'live', variant = 'full', warnAt, label }: Props) {
  const on = axis ?? ownAxis(schedule);
  const road = roadOf(schedule, on, today);
  const parts = phases(schedule);
  const widths = [road.cuts[0], road.cuts[1] - road.cuts[0], 1 - road.cuts[1]];
  const filled = tone === 'draft' ? [0, 0, 0] : fills(road.cuts, road.passed);
  const todayAt = tone === 'past' ? null : todayOn(on, today);
  const ownToday = variant === 'bar' ? todayOn(ownAxis(schedule), today) : null;
  const warnIndex = warnAt ? MILESTONES.findIndex((m) => m.key === warnAt) : -1;
  const style = { '--l': road.left, '--w': road.width } as CSSProperties;

  return (
    <div className={`pas-rl pas-rl--${variant} pas-rl--${tone}`} style={style} role={label ? 'img' : undefined} aria-label={label}>
      <div className="pas-rl__track">
        {variant === 'full' && (
          <ol className="pas-rl__phases" aria-hidden={label ? true : undefined}>
            {parts.map((part, i) => (
              <li key={part.key} style={{ flexGrow: Math.max(widths[i]!, 0.0001) } as CSSProperties}>
                <span className="pas-rl__ph"><span>{part.label}</span> <b>{part.days > 0 ? `${part.days} ngày` : 'Sai thứ tự'}</b></span>
              </li>
            ))}
          </ol>
        )}
        <div className="pas-rl__road" aria-hidden="true">
          {widths.map((w, i) => (
            <span key={i} className={`pas-rl__seg pas-rl__seg--${i + 1}`} style={{ flexGrow: Math.max(w, 0.0001) } as CSSProperties}>
              <i style={{ transform: `scaleX(${filled[i]})` }} />
            </span>
          ))}
          {warnIndex > 0 && (
            <span className="pas-rl__warn" style={{ '--at': road.cuts[warnIndex - 1] ?? 1 } as CSSProperties} />
          )}
        </div>
        {variant === 'bar' && tone !== 'past' && (todayAt !== null || ownToday !== null) && (
          // --at on the shared axis, --own on the campaign's own days (narrow rows draw the road on those)
          <span
            className={`pas-rl__now${todayAt === null ? ' no-shared' : ''}${ownToday === null ? ' no-own' : ''}`}
            style={{ '--at': todayAt ?? 0, '--own': ownToday ?? 0 } as CSSProperties}
            aria-hidden="true"
          />
        )}
        {variant === 'full' && todayAt !== null && (
          <span className={`pas-rl__today${todayAt > 0.92 ? ' is-late' : todayAt < 0.08 ? ' is-start' : ''}`} style={{ '--at': todayAt } as CSSProperties} aria-hidden="true"><span>Hôm nay</span></span>
        )}
        {variant === 'full' && (
          <ol className="pas-rl__stops" aria-hidden={label ? true : undefined}>
            {MILESTONES.map((m, i) => {
              const day = schedule[m.key];
              // a deadline sits at the end of its day, where its phase ends on the road
              const at = road.left + road.width * [0, road.cuts[0], road.cuts[1], 1][i]!;
              const reached = tone !== 'draft' && (i === 0 ? day <= today : day < today);
              return (
                <li key={m.key} className={`${reached ? 'is-reached' : ''}${i === warnIndex ? ' is-warn' : ''}`} style={{ '--at': at } as CSSProperties}>
                  <span>{m.label}</span>
                  <strong>{formatDay(day)}</strong>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
