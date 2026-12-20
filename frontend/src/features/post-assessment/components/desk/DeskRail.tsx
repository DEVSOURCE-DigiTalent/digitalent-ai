import { Link } from 'react-router-dom';
import { CalendarDays, Check, UsersRound } from 'lucide-react';
import { personInitials } from '@/lib/utils';
import type { MyTask, TaskDetail } from '@/services/post-assessment.service';
import { deskPeople, type AgendaItem } from '../../lib/head-desk';
import { formatDay, weekdayOf } from '../../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../../lib/paths';
import { StateTag } from './DeskParts';
import '../../post-assessment-desk.css';

/** People shown per task before "Xem cả N người". */
const PEOPLE_SHOWN = 6;

/**
 * MG-15 "Lịch hạn": the deadlines ahead of the running tasks, the nearest first — a calendar leaf, what is due, how many
 * days are left. A "Giao bài" with everybody given a paper is ticked off; two days or less reads in the warning colour.
 */
export function DeadlinePanel({ agenda, campaigns }: { agenda: AgendaItem[]; campaigns: number }) {
  return (
    <section className="pad-rail__card" aria-labelledby="pad-agenda-title">
      <h2 id="pad-agenda-title"><CalendarDays size={16} aria-hidden="true" />Lịch hạn</h2>
      {agenda.length === 0 ? (
        <p className="pad-rail__none">Không còn hạn nào phía trước.</p>
      ) : (
        <ol className="pad-agenda">
          {agenda.map((a) => (
            <li key={a.key} className={a.done ? 'is-done' : a.soon ? 'is-soon' : undefined}>
              <span className="pad-agenda__leaf" aria-hidden="true">
                <b>{a.day.slice(8, 10)}</b>
                <small>Th{Number(a.day.slice(5, 7))}</small>
              </span>
              <span className="pad-agenda__what">
                <b>Hạn {a.label.toLocaleLowerCase('vi')}<span className="sr-only"> {formatDay(a.day)}</span></b>
                <small>{weekdayOf(a.day)}{campaigns > 1 ? ` · ${a.campaignName}` : ''}</small>
              </span>
              <span className="pad-agenda__left">
                {a.done ? <><Check size={14} aria-hidden="true" />Xong</> : a.daysLeft === 0 ? 'Hôm nay' : `còn ${a.daysLeft} ngày`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export interface PeopleGroup {
  item: MyTask;
  detail?: TaskDetail;
}

/**
 * MG-15 "Người làm bài": the people of the running tasks and where each one is — a paper to grade opens it, then the
 * people still without a paper, working, graded. One block per task when the head runs several (titled by department
 * and campaign), six people each then "Xem cả N người".
 */
export function PeoplePanel({ groups }: { groups: PeopleGroup[] }) {
  const total = groups.reduce((n, g) => n + (g.detail ? deskPeople(g.detail).length : 0), 0);
  return (
    <section className="pad-rail__card" aria-labelledby="pad-crew-title">
      <h2 id="pad-crew-title">
        <UsersRound size={16} aria-hidden="true" />Người làm bài
        {total > 0 && <span className="pad-rail__count">{total}</span>}
      </h2>
      {groups.map(({ item, detail }) => {
        const people = detail ? deskPeople(detail) : [];
        const taskPath = POST_ASSESSMENT_PATHS.managerTask(item.task.id);
        return (
          <div key={item.task.id} className="pad-crew">
            {groups.length > 1 && (
              <h3>{item.task.title}<small>{item.campaignName}</small></h3>
            )}
            {!detail ? (
              <div className="pad-crew__loading" aria-hidden="true"><i /><i /><i /></div>
            ) : people.length === 0 ? (
              <p className="pad-rail__none">Chưa ai học xong đủ khóa của vị trí mình.</p>
            ) : (
              <>
                <ul>
                  {people.slice(0, PEOPLE_SHOWN).map((p) => (
                    <li key={p.id}>
                      <span className="pad-face" aria-hidden="true">{personInitials(p.name)}</span>
                      <span className="pad-crew__who">
                        {p.assignmentId
                          ? <Link to={POST_ASSESSMENT_PATHS.submission(item.task.id, p.assignmentId)}>{p.name}</Link>
                          : <b>{p.name}</b>}
                        {p.position && <small>{p.position}</small>}
                      </span>
                      <StateTag label={p.state.label} tone={p.state.tone} />
                    </li>
                  ))}
                </ul>
                {people.length > PEOPLE_SHOWN && (
                  <Link className="pad-crew__all" to={taskPath}>Xem cả {people.length} người</Link>
                )}
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
