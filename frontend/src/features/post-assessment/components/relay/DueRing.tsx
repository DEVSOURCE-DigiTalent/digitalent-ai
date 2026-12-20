import { formatDay } from '../../lib/post-assessment';
import type { DueStep } from '../../lib/relay';
import '../../post-assessment-relay.css';

const R = 15;
const LENGTH = 2 * Math.PI * R;

/**
 * The next deadline as a ring: the arc is the part of the current phase already gone, the number in it the days left;
 * amber from two days before (plan §5.4). The words beside it say the same for everyone.
 */
export function DueRing({ due, compact = false }: { due: DueStep; compact?: boolean }) {
  const days = due.daysLeft === 0 ? 'Hôm nay' : `Còn ${due.daysLeft} ngày`;
  return (
    <div className={`pas-rl-due${due.soon ? ' is-soon' : ''}${compact ? ' pas-rl-due--compact' : ''}`}>
      <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
        <circle className="pas-rl-due__track" cx="18" cy="18" r={R} />
        <circle
          className="pas-rl-due__arc"
          cx="18"
          cy="18"
          r={R}
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - due.elapsed)}
          transform="rotate(-90 18 18)"
        />
        <text x="18" y="18" dominantBaseline="central" textAnchor="middle">{due.daysLeft}</text>
      </svg>
      <span className="pas-rl-due__text">
        <strong>{due.label} {formatDay(due.day)}</strong>
        {!compact && <span>{days}</span>}
      </span>
    </div>
  );
}
