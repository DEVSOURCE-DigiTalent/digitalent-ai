import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, ChevronRight, Info, Pencil, UserRound } from 'lucide-react';
import { Modal } from '@/components/shared';
import { PageLoading } from '@/components/shared/LoadingState';
import { backState } from '@/lib/back-target';
import { personInitials } from '@/lib/utils';
import { PERMISSIONS, usePermission } from '@/hooks/use-permission';
import {
  useArchiveCampaign,
  useCancelCampaign,
  useOpenCampaign,
  usePostAssessmentCampaign,
  useSetTaskHandler,
} from '@/hooks/use-post-assessments';
import type { CampaignDetail, TaskSummary } from '@/services/post-assessment.service';
import { CampaignStatusPill, LoadError, OpenWarnings, Pill, ScopeCard, TaskStatusPill } from '../components/parts';
import { DueRing } from '../components/relay/DueRing';
import { RelayRoad, type RoadTone } from '../components/relay/RelayRoad';
import { StageStrip } from '../components/relay/StageStrip';
import { useFlip } from '../components/relay/use-flip';
import { MoreMenu } from '../components/relay/MoreMenu';
import { laneState, nextDue, scheduleOf, stageCounts } from '../lib/relay';
import { ReportPanel } from '../components/ReportPanel';
import {
  assignProgress,
  daysUntil,
  dueLabel,
  errorText,
  FLAG_LABEL,
  formatDay,
  formFromDetail,
  headBlocked,
  missingToOpen,
  noHeadLabel,
  openWarnings,
  REASON_MIN,
  reasonReady,
  taskLanes,
  todayInVietnam,
  type TaskLane,
} from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';

const MEMBERS_WITHOUT_HEAD = '/enterprise/members?tab=departments&manager=none';

/**
 * OW-51 "Chi tiết đợt đánh giá": tab "Tiến độ" = the campaign's dates, then one card per task grouped by who has to act —
 * the owner ("Các trưởng phòng" + departments taken over), departments without a head, departments their head handles (a
 * task without a head can be taken over or handed back once a head is chosen); tab "Báo cáo" (`?tab=report`, G6) = the
 * charts of the whole company, the Excel file and the printout, once the campaign has tasks.
 */
export function CampaignDetailPage() {
  const { id } = useParams();
  const { data, isLoading, isError, error } = usePostAssessmentCampaign(id);
  if (isLoading) return <PageLoading label="Đang tải đợt đánh giá" variant="detail" />;
  if (isError || !data) {
    return (
      <div className="po-owner pas-page" style={PULSE_TOKENS}>
        <Link className="pas-back" to={POST_ASSESSMENT_PATHS.list}><ArrowLeft size={15} aria-hidden="true" />Đánh giá sau học</Link>
        <LoadError error={error} fallback="Không tìm thấy đợt đánh giá." />
      </div>
    );
  }
  return <CampaignView campaign={data} />;
}

function CampaignView({ campaign }: { campaign: CampaignDetail }) {
  const navigate = useNavigate();
  const { can } = usePermission();
  const [params, setParams] = useSearchParams();
  const hasReport = campaign.tasks.length > 0 && can(PERMISSIONS.POST_ASSESSMENT_REPORT_READ);
  const tab = hasReport && params.get('tab') === 'report' ? 'report' : 'progress';
  const [dialog, setDialog] = useState<'open' | 'cancel' | 'archive' | null>(null);
  const [reason, setReason] = useState('');
  const open = useOpenCampaign();
  const cancel = useCancelCampaign();
  const archive = useArchiveCampaign();
  const archived = campaign.departments.filter((d) => d.archived).map((d) => d.name);
  const missing = campaign.status === 'DRAFT'
    ? missingToOpen(formFromDetail(campaign), todayInVietnam(), { departments: archived }) : [];
  const busy = open.isPending || cancel.isPending || archive.isPending;

  const run = async (action: () => Promise<unknown>, success: string, fallback: string) => {
    try {
      await action();
      toast.success(success);
      setDialog(null);
      setReason('');
      return true;
    } catch (error) {
      toast.error(errorText(error, fallback));
      return false;
    }
  };

  const doOpen = () => run(async () => {
    const opened = await open.mutateAsync(campaign.id);
    if (opened.status === 'SCHEDULED') toast.message(`Đợt sẽ tự mở ngày ${formatDay(opened.startDate)}.`);
  }, 'Đã mở đợt đánh giá.', 'Không mở được đợt.');
  const doCancel = () => run(() => cancel.mutateAsync({ id: campaign.id, reason: reason.trim() }), 'Đã hủy đợt đánh giá.', 'Không hủy được đợt.');
  const doArchive = async () => {
    if (await run(() => archive.mutateAsync(campaign.id), 'Đã lưu trữ đợt đánh giá.', 'Không lưu trữ được đợt.')) navigate(POST_ASSESSMENT_PATHS.list);
  };

  const managersTask = campaign.tasks.find((t) => t.kind === 'MANAGERS');
  const tasks = [...(managersTask ? [managersTask] : []), ...campaign.tasks.filter((t) => t.kind === 'DEPARTMENT')];

  return (
    <div className="po-owner pas-page" style={PULSE_TOKENS}>
      <Link className="pas-back" to={POST_ASSESSMENT_PATHS.list}><ArrowLeft size={15} aria-hidden="true" />Đánh giá sau học</Link>
      <header className="pas-head">
        <div>
          <div className="pas-head__title">
            <h1>{campaign.name}</h1>
            <CampaignStatusPill status={campaign.status} />
          </div>
          {campaign.objective && <p style={{ whiteSpace: 'pre-line' }}>{campaign.objective}</p>}
        </div>
        {campaign.canManage && (
          <div className="pas-actions">
            {campaign.canEdit && (
              <Link className="pas-btn pas-btn--ghost" to={POST_ASSESSMENT_PATHS.edit(campaign.id)}><Pencil size={14} aria-hidden="true" />Sửa</Link>
            )}
            {campaign.canCancel && <button type="button" className="pas-btn pas-btn--danger" onClick={() => setDialog('cancel')}>Hủy đợt</button>}
            {campaign.canArchive && <button type="button" className="pas-btn pas-btn--ghost" onClick={() => setDialog('archive')}>Lưu trữ</button>}
            {campaign.canOpen && (
              <button
                type="button"
                className="pas-btn pas-btn--primary"
                disabled={missing.length > 0}
                title={missing.length > 0 ? `Còn thiếu: ${missing.join(', ')}` : undefined}
                onClick={() => setDialog('open')}
              >
                Mở đợt
              </button>
            )}
          </div>
        )}
      </header>

      {campaign.status === 'DRAFT' && missing.length > 0 && (
        <p className="pas-note"><Info size={15} aria-hidden="true" />Bản nháp. Để mở đợt còn thiếu: {missing.join(', ')}.</p>
      )}
      {campaign.status === 'SCHEDULED' && (
        <p className="pas-note"><Info size={15} aria-hidden="true" />Đợt tự mở ngày {formatDay(campaign.startsAt)}. Khi đó trưởng phòng nhận nhiệm vụ và thông báo.</p>
      )}
      {campaign.cancelledAt && ( // still told once the cancelled campaign is archived
        <p className="pas-lock">Đã hủy ngày {formatDay(campaign.cancelledAt)}{campaign.cancelReason ? `: ${campaign.cancelReason}` : '.'}</p>
      )}

      {hasReport && (
        <div className="pas-tabs" role="tablist" aria-label="Đợt đánh giá">
          <button type="button" role="tab" id="pas-tab-progress" aria-controls="pas-panel-progress" aria-selected={tab === 'progress'} onClick={() => setParams({}, { replace: true })}>
            Tiến độ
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
        <div id="pas-panel-progress" role={hasReport ? 'tabpanel' : undefined} aria-labelledby={hasReport ? 'pas-tab-progress' : undefined} className="pas-stack">
          <RoadCard campaign={campaign} />

          <div className="pas-split">
          <section className="pas-card" aria-labelledby="pas-progress-title">
            <div className="pas-card__head">
              <h2 id="pas-progress-title">Tiến độ theo bộ phận</h2>
              {campaign.status !== 'DRAFT' && campaign.status !== 'CANCELLED' && <AssignProgress campaign={campaign} tasks={tasks} />}
            </div>
            {campaign.status === 'DRAFT' ? <DraftDepartments campaign={campaign} /> : <TaskBoard campaign={campaign} tasks={tasks} />}
          </section>

          <ScopeCard />
          </div>
        </div>
      )}

      <Modal
        open={dialog === 'open'}
        onClose={() => !busy && setDialog(null)}
        title="Mở đợt đánh giá?"
        description={campaign.startDate <= todayInVietnam()
          ? 'Trưởng phòng của các bộ phận tham gia nhận nhiệm vụ và thông báo ngay.'
          : `Đợt sẽ tự mở ngày ${formatDay(campaign.startDate)}; khi đó trưởng phòng nhận nhiệm vụ.`}
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" disabled={busy} onClick={() => setDialog(null)}>Để sau</button>
            <button type="button" className="pas-btn pas-btn--primary" disabled={busy} onClick={doOpen}>{open.isPending ? 'Đang mở…' : 'Mở đợt'}</button>
          </>
        )}
      >
        <p style={{ margin: 0, fontSize: 14 }}>Sau khi mở, ngày bắt đầu không đổi được nữa.</p>
        <OpenWarnings warnings={openWarnings(campaign.departments, campaign.managersEligibleCount)} />
      </Modal>

      <Modal
        open={dialog === 'cancel'}
        onClose={() => !busy && setDialog(null)}
        title="Hủy đợt đánh giá?"
        description="Nhiệm vụ chưa công bố của mọi bộ phận bị hủy. Trưởng phòng nhận thông báo kèm lý do."
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" disabled={busy} onClick={() => setDialog(null)}>Không hủy</button>
            <button type="button" className="pas-btn pas-btn--danger" disabled={busy || !reasonReady(reason)} onClick={doCancel}>
              {cancel.isPending ? 'Đang hủy…' : 'Hủy đợt'}
            </button>
          </>
        )}
      >
        <div className="pas-field">
          <label htmlFor="pas-cancel-reason">Lý do (ít nhất {REASON_MIN} ký tự)</label>
          <textarea id="pas-cancel-reason" className="pas-textarea" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </Modal>

      <Modal
        open={dialog === 'archive'}
        onClose={() => !busy && setDialog(null)}
        title="Lưu trữ đợt?"
        description="Đợt rời khỏi danh sách chính. Bạn vẫn xem lại được ở bộ lọc “Đã lưu trữ”."
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" disabled={busy} onClick={() => setDialog(null)}>Để sau</button>
            <button type="button" className="pas-btn pas-btn--primary" disabled={busy} onClick={doArchive}>{archive.isPending ? 'Đang lưu trữ…' : 'Lưu trữ'}</button>
          </>
        )}
      >
        <p style={{ margin: 0, fontSize: 14 }}>{campaign.name}</p>
      </Modal>
    </div>
  );
}

/** The campaign's road (plan §5.3): its 4 dates, the part behind today filled, the next deadline as a ring. */
function RoadCard({ campaign }: { campaign: CampaignDetail }) {
  const schedule = scheduleOf(campaign);
  const today = todayInVietnam();
  const tone: RoadTone = campaign.status === 'DRAFT' ? 'draft'
    : campaign.status === 'OPEN' || campaign.status === 'SCHEDULED' ? 'live' : 'past';
  const due = campaign.status === 'OPEN' ? nextDue(schedule, today) : null;
  const late = campaign.status === 'OPEN' && campaign.tasks.some((t) => t.flags.includes('ASSIGN_OVERDUE'));
  return (
    <section className="pas-card pas-roadcard" aria-label="Các mốc">
      {due && <div className="pas-roadcard__due"><DueRing due={due} /></div>}
      <RelayRoad schedule={schedule} today={today} tone={tone} warnAt={late ? 'assignDueDate' : undefined} />
    </section>
  );
}

/** "Đã giao bài x/y" with a bar, and the assign due date while some task still has to assign. */
function AssignProgress({ campaign, tasks }: { campaign: CampaignDetail; tasks: TaskSummary[] }) {
  const { done, total } = assignProgress(tasks);
  if (total === 0) return null;
  const running = campaign.status === 'OPEN' || campaign.status === 'SCHEDULED';
  const soon = daysUntil(campaign.assignDueAt) <= 2;
  return (
    <div className="pas-progress">
      <span>Đã giao bài <strong>{done}</strong>/{total}</span>
      <span className="pas-meter" aria-hidden="true"><span style={{ width: `${(done / total) * 100}%` }} /></span>
      {running && done < total && (
        <span className={soon ? 'is-warn' : undefined}>Hạn {formatDay(campaign.assignDueAt)} · {dueLabel(campaign.assignDueAt)}</span>
      )}
    </div>
  );
}

/** Who handles a task or a department: initials, or a dashed circle when nobody does. */
function Who({ name, role, me = false, missing = 'Chưa có trưởng phòng' }: { name?: string | null; role?: string; me?: boolean; missing?: string }) {
  if (!me && !name) {
    return (
      <span className="pas-who pas-who--none">
        <span className="pas-avatar pas-avatar--sm pas-avatar--empty" aria-hidden="true"><UserRound size={15} /></span>
        <span>{missing}</span>
      </span>
    );
  }
  return (
    <span className="pas-who">
      <span className="pas-avatar pas-avatar--sm" aria-hidden="true">{me ? <UserRound size={15} /> : personInitials(name)}</span>
      <span>{me ? 'Bạn' : name}{role && <small>{role}</small>}</span>
    </span>
  );
}

function EligibleCount({ eligible, notCompleted }: { eligible: number; notCompleted?: number }) {
  return (
    <p className="pas-tcard__count">
      {eligible > 0 ? <><strong>{eligible}</strong> người đủ điều kiện</> : 'Chưa ai đủ điều kiện'}
      {notCompleted !== undefined && notCompleted > 0 && <> · {notCompleted} chưa học xong</>}
    </p>
  );
}

/** A draft has no task yet: the departments chosen and who each would cover today. */
function DraftDepartments({ campaign }: { campaign: CampaignDetail }) {
  if (campaign.departments.length === 0) return <p className="pas-muted" style={{ margin: 0 }}>Chưa chọn bộ phận.</p>;
  return (
    <ul className="pas-tcards">
      <li className="pas-tcard pas-tcard--mine">
        <h3 className="pas-tcard__title">Các trưởng phòng</h3>
        <EligibleCount eligible={campaign.managersEligibleCount} notCompleted={campaign.managersNotCompletedCount} />
        <div className="pas-tcard__foot"><Who me /></div>
      </li>
      {campaign.departments.map((d) => (
        <li key={d.departmentId} className={`pas-tcard${d.hasActiveHead ? '' : ' pas-tcard--warn'}`}>
          <div className="pas-tcard__top">
            <h3 className="pas-tcard__title">{d.name}</h3>
            {d.archived && <Pill tone="neutral">Đã lưu trữ</Pill>}
          </div>
          <EligibleCount eligible={d.eligibleCount} notCompleted={d.notCompletedCount} />
          <div className="pas-tcard__foot"><Who name={d.hasActiveHead ? d.headName : null} role="Trưởng phòng" missing={noHeadLabel(d)} /></div>
        </li>
      ))}
    </ul>
  );
}

/**
 * The opened campaign's tasks in lanes by who has to act (`taskLanes`): the owner's own work first, then departments nobody
 * can take, then the heads'. A card opens its task; its buttons change who handles it.
 */
function TaskBoard({ campaign, tasks }: { campaign: CampaignDetail; tasks: TaskSummary[] }) {
  const setHandler = useSetTaskHandler();
  const boardRef = useRef<HTMLDivElement>(null);
  const running = campaign.status === 'OPEN' || campaign.status === 'SCHEDULED';
  const today = todayInVietnam();
  const departmentOf = (task: TaskSummary) => campaign.departments.find((d) => d.departmentId === task.departmentId);
  const hasHead = (task: TaskSummary) => departmentOf(task)?.hasActiveHead ?? false;
  // a head's task with nobody to assess asks nothing of anyone: folded at the end
  const empty = (task: TaskSummary) => task.kind === 'DEPARTMENT' && task.eligibleCount === 0 && !task.handledByOwner && hasHead(task);
  const shown = tasks.some((t) => !empty(t)) ? tasks.filter((t) => !empty(t)) : tasks;
  const folded = shown.length === tasks.length ? [] : tasks.filter(empty);
  const lanes = taskLanes(shown);
  useFlip(boardRef, lanes.map((l) => `${l.lane}:${l.tasks.map((t) => t.id).join(',')}`).join('|'), { duration: 260 });

  const change = async (task: TaskSummary, byOwner: boolean) => {
    try {
      await setHandler.mutateAsync({ id: campaign.id, taskId: task.id, byOwner });
      toast.success(byOwner ? `Bạn làm thay nhiệm vụ của ${task.title}.` : `Đã trả nhiệm vụ của ${task.title} cho trưởng phòng.`);
    } catch (error) {
      toast.error(errorText(error, 'Không đổi được người phụ trách.'));
    }
  };

  if (tasks.length === 0) {
    return <p className="pas-muted" style={{ margin: 0 }}>{campaign.cancelledAt ? 'Nhiệm vụ đã được thu hồi khi hủy đợt.' : 'Chưa có nhiệm vụ.'}</p>;
  }

  const card = (task: TaskSummary, lane: TaskLane) => {
    const changeable = campaign.canManage && running && task.kind === 'DEPARTMENT' && ['WAITING', 'OPEN', 'ASSIGNED'].includes(task.status);
    const visible = task.status !== 'CANCELLED';
    const overdue = task.flags.includes('ASSIGN_OVERDUE');
    const to = POST_ASSESSMENT_PATHS.ownerTask(campaign.id, task.id);
    const department = departmentOf(task);
    const blocked = department !== undefined && headBlocked(department);
    // the owner's own work ("Các trưởng phòng", or a task taken over) waits for no head
    const ownerDoes = task.kind === 'MANAGERS' || task.handledByOwner;
    const state = laneState(task, campaign.assignDueDate, { hasActiveHead: ownerDoes || hasHead(task), headBlocked: !ownerDoes && blocked }, today);
    const canTake = changeable && !task.handledByOwner;
    const actions = [
      lane === 'MINE' && visible && (
        <Link key="open" className={`pas-btn pas-btn--small ${task.status === 'OPEN' ? 'pas-btn--primary' : 'pas-btn--ghost'}`} to={to}>
          Mở nhiệm vụ
        </Link>
      ),
      changeable && !hasHead(task) && !blocked && (
        <Link
          key="head"
          className="pas-btn pas-btn--ghost pas-btn--small"
          to={MEMBERS_WITHOUT_HEAD}
          state={backState(POST_ASSESSMENT_PATHS.campaign(campaign.id), campaign.name)}
        >
          Chọn trưởng phòng
        </Link>
      ),
      canTake && state.takeOverInFront && (
        <button key="take" type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={setHandler.isPending} onClick={() => change(task, true)}>
          Tôi làm thay
        </button>
      ),
      changeable && task.handledByOwner && hasHead(task) && (
        <button key="back" type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={setHandler.isPending} onClick={() => change(task, false)}>
          Trả lại cho trưởng phòng
        </button>
      ),
      canTake && !state.takeOverInFront && (
        <MoreMenu key="more" label={`Thao tác khác cho ${task.title}`}>
          <button type="button" role="menuitem" disabled={setHandler.isPending} onClick={() => change(task, true)}>Tôi làm thay</button>
        </MoreMenu>
      ),
    ].filter(Boolean);
    const opened = task.status !== 'WAITING' && task.status !== 'CANCELLED';
    return (
      <li key={task.id} id={`task-${task.id}`} data-flip={task.id} className={`pas-tcard pas-tcard--${state.tone === 'warn' ? 'warn' : LANE_TONE[lane]}`}>
        <div className="pas-tcard__who">
          <div className="pas-tcard__top">
            <h4 className="pas-tcard__title">
              {visible ? (
                <Link className="pas-tcard__link" to={to}>{task.title}<ChevronRight size={15} aria-hidden="true" /></Link>
              ) : task.title}
            </h4>
            {overdue ? <Pill tone="bad">{FLAG_LABEL.ASSIGN_OVERDUE}</Pill>
              : state.reason && !overdue ? <Pill tone="warn">{state.reason}</Pill>
              : task.status !== 'OPEN' && <TaskStatusPill status={task.status} />}
          </div>
          {lane === 'HEAD' && <Who name={task.handler.name} role="Trưởng phòng" />}
          {task.handledByOwner && <p className="pas-tcard__note">Bạn đang làm thay trưởng phòng.</p>}
          {changeable && blocked && <p className="pas-tcard__note pas-tcard__note--warn">Tài khoản của {department.headName} đang bị khóa.</p>}
        </div>
        <div className="pas-tcard__stages">
          {opened ? <StageStrip counts={stageCounts(task)} subject={task.title} /> : <EligibleCount eligible={task.eligibleCount} />}
        </div>
        {actions.length > 0 && <div className="pas-tcard__actions">{actions}</div>}
      </li>
    );
  };

  return (
    <div className="pas-board" ref={boardRef}>
      {lanes.map((lane) => {
        const headId = `pas-lane-${lane.lane.toLowerCase()}`;
        return (
          <div key={lane.lane} className={`pas-lane pas-lane--${LANE_TONE[lane.lane]}`}>
            <h3 className="pas-lane__head">
              <span id={headId}>{lane.title}</span><span className="pas-lane__count">{lane.tasks.length}</span>
            </h3>
            <ul className="pas-tcards" aria-labelledby={headId}>
              {lane.tasks.map((task) => card(task, lane.lane))}
            </ul>
          </div>
        );
      })}
      {folded.length > 0 && (
        <details className="pas-lane pas-lane--empty">
          <summary className="pas-lane__head">
            <span>Không có người để đánh giá</span><span className="pas-lane__count">{folded.length}</span>
          </summary>
          <ul className="pas-tcards" aria-label="Không có người để đánh giá">
            {folded.map((task) => card(task, 'HEAD'))}
          </ul>
        </details>
      )}
    </div>
  );
}


const LANE_TONE: Record<TaskLane, string> = { MINE: 'mine', NO_HEAD: 'warn', HEAD: 'head' };
