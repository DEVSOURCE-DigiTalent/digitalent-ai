import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, CircleCheck, ClipboardCheck, Search } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { personInitials } from '@/lib/utils';
import { useMyPostAssessmentTasks, usePostAssessmentTaskDetails } from '@/hooks/use-post-assessments';
import { useGradingQueue } from '@/hooks/use-assessment-grading';
import type { MyTask, TaskDetail } from '@/services/post-assessment.service';
import { GradingQueueList } from '../components/GradingQueueList';
import { FlagPills, LoadError } from '../components/parts';
import { DeadlinePanel, PeoplePanel } from '../components/desk/DeskRail';
import { TaskProgress } from '../components/desk/TaskProgress';
import { useTabIndicator } from '../components/relay/use-tab-indicator';
import { formatDay, pageWindow } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { DESK_PAGE_SIZE, deskAgenda, deskGo, deskNextLine, deskPage, deskPeople, isLiveTask, taskProgress, type DeskGo, type DeskView } from '../lib/head-desk';
import { deskHeadline, deskTasks, type DeskTask } from '../lib/task-flow';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';
import '../post-assessment-grading.css';
import '../post-assessment-relay.css';
import '../post-assessment-desk.css';

/** Running tasks whose people are listed on the right. */
const PEOPLE_GROUPS = 3;
/** Running tasks whose detail is loaded for the right column (the cards of the page shown load theirs too). */
const RAIL_TASKS = 10;
/** The search box shows from this many tasks. */
const SEARCH_FROM = 7;
const FACES = 5;

/**
 * MG-15 "Đánh giá sau học" for a department head, a desk in two columns (2026-12-20). Left: one sentence saying what
 * waits, the tabs "Nhiệm vụ" / "Bài cần chấm", then the running tasks as cards — campaign and department, the four
 * steps as four bars with counts, the people's initials, the next step in one sentence and its button (no date on a
 * card: the right column has them) —
 * or the ended ones as short rows; "Đang chạy" / "Đã khép lại", a search from 7 tasks, 10 per page. Right, while
 * something runs: "Lịch hạn" (the deadlines ahead) and "Người làm bài" (who is where).
 */
export function ManagerTasksPage() {
  const { data, isLoading, isError, error } = useMyPostAssessmentTasks();
  const queue = useGradingQueue();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'grading' ? 'grading' : 'tasks';
  const view = params.get('view');
  const wantedView: DeskView | null = view === 'ended' || view === 'live' ? view : null;
  const page = Number(params.get('page')) || 1;
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  const tabs = useRef<HTMLDivElement>(null);
  useTabIndicator(tabs, tab);

  const tasks = useMemo(() => deskTasks(data ?? []), [data]);
  const shown = useMemo(() => deskPage(tasks, wantedView, q, page), [tasks, wantedView, q, page]);
  const live = useMemo(() => tasks.filter((t) => isLiveTask(t.item)), [tasks]);
  const detailIds = useMemo(() => {
    const ids = live.slice(0, RAIL_TASKS).map((t) => t.item.task.id);
    if (shown.view === 'live') shown.items.forEach((t) => { if (!ids.includes(t.item.task.id)) ids.push(t.item.task.id); });
    return ids;
  }, [live, shown]);
  const details = usePostAssessmentTaskDetails(detailIds);

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)));
    setParams(next, { replace: true });
  }

  // the search box writes the address a moment after typing stops, back to page 1
  const updateRef = useRef(update);
  updateRef.current = update;
  useEffect(() => {
    if (text.trim() === q) return undefined;
    const timer = window.setTimeout(() => updateRef.current({ q: text.trim() || null, page: null }), 250);
    return () => window.clearTimeout(timer);
  }, [text, q]);

  if (isLoading) return <PageLoading label="Đang tải nhiệm vụ đánh giá" variant="list" />;

  const toAssign = tasks.filter((t) => t.action === 'ASSIGN').length;
  const toGrade = (queue.data?.toGrade ?? 0) + (queue.data?.toApprove ?? 0);
  const showTabs = tasks.length > 0 || toGrade > 0;
  const rail = live.length > 0;
  const agenda = deskAgenda(live.map((t) => t.item));
  const campaigns = new Set(live.map((t) => t.item.task.campaignId)).size;
  const views: { view: DeskView; label: string; count: number }[] = [
    { view: 'live', label: 'Đang chạy', count: shown.live },
    { view: 'ended', label: 'Đã khép lại', count: shown.ended },
  ];
  const visibleViews = views.filter((v) => v.count > 0 || v.view === shown.view);
  const searchable = tasks.length >= SEARCH_FROM;
  const first = (shown.page - 1) * DESK_PAGE_SIZE + 1;

  return (
    <div className="po-owner pas-page pad-page pad-deskpage" style={PULSE_TOKENS}>
      <header className="pas-head">
        <div>
          <h1>Đánh giá sau học</h1>
          <p>{tasks.length > 0 || toGrade > 0 ? deskHeadline(tasks, toGrade) : 'Nhiệm vụ đánh giá người của bộ phận bạn sau khi họ học xong khóa.'}</p>
        </div>
      </header>

      {showTabs && (
        <div className="pas-tabs" role="tablist" aria-label="Đánh giá sau học" ref={tabs}>
          <button type="button" role="tab" id="pas-tab-tasks" aria-controls="pas-panel-tasks" aria-selected={tab === 'tasks'} onClick={() => update({ tab: null })}>
            Nhiệm vụ{toAssign > 0 && <span>{toAssign}</span>}
          </button>
          <button type="button" role="tab" id="pas-tab-grading" aria-controls="pas-panel-grading" aria-selected={tab === 'grading'} onClick={() => update({ tab: 'grading' })}>
            Bài cần chấm{toGrade > 0 && <span>{toGrade}</span>}
          </button>
        </div>
      )}

      <div className={`pad-desk${rail ? ' has-rail' : ''}`}>
        <div className="pad-desk__main">
          {tab === 'grading' ? (
            <section id="pas-panel-grading" role="tabpanel" aria-labelledby="pas-tab-grading">
              <GradingQueueList desk="MANAGER" />
            </section>
          ) : isError ? (
            <LoadError error={error} fallback="Không tải được nhiệm vụ đánh giá." />
          ) : tasks.length === 0 ? (
            <div className="pas-empty">
              <ClipboardCheck size={34} aria-hidden="true" />
              <h2>Chưa có nhiệm vụ nào</h2>
              <p>Khi chủ doanh nghiệp mở một đợt đánh giá có bộ phận của bạn, nhiệm vụ sẽ hiện ở đây và bạn nhận được thông báo.</p>
            </div>
          ) : (
            <section id="pas-panel-tasks" role="tabpanel" aria-labelledby="pas-tab-tasks" className="pad-desk__tasks">
              {(visibleViews.length > 1 || searchable) && (
                <div className="pas-filters" role="group" aria-label="Lọc nhiệm vụ">
                  {visibleViews.length > 1 && visibleViews.map((v) => (
                    <button key={v.view} type="button" className="pas-chip" aria-pressed={shown.view === v.view} onClick={() => update({ view: v.view, page: null })}>
                      {v.label} <span className="pas-chip__count">{v.count}</span>
                    </button>
                  ))}
                  {searchable && (
                    <label className="pas-search">
                      <span className="sr-only">Tìm theo tên đợt hoặc bộ phận</span>
                      <span style={{ position: 'relative', display: 'block' }}>
                        <Search size={15} aria-hidden="true" style={{ position: 'absolute', left: 11, top: 12, opacity: .55 }} />
                        <input className="pas-input" style={{ paddingLeft: 32 }} type="search" placeholder="Tìm theo tên đợt" value={text} onChange={(e) => setText(e.target.value)} />
                      </span>
                    </label>
                  )}
                </div>
              )}

              {shown.items.length === 0 ? (
                <div className="pas-empty">
                  <ClipboardCheck size={30} aria-hidden="true" />
                  <h2>Không có nhiệm vụ phù hợp</h2>
                  <p>Thử đổi từ khóa.</p>
                </div>
              ) : (
                <ul className="pad-tcards" aria-label={shown.view === 'live' ? 'Nhiệm vụ đang chạy' : 'Nhiệm vụ đã khép lại'}>
                  {shown.items.map((t) => (isLiveTask(t.item)
                    ? <LiveTaskCard key={t.item.task.id} desk={t} detail={details[t.item.task.id]} />
                    : <EndedTaskRow key={t.item.task.id} desk={t} />))}
                </ul>
              )}

              {shown.totalPages > 1 && (
                <nav className="pas-pager" aria-label="Phân trang">
                  <span className="pas-pager__summary">{first}–{first + shown.items.length - 1} trong {shown.total} nhiệm vụ</span>
                  <div className="pas-pager__pages">
                    <button type="button" aria-label="Trang trước" disabled={shown.page <= 1} onClick={() => update({ page: shown.page > 2 ? String(shown.page - 1) : null })}><ChevronLeft size={16} aria-hidden="true" /></button>
                    {pageWindow(shown.page, shown.totalPages).map((p, i) => (p === 'gap'
                      ? <span key={`gap-${i}`} className="pas-pager__gap" aria-hidden="true">…</span>
                      : <button key={p} type="button" aria-label={`Trang ${p}`} aria-current={p === shown.page ? 'page' : undefined} onClick={() => update({ page: p > 1 ? String(p) : null })}>{p}</button>))}
                    <button type="button" aria-label="Trang sau" disabled={shown.page >= shown.totalPages} onClick={() => update({ page: String(shown.page + 1) })}><ChevronRight size={16} aria-hidden="true" /></button>
                  </div>
                </nav>
              )}
            </section>
          )}
        </div>

        {rail && (
          <aside className="pad-rail" aria-label="Lịch hạn và người làm bài">
            <DeadlinePanel agenda={agenda} campaigns={campaigns} />
            <PeoplePanel groups={live.slice(0, PEOPLE_GROUPS).map((t) => ({ item: t.item, detail: details[t.item.task.id] }))} />
          </aside>
        )}
      </div>
    </div>
  );
}

function goPath(item: MyTask, go: DeskGo): string {
  if (go.kind === 'PAPER') return POST_ASSESSMENT_PATHS.paper(item.task.id);
  if (go.kind === 'GRADE' && go.assignmentId) return POST_ASSESSMENT_PATHS.submission(item.task.id, go.assignmentId);
  return POST_ASSESSMENT_PATHS.managerTask(item.task.id);
}

/** The department, unless the campaign's name already says it. */
function departmentOf(item: MyTask): string | null {
  return item.campaignName.toLocaleLowerCase('vi').includes(item.task.title.toLocaleLowerCase('vi')) ? null : item.task.title;
}

/**
 * A running task: campaign and department on top, its four steps as four bars with counts (no date: "Lịch hạn" on the
 * right says them), then the people, what to do next in one sentence and its button.
 */
function LiveTaskCard({ desk, detail }: { desk: DeskTask; detail?: TaskDetail }) {
  const { item } = desk;
  const { task } = item;
  const go = deskGo(item, detail);
  const next = detail ? deskNextLine(detail) : null;
  const people = detail ? deskPeople(detail) : [];
  const department = departmentOf(item);
  return (
    <li className="pad-tcard">
      <div className="pad-tcard__head">
        <h3>
          <Link to={POST_ASSESSMENT_PATHS.managerTask(task.id)}>{item.campaignName}</Link>
          {department && <span className="pad-tcard__dept">{department}</span>}
        </h3>
        <FlagPills flags={task.flags} />
      </div>

      <TaskProgress segments={detail ? taskProgress(detail) : undefined} />

      <div className="pad-tcard__foot">
        {people.length > 0 && (
          <ul className="pad-faces" aria-label={`${people.length} người làm bài`}>
            {people.slice(0, FACES).map((p) => <li key={p.id} title={p.name} aria-hidden="true">{personInitials(p.name)}</li>)}
            {people.length > FACES && <li className="pad-faces__more" aria-hidden="true">+{people.length - FACES}</li>}
          </ul>
        )}
        <p className={`pad-tcard__next${next?.go ? ' is-go' : ''}`}>{next?.text}</p>
        <Link className={`pas-btn ${go.primary ? 'pas-btn--primary' : 'pas-btn--ghost'}`} to={goPath(item, go)} aria-label={`${go.label}: ${item.campaignName}${department ? ` · ${department}` : ''}`}>
          {go.label} <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </li>
  );
}

const ENDED_LABEL: Partial<Record<MyTask['task']['status'], string>> = {
  SKIPPED: 'Không giao bài',
  CANCELLED: 'Đã thu hồi',
};

/** An ended task in one line: campaign and department, how it ended, the papers graded, "Xem". */
function EndedTaskRow({ desk }: { desk: DeskTask }) {
  const { item } = desk;
  const { task } = item;
  const to = POST_ASSESSMENT_PATHS.managerTask(task.id);
  const department = departmentOf(item);
  const ended = task.status === 'PUBLISHED' ? `Công bố ${formatDay(task.publishedAt)}` : ENDED_LABEL[task.status] ?? 'Đợt đã đóng';
  const graded = task.gradedCount ?? 0;
  return (
    <li className="pad-tcard is-ended">
      <h3>
        <Link to={to}>{item.campaignName}</Link>
        {department && <span className="pad-tcard__dept">{department}</span>}
      </h3>
      <span className={`pad-tcard__ended${task.status === 'PUBLISHED' ? ' is-published' : ''}`}><CircleCheck size={14} aria-hidden="true" />{ended}</span>
      <span className="pad-tcard__sum">{task.assignedCount > 0 ? `${graded}/${task.assignedCount} bài đã chấm` : 'Không có bài nào'}</span>
      <Link className="pas-btn pas-btn--ghost" to={to} aria-label={`Xem: ${item.campaignName}${department ? ` · ${department}` : ''}`}>
        Xem <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </li>
  );
}
