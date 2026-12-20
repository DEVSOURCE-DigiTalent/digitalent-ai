import type { CSSProperties } from 'react';
import { CalendarClock, Check, UserRound } from 'lucide-react';
import { personInitials } from '@/lib/utils';
import type { CampaignStatus } from '@/services/post-assessment.service';
import { FUNNEL_STEPS, funnelOf, phaseSegments, shareOf, type PhaseTone } from '../../lib/desk';
import { daysBetween, formatDay, todayInVietnam, type Tone } from '../../lib/post-assessment';
import { MILESTONES, nextDue, STAGE_ORDER, stageSentence, type DueStep, type Schedule, type Stage } from '../../lib/relay';
import '../../post-assessment-desk.css';

const short = (day: string) => formatDay(day).slice(0, 5);

/**
 * The campaign's three phases on one line (Giao bài · Làm bài · Chấm), each as wide as its days (never narrower than its
 * words), the phase of today filled up to today with a marker, its dates under the joints. The phase of today says how
 * many days it has left instead of its length. One image for screen readers, said in one sentence.
 */
export function PhaseBar({ schedule, tone, today = todayInVietnam(), warnAssign = false }: {
  schedule: Schedule;
  tone: PhaseTone;
  today?: string;
  /** The assign due date passed with departments still to give: its date in the warning colour. */
  warnAssign?: boolean;
}) {
  const segments = phaseSegments(schedule, tone === 'live' ? today : '0000-00-00');
  const ends = MILESTONES.slice(1);
  const current = tone === 'live' ? segments.find((s) => s.state === 'current') : undefined;
  const sentence = [
    current ? `Đang ở giai đoạn ${current.label.toLowerCase()}, ${leftOf(current.to, today)}.` : tone === 'past' ? 'Đợt đã kết thúc.' : '',
    ...MILESTONES.map((m) => `${m.label} ${formatDay(schedule[m.key])}`),
  ].filter(Boolean).join(' ');
  return (
    <div className={`pad-phases pad-phases--${tone}`} role="img" aria-label={sentence}>
      {segments.map((seg, i) => {
        const state = tone === 'past' ? 'done' : tone === 'draft' ? 'todo' : seg.state;
        return (
          <div key={seg.label} className={`pad-phase is-${state}`} style={{ '--grow': seg.days, '--fill': tone === 'past' ? 1 : seg.fill } as CSSProperties}>
            <div className="pad-phase__top" aria-hidden="true">
              <b>{seg.label}</b>
              <span>
                {state === 'done' ? <><Check size={12} />xong</>
                  : state === 'current' ? leftOf(seg.to, today)
                  : `${seg.days} ngày`}
              </span>
            </div>
            <div className="pad-phase__bar" aria-hidden="true">
              <span className="pad-phase__fill" />
              {state === 'current' && <span className="pad-phase__today" title={`Hôm nay ${formatDay(today)}`} />}
            </div>
            <div className="pad-phase__dates" aria-hidden="true">
              {i === 0 && <span className="pad-phase__date is-start"><small>Bắt đầu</small><b>{short(schedule.startDate)}</b></span>}
              <span className={`pad-phase__date is-end${i === 0 && warnAssign ? ' is-warn' : ''}`}>
                <small>{ends[i]!.label}</small><b>{short(schedule[ends[i]!.key])}</b>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function leftOf(lastDay: string, today: string): string {
  const left = daysBetween(today, lastDay);
  return left <= 0 ? 'hôm nay là ngày cuối' : `còn ${left} ngày`;
}

/** Colours of the exclusive stages, on the shared one-hue stage scale; people without a paper sit on the track. */
const SEGMENTS: Stage[] = ['working', 'submitted', 'graded', 'published', 'waiting'];

const SEGMENT_LABEL: Record<Stage, string> = {
  waiting: 'Chưa có bài',
  working: 'Đang làm',
  submitted: 'Đã nộp, chờ chấm',
  graded: 'Đã chấm',
  published: 'Đã công bố',
};

/**
 * Everybody of a task (or a campaign) on one thin bar: working, handed in, graded, published, then the people still without
 * a paper on the track. One image for screen readers ("Sale: 1 đang làm, 2 đã nộp"); a legend under it when asked.
 */
export function StageBar({ counts, subject, legend = false }: { counts: Record<Stage, number>; subject: string; legend?: boolean }) {
  const total = STAGE_ORDER.reduce((sum, s) => sum + counts[s], 0);
  const label = total === 0 ? `${subject}: chưa có ai` : `${subject}: ${stageSentence(counts)}`;
  return (
    <div className="pad-stage">
      <div className="pad-stagebar" role="img" aria-label={label}>
        {SEGMENTS.filter((s) => counts[s] > 0).map((s) => (
          <span key={s} className={`pad-seg is-${s}`} style={{ flexGrow: counts[s] }} title={`${SEGMENT_LABEL[s]}: ${counts[s]}`} />
        ))}
      </div>
      {legend && total > 0 && (
        <ul className="pad-legend" aria-hidden="true">
          {SEGMENTS.filter((s) => counts[s] > 0).map((s) => (
            <li key={s}><i className={`pad-swatch is-${s}`} />{SEGMENT_LABEL[s]} <b>{counts[s]}</b></li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The people step by step, as big numbers: eligible, given a paper, handed in, graded, published (each a share of the
 * eligible).
 */
export function PeopleFunnel({ counts }: { counts: Record<Stage, number> }) {
  const funnel = funnelOf(counts);
  return (
    <div className="pad-funnel">
      <ol className="pad-funnel__steps" aria-label="Số người theo bước">
        {FUNNEL_STEPS.map((step, i) => (
          <li key={step.key} className={funnel[step.key] === 0 && i > 0 ? 'is-zero' : undefined}>
            <span className="pad-funnel__label">{step.label}</span>
            <b className="pad-funnel__value">{funnel[step.key]}</b>
            <span className="pad-funnel__share">{i === 0 ? 'người' : shareOf(funnel[step.key], funnel.eligible) || '–'}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The next date that matters, as a chip: a running campaign's next deadline (amber two days before), a scheduled one's
 * opening day; nothing for a draft or a campaign that ended.
 */
export function DueChip({ schedule, status, today = todayInVietnam(), due: given }: {
  schedule: Schedule;
  status: CampaignStatus;
  today?: string;
  /** A deadline picked by the page (`taskDue`); else the campaign's next one. */
  due?: DueStep | null;
}) {
  if (status === 'SCHEDULED') {
    const left = daysBetween(today, schedule.startDate);
    return <span className="pad-due"><CalendarClock size={14} aria-hidden="true" />Mở {short(schedule.startDate)}{left > 0 ? ` · còn ${left} ngày` : ' · hôm nay'}</span>;
  }
  if (status !== 'OPEN') return null;
  const due = given === undefined ? nextDue(schedule, today) : given;
  if (!due) return <span className="pad-due"><CalendarClock size={14} aria-hidden="true" />Đã qua hạn chấm</span>;
  return (
    <span className={`pad-due${due.soon ? ' is-soon' : ''}`}>
      <CalendarClock size={14} aria-hidden="true" />
      {due.label} {short(due.day)} · {due.daysLeft === 0 ? 'hôm nay' : `còn ${due.daysLeft} ngày`}
    </span>
  );
}

/** A state in words with its tone (a dot, never colour alone): "Chưa giao bài", "Chờ chấm 2 bài". */
export function StateTag({ label, tone, detail }: { label: string; tone: Tone; detail?: string }) {
  return (
    <span className={`pad-state pad-state--${tone}`}>
      <span className="pad-state__label"><i aria-hidden="true" />{label}</span>
      {detail && <small>{detail}</small>}
    </span>
  );
}

/** Who handles a task: initials and name, "Bạn", or a dashed circle with why nobody does. */
export function Who({ name, role, me = false, missing, warn = false }: {
  name?: string | null;
  role?: string;
  me?: boolean;
  missing?: string;
  warn?: boolean;
}) {
  if (!me && !name) {
    return (
      <span className={`pad-who pad-who--none${warn ? ' is-warn' : ''}`}>
        <span className="pad-avatar pad-avatar--empty" aria-hidden="true"><UserRound size={13} /></span>
        <span>{missing ?? 'Chưa có trưởng phòng'}</span>
      </span>
    );
  }
  return (
    <span className="pad-who">
      <span className={`pad-avatar${me ? ' pad-avatar--me' : ''}`} aria-hidden="true">{me ? <UserRound size={13} /> : personInitials(name)}</span>
      <span>{me ? name ?? 'Bạn phụ trách' : name}{role && !me && <small> · {role}</small>}</span>
    </span>
  );
}

