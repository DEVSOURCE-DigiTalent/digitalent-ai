import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Info, Users } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { usePostAssessmentTask } from '@/hooks/use-post-assessments';
import { personInitials } from '@/lib/utils';
import type { TaskDetail } from '@/services/post-assessment.service';
import { CriteriaList, FlagPills, Pill, TaskStatusPill, Timeline } from '../components/parts';
import { dueLabel, formatDay, levelLabel } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import '../post-assessment.css';

const STEPS = ['Người làm bài', 'Bài đánh giá', 'Hạn & người chấm', 'Giao'];

/**
 * MG-17 "Giao bài đánh giá" (a head's task) and OW-52 (the owner's "Các trưởng phòng" task or one taken over). G1 is step 1:
 * who is eligible — computed by the server from the campaign's courses, completion date and the department. Writing the
 * paper, the deadlines, the reviewers and assigning come with G2.
 */
export function AssessmentTaskPage() {
  const { id: campaignId, taskId } = useParams();
  const { data, isLoading, isError } = usePostAssessmentTask(taskId);
  const back = campaignId
    ? { to: POST_ASSESSMENT_PATHS.campaign(campaignId), label: data?.campaign.name ?? 'Đợt đánh giá' }
    : { to: POST_ASSESSMENT_PATHS.managerTasks, label: 'Đánh giá sau học' };

  if (isLoading) return <PageLoading label="Đang tải nhiệm vụ" variant="detail" />;
  if (isError || !data) {
    return (
      <div className="pas-page">
        <Link className="pas-back" to={back.to}><ArrowLeft size={15} aria-hidden="true" />{back.label}</Link>
        <p role="alert" className="pas-problems" style={{ listStyle: 'none', paddingLeft: 14 }}>Không tìm thấy nhiệm vụ đánh giá.</p>
      </div>
    );
  }
  return <TaskView detail={data} back={back} />;
}

function TaskView({ detail, back }: { detail: TaskDetail; back: { to: string; label: string } }) {
  const { task, campaign, eligible } = detail;
  const managersTask = task.kind === 'MANAGERS';

  return (
    <div className="pas-page">
      <Link className="pas-back" to={back.to}><ArrowLeft size={15} aria-hidden="true" />{back.label}</Link>
      <header className="pas-head">
        <div>
          <div className="pas-head__title">
            <h1>{task.title}</h1>
            <TaskStatusPill status={task.status} />
            <FlagPills flags={task.flags} />
          </div>
          <p>{campaign.name}{task.status === 'OPEN' ? ` · giao bài trước ${formatDay(campaign.assignDueAt)} (${dueLabel(campaign.assignDueAt)})` : ''}</p>
        </div>
      </header>

      <ol className="pas-steps" aria-label="Các bước giao bài">
        {STEPS.map((label, index) => (
          <li key={label}>
            <button type="button" aria-current={index === 0 ? 'step' : undefined} disabled={index > 0}>
              <span>{index + 1}</span>{label}
            </button>
          </li>
        ))}
      </ol>

      {!detail.canManage && (
        <p className="pas-note"><Info size={15} aria-hidden="true" />
          {task.handler.kind === 'MANAGER' ? `${task.handler.name} phụ trách nhiệm vụ này. Bạn chỉ xem.` : 'Bạn chỉ xem nhiệm vụ này.'}
        </p>
      )}
      {task.status === 'WAITING' && (
        <p className="pas-note"><Info size={15} aria-hidden="true" />Đợt mở ngày {formatDay(campaign.startsAt)}. Khi đó người phụ trách nhận nhiệm vụ.</p>
      )}

      <section className="pas-card" aria-labelledby="pas-people-title">
        <div className="pas-card__head">
          <h2 id="pas-people-title">Người làm bài · {eligible.length}</h2>
        </div>
        <p className="pas-muted" style={{ margin: 0, fontSize: 13 }}>
          {managersTask
            ? 'Trưởng phòng của các bộ phận tham gia đã học xong ít nhất một khóa của đợt'
            : 'Người đang làm ở bộ phận và đã học xong ít nhất một khóa của đợt'}
          {campaign.completedFrom ? ` từ ngày ${formatDay(campaign.completedFrom)}` : ''}
          {managersTask ? '. Bạn đánh giá họ.' : '.'}
        </p>
        {eligible.length === 0 ? (
          <div className="pas-empty" style={{ padding: '24px 16px' }}>
            <Users size={28} aria-hidden="true" />
            <h2>Chưa ai đủ điều kiện</h2>
            <p>Danh sách tự cập nhật khi có người học xong khóa của đợt.</p>
          </div>
        ) : (
          <ul className="pas-people">
            {eligible.map((person) => (
              <li key={person.employeeId} className="pas-person">
                <span className="pas-avatar" aria-hidden="true">{personInitials(person.fullName)}</span>
                <span className="pas-person__name">
                  {person.fullName}
                  <small>{[person.employeeCode, managersTask ? person.departmentName : null, person.positionName].filter(Boolean).join(' · ')}</small>
                </span>
                <span className="pas-person__done" aria-label="Khóa đã học xong">
                  {person.completed.map((c) => <Pill key={c.code} tone="ok">{c.title} · {formatDay(c.completedAt)}</Pill>)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <ul className="pas-tags" aria-label="Không có trong danh sách">
          {detail.notCompletedCount > 0 && <li>{detail.notCompletedCount} người chưa học xong khóa nào của đợt</li>}
          {!managersTask && detail.headsElsewhereCount > 0 && <li>{detail.headsElsewhereCount} trưởng phòng ở nhiệm vụ “Các trưởng phòng”</li>}
        </ul>
        {detail.canManage && (task.status === 'OPEN' || task.status === 'ASSIGNED') && (
          <p className="pas-note"><Info size={15} aria-hidden="true" />Bước soạn bài, đặt hạn, chọn người chấm và giao bài sẽ có ở bản cập nhật tiếp theo.</p>
        )}
      </section>

      <section className="pas-card" aria-label="Các mốc">
        <Timeline startsAt={campaign.startsAt} assignDueAt={campaign.assignDueAt} submitDueAt={campaign.submitDueAt} reviewDueAt={campaign.reviewDueAt} />
      </section>

      <section className="pas-card" aria-labelledby="pas-task-scope">
        <h2 id="pas-task-scope">Đợt đánh giá</h2>
        <dl className="pas-summary">
          {campaign.objective && <><dt>Mục tiêu</dt><dd style={{ whiteSpace: 'pre-line' }}>{campaign.objective}</dd></>}
          <dt>Khóa học</dt>
          <dd><ul className="pas-tags">{campaign.courses.map((c) => <li key={c.code}>{c.title} · {levelLabel(c.tier)}</li>)}</ul></dd>
          <dt>Ngưỡng đạt</dt><dd>{campaign.passPercent}% điểm tổng</dd>
        </dl>
      </section>

      <section className="pas-card" aria-labelledby="pas-task-criteria">
        <h2 id="pas-task-criteria">Tiêu chí</h2>
        <CriteriaList criteria={campaign.criteria} />
      </section>
    </div>
  );
}
