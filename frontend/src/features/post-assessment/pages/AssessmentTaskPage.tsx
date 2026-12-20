import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Info } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { usePostAssessmentTask } from '@/hooks/use-post-assessments';
import type { TaskDetail } from '@/services/post-assessment.service';
import { FlagPills, LoadError, ScopeCard, TaskStatusPill } from '../components/parts';
import { PaperCard } from '../components/TaskAssign';
import { SkipButton, SupportPanel } from '../components/TaskResults';
import { NextStepCard } from '../components/TaskNext';
import { DueChip } from '../components/desk/DeskParts';
import { PeopleTable } from '../components/desk/PeopleTable';
import { useCurrentUser } from '@/hooks/use-current-user';
import { PERMISSIONS, usePermission } from '@/hooks/use-permission';
import { ReportPanel } from '../components/ReportPanel';
import { stepCaptions, taskDue } from '../lib/desk';
import { formatDay } from '../lib/post-assessment';
import { deskOf, POST_ASSESSMENT_PATHS } from '../lib/paths';
import { scheduleOf } from '../lib/relay';
import { flowOf, taskStepOf } from '../lib/task-flow';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-grading.css';
import '../post-assessment-desk.css';

const STEPS = ['Soạn bài', 'Giao bài', 'Theo dõi', 'Chấm & công bố'];

/**
 * MG-17 "Giao bài đánh giá" (a head's task) and OW-52 (the owner's "Các trưởng phòng" task or one taken over): the four
 * steps across the page, each with what is done and by when; "Việc tiếp theo" (one sentence, one button); the people in one
 * table, ticked and handed the paper from the bar under it; the paper in one strip. Beside them the scope, the help asked
 * from R&D or a DigiTalent mentor (G5) and "Không giao bài". A head also gets the tab "Báo cáo" (`?tab=report`, G6).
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
  return <TaskView detail={data} back={back} ownerView={Boolean(campaignId)} />;
}

function TaskView({ detail, back, ownerView }: { detail: TaskDetail; back: { to: string; label: string }; ownerView: boolean }) {
  const { task, campaign } = detail;
  // The back link already names the campaign when it leads there (OW-52); from MG-15 it does not.
  const showCampaign = back.label !== campaign.name;
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  const started = task.status === 'OPEN' || task.status === 'ASSIGNED' || task.status === 'PUBLISHED';
  const { can } = usePermission();
  const [params, setParams] = useSearchParams();
  const [reveal, setReveal] = useState(false);
  const hasReport = !ownerView && started && can(PERMISSIONS.POST_ASSESSMENT_REPORT_READ);
  const tab = hasReport && params.get('tab') === 'report' ? 'report' : 'task';

  return (
    <div className="po-owner pas-page pad-page" style={PULSE_TOKENS}>
      <Link className="pas-back" to={back.to}><ArrowLeft size={15} aria-hidden="true" />{back.label}</Link>
      <header className="pad-title">
        <div className="pad-title__main">
          <div className="pad-title__row">
            <h1>{task.title}</h1>
            <TaskStatusPill status={task.status} />
            <FlagPills flags={task.flags} />
          </div>
          {showCampaign && <p className="pad-title__sub pas-taskhead__meta">{campaign.name}</p>}
        </div>
        {task.status !== 'PUBLISHED' && (
          <div className="pad-title__side">
            <DueChip schedule={scheduleOf(campaign)} status={campaign.status} due={taskDue(scheduleOf(campaign), flowOf(detail).waiting.length > 0)} />
          </div>
        )}
      </header>

      {started && <StepBar detail={detail} />}

      {hasReport && (
        <div className="pas-tabs" role="tablist" aria-label="Nhiệm vụ đánh giá">
          <button type="button" role="tab" id="pas-tab-task" aria-controls="pas-panel-task" aria-selected={tab === 'task'} onClick={() => setParams({}, { replace: true })}>
            Nhiệm vụ
          </button>
          <button type="button" role="tab" id="pas-tab-report" aria-controls="pas-panel-report" aria-selected={tab === 'report'} onClick={() => setParams({ tab: 'report' }, { replace: true })}>
            Báo cáo
          </button>
        </div>
      )}

      {tab === 'report' ? (
        <section id="pas-panel-report" role="tabpanel" aria-labelledby="pas-tab-report">
          <ReportPanel campaignId={campaign.id} />
        </section>
      ) : (
        <div id="pas-panel-task" role={hasReport ? 'tabpanel' : undefined} aria-labelledby={hasReport ? 'pas-tab-task' : undefined} className="pas-stack">
          {!detail.canManage && (
            <p className="pas-note"><Info size={15} aria-hidden="true" />
              {task.handler.kind === 'MANAGER' ? `${task.handler.name} phụ trách nhiệm vụ này. Bạn chỉ xem.` : 'Bạn chỉ xem nhiệm vụ này.'}
            </p>
          )}
          {task.status === 'WAITING' && (
            <p className="pas-note"><Info size={15} aria-hidden="true" />Đợt mở ngày {formatDay(campaign.startsAt)}. Khi đó người phụ trách nhận nhiệm vụ.</p>
          )}
          {task.status === 'SKIPPED' && (
            <p className="pas-note"><Info size={15} aria-hidden="true" />Nhiệm vụ đã đóng, không giao bài{task.skipReason ? `: ${task.skipReason}` : '.'}</p>
          )}

          <div className="pas-split pas-split--task">
            <div className="pas-stack">
              <NextStepCard detail={detail} onPublished={() => setReveal(true)} />
              {task.status !== 'SKIPPED' && task.status !== 'CANCELLED' && <PeopleTable detail={detail} reveal={reveal} />}
              <PaperCard detail={detail} />
            </div>
            <aside className="pas-stack pas-side" aria-label="Thông tin của đợt">
              <ScopeCard objective={campaign.objective} courses={campaign.courses} />
              <SupportPanel detail={detail} desk={desk} />
              {detail.canSkip && (
                <div className="pas-skipline"><span className="pas-muted">Nhóm này không cần đánh giá ở đợt này?</span><SkipButton detail={detail} /></div>
              )}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}

/** The four steps of a task across the page, each saying what is done and by when (`stepCaptions`). */
function StepBar({ detail }: { detail: TaskDetail }) {
  const step = taskStepOf(detail);
  const captions = stepCaptions(detail);
  return (
    <div className="pad-stepwrap">
    <ol className="pad-steps" aria-label="Các bước giao bài">
      {STEPS.map((label, index) => (
        <li key={label} aria-current={index === step ? 'step' : undefined} className={index < step ? 'is-done' : undefined}>
          <span className="pad-steps__num" aria-hidden="true">{index < step ? <Check size={14} /> : index + 1}</span>
          <span className="pad-steps__label">{label}{index < step && <span className="sr-only"> (đã xong)</span>}</span>
          <span className="pad-steps__caption">{captions[index]}</span>
        </li>
      ))}
    </ol>
    </div>
  );
}
