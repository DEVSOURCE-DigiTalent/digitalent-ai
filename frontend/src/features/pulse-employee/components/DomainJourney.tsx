import { useId, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  Flag,
  Lock,
  PenLine,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { PulseOverview } from '@/services/pulse.service';
import { personInitials } from '@/lib/utils';
import { JOURNEY_LEVELS, journeyLanes, laneStatusText, type JourneyLane, type JourneyStation } from '../lib/domain-journey';
import { levelName } from '../lib/labels';
import { PULSE_PATHS } from '../lib/paths';
import { PuLink } from './ui';
import { domainColors, domainIcon } from './domain-identity';
import { DomainRadar } from './DomainRadar';
import { useCountUp, useRevealOnce, type RevealPhase } from './use-reveal';
import '../pulse-journey.css';

/** Seconds: one lane after the other, then the road fills. */
const LANE_STAGGER = 0.09;
const FILL_START = 0.25;
const FILL_SECONDS = 1.15;

/**
 * Hành trình tới chuẩn vị trí (EM-01): bên trái tổng số khóa bắt buộc đã đạt và biểu đồ lục giác 6 lĩnh vực, bên phải mỗi lĩnh vực
 * là một đường đi qua Cơ bản → Trung cấp → Nâng cao trên cùng một thước, cờ đích ở mức vị trí cần đạt. Đường chạy tới chỗ
 * bạn đang đứng khi khối hiện ra, trạm đang học nhấp nháy, cờ thành cúp khi đạt. Mỗi đường mở lĩnh vực đó trên Lộ trình.
 */
export function DomainJourney({ overview }: { overview: PulseOverview }) {
  const lanes = journeyLanes(overview);
  const { ref, phase } = useRevealOnce<HTMLElement>();
  const titleId = useId();
  if (lanes.length === 0) return null;
  const nextCourse = overview.nextSteps[0] ?? null;
  const initials = personInitials(overview.person.fullName) || 'B';

  return (
    <section ref={ref} className={`pu-jr is-${phase}`} aria-labelledby={titleId} data-tour="emp-roadmap-matrix">
      <header className="pu-jr-head">
        <h2 id={titleId}>Hành trình tới chuẩn vị trí</h2>
        <PuLink to={PULSE_PATHS.path} kind="outline" small>
          Xem lộ trình chi tiết <ArrowRight size={13} aria-hidden="true" />
        </PuLink>
      </header>

      <div className="pu-jr-body">
        <JourneySummary overview={overview} lanes={lanes} phase={phase} />

        <div className="pu-jr-board">
          <div className="pu-jr-scale" aria-hidden="true">
            <span />
            <span className="pu-jr-scale-track">
              {JOURNEY_LEVELS.map((level) => (
                <span key={level} style={{ '--x': level / 3 } as CSSProperties}>{levelName(level)}</span>
              ))}
            </span>
            <span />
          </div>
          <ol className="pu-jr-lanes">
            {lanes.map((lane, index) => (
              <li key={lane.domain.categoryId}>
                <JourneyLaneRow
                  lane={lane}
                  index={index}
                  meTier={nextCourse?.categoryId === lane.domain.categoryId ? nextCourse.tier : null}
                  initials={initials}
                />
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function JourneySummary({ overview, lanes, phase }: { overview: PulseOverview; lanes: JourneyLane[]; phase: RevealPhase }) {
  const gradientId = useId();
  const total = overview.stats.pathCourses;
  const done = Math.min(total, overview.stats.approvedPathCourses);
  const share = total > 0 ? done / total : 0;
  const complete = total > 0 && done >= total;
  const count = useCountUp(done, phase);
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const position = overview.person.positionName;

  return (
    <aside className={`pu-jr-summary${complete ? ' is-complete' : ''}`} aria-label="Tổng tiến độ tới chuẩn vị trí">
      <span className="pu-jr-aurora" aria-hidden="true" />
      <p className="pu-jr-eyebrow">{position ? `Chuẩn vị trí ${position}` : 'Chuẩn vị trí của bạn'}</p>

      <div className="pu-jr-ring" role="img" aria-label={`Đã đạt ${done}/${total} khóa bắt buộc`}>
        <svg viewBox="0 0 160 160" aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={complete ? '#fde68a' : '#5eead4'} />
              <stop offset="1" stopColor={complete ? '#f59e0b' : '#60a5fa'} />
            </linearGradient>
          </defs>
          <circle className="pu-jr-ring-bg" cx="80" cy="80" r={radius} />
          <circle
            className="pu-jr-ring-arc"
            cx="80"
            cy="80"
            r={radius}
            stroke={`url(#${gradientId})`}
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - share)}
            opacity={share > 0 ? 1 : 0}
            style={{ '--full': `${circumference}px` } as CSSProperties}
          />
        </svg>
        <span className="pu-jr-ring-num" aria-hidden="true">
          {complete ? <Trophy size={22} /> : null}
          <strong>{count}<span>/{total}</span></strong>
          <small>khóa bắt buộc</small>
        </span>
      </div>

      <p className="pu-jr-left">
        {complete ? 'Bạn đã đạt chuẩn vị trí' : <>Còn <strong>{total - done}</strong> khóa để đạt chuẩn</>}
      </p>

      <DomainRadar overview={overview} lanes={lanes} currentDomainId={overview.nextSteps[0]?.categoryId ?? null} />
    </aside>
  );
}

const STATUS_ICONS: Record<JourneyLane['status'], ReactNode> = {
  met: <Trophy size={12} aria-hidden="true" />,
  waiting: <Clock size={12} aria-hidden="true" />,
  learning: <span className="pu-jr-live" aria-hidden="true" />,
  started: null,
  new: null,
};

/** `meTier`: level of the course in "Việc tiếp theo" when it is in this domain: you stand under it. */
function JourneyLaneRow({ lane, index, meTier, initials }: { lane: JourneyLane; index: number; meTier: number | null; initials: string }) {
  const number = lane.domain.number;
  const Icon = domainIcon(number);
  const [c1, c2] = domainColors(number);
  // "Sắp đạt" only once on the way: a domain needing one course nobody started is not almost there.
  const almost = !lane.met && lane.remaining === 1 && (lane.position > 0 || lane.status === 'learning' || lane.status === 'waiting');
  const current = meTier !== null && !lane.met;
  const me = (meTier ?? 0) / 3;
  const laneDelay = index * LANE_STAGGER;
  const p = lane.position / 3;
  const style = {
    '--c1': c1,
    '--c2': c2,
    '--p': p,
    '--goal': lane.goal / 3,
    '--me': me,
    '--lane-delay': `${laneDelay}s`,
    '--fill-delay': `${laneDelay + FILL_START}s`,
    '--fill-dur': `${FILL_SECONDS}s`,
    '--end-delay': `${laneDelay + FILL_START + FILL_SECONDS}s`,
  } as CSSProperties;
  const status = laneStatusText(lane);

  return (
    <Link
      to={`${PULSE_PATHS.path}#pu-domain-${lane.domain.categoryId}`}
      className={`pu-jr-lane is-${lane.status}${almost ? ' is-almost' : ''}${current ? ' is-current' : ''}`}
      style={style}
      aria-label={`${lane.domain.name}: ${status}, cần đạt ${levelName(lane.goal)}. Mở trên lộ trình`}
    >
      <span className="pu-jr-id">
        <span className="pu-jr-icon"><Icon size={18} aria-hidden="true" /></span>
        <span className="pu-jr-name">
          <strong>{lane.domain.name}</strong>
          <span className="pu-jr-meta">
            <span className="pu-jr-status">{STATUS_ICONS[lane.status]}{status}</span>
            {almost && (
              <span className="pu-jr-almost"><Sparkles size={11} aria-hidden="true" />Sắp đạt chuẩn</span>
            )}
          </span>
        </span>
      </span>

      <span className="pu-jr-track" aria-hidden="true">
        <span className="pu-jr-road" />
        <span className="pu-jr-road-goal" />
        <span className="pu-jr-fill" />
        <span className="pu-jr-start" />
        {lane.stations.map((station) => (
          <Station key={station.tier} station={station} lane={lane} laneDelay={laneDelay} />
        ))}
        {current ? (
          <span className={`pu-jr-me${me > 0.6 ? ' is-flip' : ''}`}><span>{initials}</span><em>Bạn ở đây</em></span>
        ) : lane.position % 1 > 0 && !lane.met ? (
          <span className="pu-jr-comet" />
        ) : null}
      </span>

      <ChevronRight className="pu-jr-go" size={18} aria-hidden="true" />
    </Link>
  );
}

function Station({ station, lane, laneDelay }: { station: JourneyStation; lane: JourneyLane; laneDelay: number }) {
  const x = station.tier / 3;
  // A passed station lights up when the road reaches it.
  const reach = lane.position > 0 ? Math.min(1, x / (lane.position / 3)) : 1;
  const style = {
    '--x': x,
    '--reach': `${laneDelay + FILL_START + FILL_SECONDS * reach}s`,
    '--pct': station.course?.progressPercent ?? 0,
  } as CSSProperties;
  const classes = [
    'pu-jr-st',
    `is-${station.state}`,
    station.goal ? 'is-goal' : '',
    station.beyond ? 'is-beyond' : '',
  ].filter(Boolean).join(' ');

  return (
    <span className={classes} style={style}>
      <span className="pu-jr-st-dot">
        {station.state === 'done' ? <Check size={14} strokeWidth={3} />
          : station.state === 'waiting' ? <Clock size={13} strokeWidth={2.6} />
          : station.state === 'final' ? <PenLine size={13} strokeWidth={2.6} />
          : station.state === 'blocked' || station.state === 'locked' ? <Lock size={11} strokeWidth={2.6} />
          : station.state === 'learning' ? <span className="pu-jr-st-core" />
          : null}
      </span>
      {station.state === 'learning' && (
        <svg className="pu-jr-st-ring" viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="17" pathLength={100} strokeDasharray="100" strokeDashoffset={100 - Math.max(6, station.course?.progressPercent ?? 0)} />
        </svg>
      )}
      {station.goal && (
        <span className={`pu-jr-flag${lane.met ? ' is-won' : ''}`}>
          {lane.met ? <Trophy size={13} strokeWidth={2.4} /> : <Flag size={12} strokeWidth={2.6} />}
          {lane.met && (
            <span className="pu-jr-burst">
              {Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--a': `${i * 45}deg` } as CSSProperties} />)}
            </span>
          )}
        </span>
      )}
      <span className="pu-jr-st-label">{levelName(station.tier)}</span>
    </span>
  );
}
