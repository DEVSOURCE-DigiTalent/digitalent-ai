import { useId, useState } from 'react';
import { BookOpen, CalendarClock, Target } from 'lucide-react';
import { personInitials } from '@/lib/utils';
import type { PaperPage } from '@/services/assessment-paper.service';
import type { TaskDetail } from '@/services/post-assessment.service';
import { daysUntil, dueLabel, formatDay, levelLabel } from '../lib/post-assessment';

const FACES = 6;
const COURSES = 4;
/** An objective longer than this is folded to four lines. */
const LONG_OBJECTIVE = 160;

/**
 * Beside the start of a paper: who it is for, what the campaign wants, what they learned and by when it must be handed
 * out. The people and the dates come from the task, which only whoever runs it reads (not R&D or a mentor helping).
 */
export function StartContext({ page, detail }: { page: PaperPage; detail?: TaskDetail }) {
  const id = useId();
  const [allCourses, setAllCourses] = useState(false);
  const [fullObjective, setFullObjective] = useState(false);
  const people = detail?.eligible;
  const objective = page.campaignObjective?.trim();
  const courses = page.courses ?? [];
  const campaign = detail?.campaign;
  const long = (objective?.length ?? 0) > LONG_OBJECTIVE;
  const moreCourses = courses.length - COURSES;

  return (
    <aside className="pas-startctx" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Bài cho {page.taskTitle}</h2>
      {people && (people.length > 0 ? (
        <div className="pas-startctx__people">
          <ul className="pas-faces" aria-hidden="true">
            {people.slice(0, FACES).map((p) => <li key={p.employeeId} title={p.fullName}>{personInitials(p.fullName)}</li>)}
            {people.length > FACES && <li className="pas-faces__more">+{people.length - FACES}</li>}
          </ul>
          <b>{people.length} người làm bài</b>
        </div>
      ) : <p className="pas-startctx__none">Chưa ai đủ điều kiện.</p>)}

      {objective && (
        <div className="pas-startctx__part">
          <h3><Target size={14} aria-hidden="true" />Mục tiêu</h3>
          <p className={`pas-startctx__objective${long && !fullObjective ? ' is-clamped' : ''}`} id={`${id}-objective`}>{objective}</p>
          {long && (
            <button type="button" className="pas-linkbtn" aria-expanded={fullObjective} aria-controls={`${id}-objective`} onClick={() => setFullObjective((v) => !v)}>
              {fullObjective ? 'Thu gọn' : 'Xem thêm'}
            </button>
          )}
        </div>
      )}

      {courses.length > 0 && (
        <div className="pas-startctx__part">
          <h3><BookOpen size={14} aria-hidden="true" />Khóa họ đã học{courses.length > 1 ? ` · ${courses.length}` : ''}</h3>
          <ul className="pas-startctx__courses" id={`${id}-courses`}>
            {(allCourses ? courses : courses.slice(0, COURSES)).map((c) => (
              <li key={c.code}><span title={c.title}>{c.title}</span><em data-tier={c.tier}>{levelLabel(c.tier)}</em></li>
            ))}
          </ul>
          {moreCourses > 0 && (
            <button type="button" className="pas-linkbtn" aria-expanded={allCourses} aria-controls={`${id}-courses`} onClick={() => setAllCourses((v) => !v)}>
              {allCourses ? 'Thu gọn' : `+${moreCourses} khóa`}
            </button>
          )}
        </div>
      )}

      {campaign && (
        <div className="pas-startctx__part">
          <h3><CalendarClock size={14} aria-hidden="true" />Hạn</h3>
          <ol className="pas-startctx__dates">
            <li className="is-key">
              <span>Giao bài</span><b>{formatDay(campaign.assignDueAt)}</b>
              <em data-tone={dueTone(campaign.assignDueAt)}>{dueLabel(campaign.assignDueAt)}</em>
            </li>
            <li><span>Nộp bài</span><b>{formatDay(campaign.submitDueAt)}</b></li>
            <li><span>Chấm</span><b>{formatDay(campaign.reviewDueAt)}</b></li>
          </ol>
        </div>
      )}
    </aside>
  );
}

/** The paper must be written before it is handed out: amber in the last two days, red once the day has passed. */
function dueTone(instant: string): 'bad' | 'warn' | undefined {
  const days = daysUntil(instant);
  if (days < 0) return 'bad';
  return days <= 2 ? 'warn' : undefined;
}
