import { useId, useState, type ReactNode } from 'react';
import { AlertTriangle, BookOpen, CalendarCheck, CheckCircle2 } from 'lucide-react';
import type { CampaignCourse, CampaignStatus, TaskFlag, TaskStatus } from '@/services/post-assessment.service';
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

const COURSE_PREVIEW = 4;

/**
 * OW-51 / OW-52 / MG-17 "Phạm vi" in one compact card: the objective when given (the task page; the campaign page has it
 * in its header), the courses (the first 4, the rest folded), from which completion, and how papers are graded.
 */
export function ScopeCard({ objective, courses, completedFrom }: {
  objective?: string | null;
  courses: CampaignCourse[];
  completedFrom?: string | null;
}) {
  const id = useId();
  const [allCourses, setAllCourses] = useState(false);
  const more = courses.length - COURSE_PREVIEW;
  return (
    <section className="pas-card pas-scope-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Phạm vi</h2>
      {objective?.trim() && <p className="pas-scope-objective"><b>Mục tiêu:</b> {objective.trim()}</p>}
      <dl className="pas-facts">
        <div className="pas-fact pas-fact--wide">
          <dt><BookOpen size={14} aria-hidden="true" />Khóa học{courses.length > 1 ? ` · ${courses.length}` : ''}</dt>
          <dd>
            {courses.length === 0 ? <span className="pas-muted">Chưa chọn</span> : (
              <ul className="pas-tags pas-scope-courses" id={`${id}-courses`}>
                {(allCourses ? courses : courses.slice(0, COURSE_PREVIEW)).map((c) => <li key={c.code}>{c.title} · {levelLabel(c.tier)}</li>)}
                {more > 0 && (
                  <li className="pas-tags__more">
                    <button type="button" aria-expanded={allCourses} aria-controls={`${id}-courses`} onClick={() => setAllCourses((v) => !v)}>
                      {allCourses ? 'Thu gọn' : `+${more} khóa`}
                    </button>
                  </li>
                )}
              </ul>
            )}
          </dd>
        </div>
        <div className="pas-fact">
          <dt><CalendarCheck size={14} aria-hidden="true" />Học xong</dt>
          <dd>{completedFrom ? `Từ ${formatDay(completedFrom)}` : 'Mọi lần học xong'}</dd>
        </div>
        <div className="pas-fact">
          <dt><CheckCircle2 size={14} aria-hidden="true" />Cách chấm</dt>
          <dd>Đạt / Chưa đạt kèm nhận xét</dd>
        </div>
      </dl>
    </section>
  );
}

/** A page that could not load: the server's reason (e.g. the trial lock, out of scope), else the fallback. */
export function LoadError({ error, fallback }: { error: unknown; fallback: string }) {
  return <p role="alert" className="pas-problems pas-problems--single">{errorText(error, fallback)}</p>;
}
