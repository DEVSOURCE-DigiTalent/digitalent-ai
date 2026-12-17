import type { ReactNode } from 'react';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import type { CampaignCriterion, CampaignStatus, TaskFlag, TaskStatus } from '@/services/post-assessment.service';
import { CAMPAIGN_STATUS, errorText, FLAG_LABEL, formatDay, levelLabel, TASK_STATUS, type Tone } from '../lib/post-assessment';

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`pas-pill pas-pill--${tone}`}>{children}</span>;
}

export function CampaignStatusPill({ status }: { status: CampaignStatus }) {
  const s = CAMPAIGN_STATUS[status];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

export function TaskStatusPill({ status }: { status: TaskStatus }) {
  const s = TASK_STATUS[status];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

export function FlagPills({ flags }: { flags: TaskFlag[] }) {
  if (flags.length === 0) return null;
  return (
    <span className="pas-flags">
      {flags.map((flag) => <Pill key={flag} tone={flag === 'NO_MANAGER' ? 'bad' : 'warn'}>{FLAG_LABEL[flag]}</Pill>)}
    </span>
  );
}

/** Inside "Mở đợt đánh giá?": what the owner will have to handle once it is open (`openWarnings`). */
export function OpenWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <ul className="pas-openwarn" aria-label="Lưu ý trước khi mở">
      {warnings.map((w) => <li key={w}><AlertTriangle size={15} aria-hidden="true" />{w}</li>)}
    </ul>
  );
}

/** The 4 dates of a campaign; a dot fills once its day has come. */
export function Timeline({ startsAt, assignDueAt, submitDueAt, reviewDueAt, now = new Date() }: {
  startsAt: string; assignDueAt: string; submitDueAt: string; reviewDueAt: string; now?: Date;
}) {
  const items = [
    { label: 'Bắt đầu', at: startsAt },
    { label: 'Hạn giao bài', at: assignDueAt },
    { label: 'Hạn nộp bài', at: submitDueAt },
    { label: 'Hạn chấm', at: reviewDueAt },
  ];
  return (
    <ol className="pas-timeline" aria-label="Các mốc của đợt">
      {items.map((item) => (
        <li key={item.label} className={Date.parse(item.at) <= now.getTime() ? 'is-past' : undefined}>
          <span>{item.label}</span>
          <strong>{formatDay(item.at)}</strong>
        </li>
      ))}
    </ol>
  );
}

/** One line per criterion; its domain and rubric open under "Thang chấm" when the company wrote one. */
export function CriterionRow({ criterion: c }: { criterion: CampaignCriterion }) {
  const levels = c.rubric.levels.filter((l) => l.description.trim());
  const guidance = c.rubric.guidance?.trim();
  const domain = `Lĩnh vực ${c.domainNumber}: ${c.domainName}`;
  const line = (
    <>
      <span className="pas-crit__code" title={c.competencyCode}>{c.competencyCode.replace(/^TT02-/, '')}</span>
      <span className="pas-crit__name">{c.competencyName}</span>
      <Pill tone="info">Cần đạt: {levelLabel(c.targetLevel)}</Pill>
    </>
  );
  if (levels.length === 0 && !guidance) {
    return <li className="pas-crit"><div className="pas-crit__row" title={domain}>{line}<span className="pas-crit__toggle" aria-hidden="true" /></div></li>;
  }
  return (
    <li className="pas-crit">
      <details>
        <summary className="pas-crit__row">
          {line}
          <span className="pas-crit__toggle">Thang chấm<ChevronDown size={14} aria-hidden="true" /></span>
        </summary>
        <div className="pas-crit__body">
          <p>{domain}</p>
          {levels.map((l) => <p key={l.level}><b>{levelLabel(l.level)}:</b> {l.description}</p>)}
          {guidance && <p><b>Hướng dẫn chấm:</b> {guidance}</p>}
        </div>
      </details>
    </li>
  );
}

/** Criteria with their target level and the rubric written by the company. */
export function CriteriaList({ criteria }: { criteria: CampaignCriterion[] }) {
  if (criteria.length === 0) return <p className="pas-muted">Chưa có tiêu chí.</p>;
  return (
    <ul className="pas-crit-list">
      {criteria.map((c) => (
        <li key={c.id}>
          <div>
            <strong>{c.competencyCode} · {c.competencyName}</strong>
            <Pill tone="info">Cần đạt: {levelLabel(c.targetLevel)}</Pill>
          </div>
          <p>Lĩnh vực {c.domainNumber}: {c.domainName}</p>
          {c.rubric.levels.map((l) => <p key={l.level}><b>{levelLabel(l.level)}:</b> {l.description}</p>)}
          {c.rubric.guidance && <p><b>Hướng dẫn chấm:</b> {c.rubric.guidance}</p>}
        </li>
      ))}
    </ul>
  );
}

/** A page that could not load: the server's reason (e.g. the trial lock, out of scope), else the fallback. */
export function LoadError({ error, fallback }: { error: unknown; fallback: string }) {
  return <p role="alert" className="pas-problems pas-problems--single">{errorText(error, fallback)}</p>;
}
