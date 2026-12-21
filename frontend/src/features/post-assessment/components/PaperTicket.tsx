import { Link } from 'react-router-dom';
import { ArrowRight, Check, Clock, X } from 'lucide-react';
import type { MyPaper } from '@/services/assessment-paper.service';
import { campaignOf, isPending, isSubmitted, stampOf, ticketAction, ticketRing } from '../lib/paper';
import { formatDay, type Tone } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { BlockKinds } from './blocks';

const R = 15;
const LENGTH = 2 * Math.PI * R;

/** Days left as a ring (the arc is the time already gone); amber from two days before. */
export function TicketRing({ days, elapsed, soon, size = 56 }: { days: number; elapsed: number; soon: boolean; size?: number }) {
  return (
    <svg className={`pas-tk-ring${soon ? ' is-soon' : ''}`} viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
      <circle className="pas-tk-ring__track" cx="18" cy="18" r={R} />
      <circle className="pas-tk-ring__arc" cx="18" cy="18" r={R} strokeDasharray={LENGTH} strokeDashoffset={LENGTH * elapsed} transform="rotate(-90 18 18)" />
      <text x="18" y="18" dominantBaseline="central" textAnchor="middle">{days}</text>
    </svg>
  );
}

/** An ink stamp, tilted a little; `drop` plays the one moment it lands (the only place in the flow that overshoots). */
export function Stamp({ tone, drop = false, children }: { tone: Tone; drop?: boolean; children: string }) {
  return <span className={`pas-stamp pas-stamp--${tone}${drop ? ' is-drop' : ''}`}>{children}</span>;
}

/** The left stub of a ticket: what the date means for this paper. */
function Stub({ paper }: { paper: MyPaper }) {
  if (isPending(paper.status) && !paper.overdue) {
    const ring = ticketRing(paper);
    return (
      <>
        <TicketRing {...ring} />
        <span className="pas-tk__stubtext"><b>Hạn nộp</b>{formatDay(paper.dueAt)}</span>
      </>
    );
  }
  if (isPending(paper.status)) {
    return (
      <>
        <span className="pas-tk__mark is-bad"><Clock size={22} aria-hidden="true" /></span>
        <span className="pas-tk__stubtext"><b>Quá hạn</b>{formatDay(paper.dueAt)}</span>
      </>
    );
  }
  const missed = paper.status === 'EXPIRED';
  return (
    <>
      <span className={`pas-tk__mark ${missed ? 'is-bad' : 'is-ok'}`}>{missed ? <X size={22} aria-hidden="true" /> : <Check size={22} aria-hidden="true" />}</span>
      <span className="pas-tk__stubtext"><b>{missed ? 'Hạn' : 'Đã nộp'}</b>{formatDay(missed ? paper.dueAt : paper.submittedAt)}</span>
    </>
  );
}

/** EM-17: one paper as a ticket: stub with the days left, the body with its name and parts, one action. The whole ticket opens it. */
export function PaperTicket({ paper }: { paper: MyPaper }) {
  const action = ticketAction(paper);
  const campaign = campaignOf(paper);
  const stamp = isSubmitted(paper.status) || paper.status === 'EXPIRED' ? stampOf(paper.status) : null;
  const fresh = paper.status === 'ASSIGNED' && !paper.overdue;
  const primary = isPending(paper.status) && !paper.overdue;
  return (
    <li className={`pas-tk${primary ? ' is-open' : ''}${paper.overdue && isPending(paper.status) ? ' is-late' : ''}`}>
      <Link className="pas-tk__link" to={POST_ASSESSMENT_PATHS.myPaper(paper.id)} aria-label={`${action}: ${paper.title}`}>
        <div className="pas-tk__stub"><Stub paper={paper} /></div>
        <div className="pas-tk__body">
          <h3 className="pas-tk__title">
            <span>{paper.title}</span>
            {fresh && <em className="pas-tk__new">Mới</em>}
          </h3>
          {campaign && <p className="pas-tk__campaign">{campaign}</p>}
          <BlockKinds kinds={paper.sectionKinds} named />
        </div>
        <span className="pas-tk__go">
          {stamp ? <Stamp tone={stamp.tone}>{stamp.text}</Stamp> : null}
          <span className={`pas-btn ${primary ? 'pas-btn--primary' : 'pas-btn--ghost'}`}>{action}<ArrowRight size={15} aria-hidden="true" /></span>
        </span>
      </Link>
    </li>
  );
}
