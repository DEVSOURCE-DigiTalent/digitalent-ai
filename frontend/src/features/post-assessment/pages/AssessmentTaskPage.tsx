import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Info } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { usePostAssessmentTask } from '@/hooks/use-post-assessments';
import type { TaskDetail } from '@/services/post-assessment.service';
import { FlagPills, LoadError, ScopeCard, TaskStatusPill, Timeline } from '../components/parts';
import { AssignCard, FollowCard, PaperCard } from '../components/TaskAssign';
import { daysUntil, dueLabel, formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { taskStep } from '../lib/paper';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';
import '../post-assessment-paper.css';

const STEPS = ['Soạn bài', 'Giao bài', 'Theo dõi'];

/**
 * MG-17 "Giao bài đánh giá" (a head's task) and OW-52 (the owner's "Các trưởng phòng" task or one taken over): the paper,
 * who gets it and until when, then who has done it. Scoring comes with G4.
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
  const { task, campaign, assignments } = detail;
  // The back link already names the campaign when it leads there (OW-52); from MG-15 it does not.
  const showCampaign = back.label !== campaign.name;
  const dueSoon = daysUntil(campaign.assignDueAt) <= 2;
  const step = taskStep(detail);
  const started = task.status === 'OPEN' || task.status === 'ASSIGNED';
  const windowOver = started && campaign.status === 'OPEN' && daysUntil(campaign.assignDueAt) < 0;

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
          {started && (
            <ol className="pas-tsteps" aria-label="Các bước giao bài">
              {STEPS.map((label, index) => (
                <li key={label} aria-current={index === step ? 'step' : undefined} className={index < step ? 'is-done' : undefined}>
                  <span className="pas-tsteps__num">{index < step ? <Check size={12} aria-hidden="true" /> : index + 1}</span>
                  <span className="pas-tsteps__label">{label}</span>
                </li>
              ))}
            </ol>
          )}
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
      {detail.canManage && windowOver && (
        <p className="pas-note pas-note--warn"><Info size={15} aria-hidden="true" />Đã hết hạn giao bài ({formatDay(campaign.assignDueAt)}). Chủ doanh nghiệp dời hạn của đợt thì mới giao tiếp được.</p>
      )}

      {assignments.length > 0 && <FollowCard detail={detail} />}
      <PaperCard detail={detail} />
      {/* Once handed out, the card only comes back when somebody else can still get the paper. */}
      {(assignments.length === 0 || (detail.canAssign && detail.eligible.some((p) => !p.hasPaper))) && <AssignCard key={assignments.length} detail={detail} />}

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
