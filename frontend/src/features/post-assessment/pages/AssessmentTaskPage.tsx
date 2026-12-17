import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Info, Users } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { usePostAssessmentTask } from '@/hooks/use-post-assessments';
import { personInitials } from '@/lib/utils';
import type { TaskDetail } from '@/services/post-assessment.service';
import { FlagPills, LoadError, Pill, ScopeCard, TaskStatusPill, Timeline } from '../components/parts';
import { daysUntil, dueLabel, formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';

const STEPS = ['Người làm bài', 'Bài đánh giá', 'Hạn & người chấm', 'Giao'];

/**
 * MG-17 "Giao bài đánh giá" (a head's task) and OW-52 (the owner's "Các trưởng phòng" task or one taken over). G1 is step 1:
 * who is eligible — computed by the server from the campaign's courses, completion date and the department. Writing the
 * paper, the deadlines, the reviewers and assigning come with G2.
 */
export function AssessmentTaskPage() {
  const { id: campaignId, taskId } = useParams();
  const { data, isLoading, isError, error } = usePostAssessmentTask(taskId);
  const back = campaignId
    ? { to: POST_ASSESSMENT_PATHS.campaign(campaignId), label: data?.campaign.name ?? 'Đợt đánh giá' }
    : { to: POST_ASSESSMENT_PATHS.managerTasks, label: 'Đánh giá sau học' };

  if (isLoading) return <PageLoading label="Đang tải nhiệm vụ" variant="detail" />;
  if (isError || !data) {
    return (
      <div className="po-owner pas-page" style={PULSE_TOKENS}>
        <Link className="pas-back" to={back.to}><ArrowLeft size={15} aria-hidden="true" />{back.label}</Link>
        <LoadError error={error} fallback="Không tìm thấy nhiệm vụ đánh giá." />
      </div>
    );
  }
  return <TaskView detail={data} back={back} />;
}

function TaskView({ detail, back }: { detail: TaskDetail; back: { to: string; label: string } }) {
  const { task, campaign, eligible } = detail;
  const managersTask = task.kind === 'MANAGERS';
  // The back link already names the campaign when it leads there (OW-52); from MG-15 it does not.
  const showCampaign = back.label !== campaign.name;
  const dueSoon = daysUntil(campaign.assignDueAt) <= 2;

  return (
    <div className="po-owner pas-page" style={PULSE_TOKENS}>
      {/* One compact block: back link, then title · status · due date with the steps on the same row */}
      <header className="pas-taskhead">
        <Link className="pas-back" to={back.to}><ArrowLeft size={15} aria-hidden="true" />{back.label}</Link>
        <div className="pas-taskhead__row">
          <div className="pas-taskhead__title">
            <h1>{task.title}</h1>
            <TaskStatusPill status={task.status} />
            <FlagPills flags={task.flags} />
            {(showCampaign || task.status === 'OPEN') && (
              <span className="pas-taskhead__meta">
                {showCampaign && campaign.name}
                {showCampaign && task.status === 'OPEN' && ' · '}
                {task.status === 'OPEN' && (
                  <span className={dueSoon ? 'is-warn' : undefined}>Giao bài trước {formatDay(campaign.assignDueAt)} · {dueLabel(campaign.assignDueAt)}</span>
                )}
              </span>
            )}
          </div>
          <ol className="pas-tsteps" aria-label="Các bước giao bài">
            {STEPS.map((label, index) => (
              <li key={label}>
                <button type="button" aria-current={index === 0 ? 'step' : undefined} disabled={index > 0}>
                  <span className="pas-tsteps__num">{index + 1}</span><span className="pas-tsteps__label">{label}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </header>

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

      <ScopeCard
        objective={campaign.objective}
        courses={campaign.courses}
        completedFrom={campaign.completedFrom}
        passPercent={campaign.passPercent}
        criteria={campaign.criteria}
      />
    </div>
  );
}
