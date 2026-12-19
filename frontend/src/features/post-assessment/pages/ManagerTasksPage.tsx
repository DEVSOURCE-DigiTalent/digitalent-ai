import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ClipboardCheck } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { useMyPostAssessmentTasks } from '@/hooks/use-post-assessments';
import { useGradingQueue } from '@/hooks/use-assessment-grading';
import { GradingQueueList } from '../components/GradingQueueList';
import type { MyTask } from '@/services/post-assessment.service';
import { FlagPills, LoadError, Pill, TaskStatusPill } from '../components/parts';
import { daysUntil, dueLabel, formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';
import '../post-assessment-grading.css';

/**
 * MG-15 "Đánh giá sau học" for a department head: the tasks of the campaigns the owner opened for the department(s) they
 * head now, and "Bài cần chấm": every paper handed in that they grade or approve (G4).
 */
export function ManagerTasksPage() {
  const { data, isLoading, isError, error } = useMyPostAssessmentTasks();
  const queue = useGradingQueue();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'grading' ? 'grading' : 'tasks';
  if (isLoading) return <PageLoading label="Đang tải nhiệm vụ đánh giá" variant="list" />;

  const tasks = data ?? [];
  const toAssign = tasks.filter((t) => t.task.status === 'OPEN').length;
  const toGrade = (queue.data?.toGrade ?? 0) + (queue.data?.toApprove ?? 0);
  const showTabs = tasks.length > 0 || toGrade > 0;

  return (
    <div className="po-owner pas-page pas-page--narrow" style={PULSE_TOKENS}>
      <header className="pas-head">
        <div>
          <h1>Đánh giá sau học</h1>
          <p>
            {toAssign > 0
              ? `${toAssign} nhiệm vụ chờ bạn giao bài cho người đã học xong khóa.`
              : 'Nhiệm vụ đánh giá người của bộ phận bạn sau khi họ học xong khóa.'}
          </p>
        </div>
      </header>

      {showTabs && (
        <div className="pas-tabs" role="tablist" aria-label="Đánh giá sau học">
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
        <ul id="pas-panel-tasks" role="tabpanel" aria-labelledby="pas-tab-tasks" className="pas-list">
          {tasks.map((item) => <TaskRow key={item.task.id} item={item} />)}
        </ul>
      )}
    </div>
  );
}

function TaskRow({ item }: { item: MyTask }) {
  const { task } = item;
  const open = task.status === 'OPEN';
  const late = open && daysUntil(item.assignDueAt) < 0;
  return (
    <li className="pas-row" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
      <div className="pas-row__main">
        <Link className="pas-row__name" to={POST_ASSESSMENT_PATHS.managerTask(task.id)}>{item.campaignName}</Link>
        <div className="pas-row__meta">
          <TaskStatusPill status={task.status} />
          <FlagPills flags={task.flags} />
          <span>{[task.title, item.domainNames.join(', '), `${task.eligibleCount} người đủ điều kiện`, task.assignedCount > 0 ? `${task.submittedCount}/${task.assignedCount} đã nộp` : '', task.submittedCount > 0 && task.gradedCount != null ? `${task.gradedCount}/${task.submittedCount} đã chấm` : ''].filter(Boolean).join(' · ')}</span>
        </div>
        {open && (
          <div className="pas-row__meta">
            <Pill tone={late ? 'bad' : 'neutral'}>Giao bài trước {formatDay(item.assignDueAt)} · {dueLabel(item.assignDueAt)}</Pill>
            <span>Nhân viên nộp trước {formatDay(item.submitDueAt)}</span>
          </div>
        )}
      </div>
      <Link className={`pas-btn ${open ? 'pas-btn--primary' : 'pas-btn--ghost'}`} to={POST_ASSESSMENT_PATHS.managerTask(task.id)}>
        {open ? 'Giao bài' : 'Xem'} <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </li>
  );
}
