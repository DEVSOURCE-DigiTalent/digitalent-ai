import { useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CircleCheck, ClipboardCheck } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { useMyPostAssessmentTasks } from '@/hooks/use-post-assessments';
import { useGradingQueue } from '@/hooks/use-assessment-grading';
import { GradingQueueList } from '../components/GradingQueueList';
import { FlagPills, LoadError } from '../components/parts';
import { DueChip, StageBar, StateTag } from '../components/desk/DeskParts';
import { useTabIndicator } from '../components/relay/use-tab-indicator';
import { formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { scheduleOf, stageCounts } from '../lib/relay';
import { taskDue, taskStateOf } from '../lib/desk';
import { deskHeadline, deskTasks, type DeskTask } from '../lib/task-flow';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';
import '../post-assessment-grading.css';
import '../post-assessment-relay.css';
import '../post-assessment-desk.css';

const ACTION_LABEL = { ASSIGN: 'Giao bài', GRADE: 'Chấm bài', VIEW: 'Xem' } as const;

/**
 * MG-15 "Đánh giá sau học" for a department head: one sentence saying what waits, then the tasks of the campaigns the
 * owner opened for the department(s) they head now, the nearest deadline first (campaign and department, the date that
 * matters, the state in words, the people on one bar with its legend, one button), and "Bài cần chấm": every paper
 * handed in that they grade or approve (G4).
 */
export function ManagerTasksPage() {
  const { data, isLoading, isError, error } = useMyPostAssessmentTasks();
  const queue = useGradingQueue();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'grading' ? 'grading' : 'tasks';
  const tabs = useRef<HTMLDivElement>(null);
  useTabIndicator(tabs, tab);
  if (isLoading) return <PageLoading label="Đang tải nhiệm vụ đánh giá" variant="list" />;

  const tasks = deskTasks(data ?? []);
  const toAssign = tasks.filter((t) => t.action === 'ASSIGN').length;
  const toGrade = (queue.data?.toGrade ?? 0) + (queue.data?.toApprove ?? 0);
  const showTabs = tasks.length > 0 || toGrade > 0;

  return (
    <div className="po-owner pas-page pas-page--narrow pad-page" style={PULSE_TOKENS}>
      <header className="pas-head">
        <div>
          <h1>Đánh giá sau học</h1>
          <p>{tasks.length > 0 || toGrade > 0 ? deskHeadline(tasks, toGrade) : 'Nhiệm vụ đánh giá người của bộ phận bạn sau khi họ học xong khóa.'}</p>
        </div>
      </header>

      {showTabs && (
        <div className="pas-tabs" role="tablist" aria-label="Đánh giá sau học" ref={tabs}>
          <button type="button" role="tab" id="pas-tab-tasks" aria-controls="pas-panel-tasks" aria-selected={tab === 'tasks'} onClick={() => setParams({}, { replace: true })}>
            Nhiệm vụ{toAssign > 0 && <span>{toAssign}</span>}
          </button>
          <button type="button" role="tab" id="pas-tab-grading" aria-controls="pas-panel-grading" aria-selected={tab === 'grading'} onClick={() => setParams({ tab: 'grading' }, { replace: true })}>
            Bài cần chấm{toGrade > 0 && <span>{toGrade}</span>}
          </button>
        </div>
      )}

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
        <ul id="pas-panel-tasks" role="tabpanel" aria-labelledby="pas-tab-tasks" className="pad-tasks">
          {tasks.map((t) => <TaskRow key={t.item.task.id} desk={t} />)}
        </ul>
      )}
    </div>
  );
}

function TaskRow({ desk }: { desk: DeskTask }) {
  const { item, action } = desk;
  const { task } = item;
  const to = POST_ASSESSMENT_PATHS.managerTask(task.id);
  const schedule = scheduleOf(item);
  const counts = stageCounts(task);
  const live = item.campaignStatus === 'OPEN' && task.status !== 'PUBLISHED';
  const state = taskStateOf(task, schedule.assignDueDate);
  return (
    <li className={`pad-task${live ? '' : ' is-ended'}`}>
      <div className="pad-task__main">
        <h3>
          <Link to={to}>{item.campaignName}</Link>
          {!item.campaignName.toLocaleLowerCase('vi').includes(task.title.toLocaleLowerCase('vi')) && <span>{task.title}</span>}
        </h3>
        <div className="pad-task__meta">
          {live
            ? <DueChip schedule={schedule} status={item.campaignStatus} due={taskDue(schedule, counts.waiting > 0)} />
            : <span className="pad-due"><CircleCheck size={14} aria-hidden="true" />{task.status === 'PUBLISHED' ? `Công bố ${formatDay(task.publishedAt)}` : 'Đã khép lại'}</span>}
          {live && <StateTag label={state.label} tone={state.tone} />}
          <FlagPills flags={task.flags} />
        </div>
      </div>
      <StageBar counts={counts} subject={task.title} legend />
      <Link className={`pas-btn ${action === 'VIEW' ? 'pas-btn--ghost' : 'pas-btn--primary'}`} to={to} aria-label={`${ACTION_LABEL[action]}: ${item.campaignName}`}>
        {ACTION_LABEL[action]} <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </li>
  );
}
