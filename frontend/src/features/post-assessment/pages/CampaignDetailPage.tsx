import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, Building2, CalendarRange, Info, Pencil } from 'lucide-react';
import { Modal } from '@/components/shared';
import { PageLoading } from '@/components/shared/LoadingState';
import { PERMISSIONS, usePermission } from '@/hooks/use-permission';
import {
  useArchiveCampaign,
  useCancelCampaign,
  useOpenCampaign,
  usePostAssessmentCampaign,
} from '@/hooks/use-post-assessments';
import type { CampaignDetail, TaskSummary } from '@/services/post-assessment.service';
import { CampaignStatusPill, LoadError, OpenWarnings } from '../components/parts';
import { DueChip, PeopleFunnel, PhaseBar } from '../components/desk/DeskParts';
import { DraftRows, TaskRows } from '../components/desk/DepartmentRows';
import { ReportPanel } from '../components/ReportPanel';
import { phaseToneOf, sumStages } from '../lib/desk';
import {
  assignProgress,
  daysBetween,
  daysUntil,
  dueLabel,
  errorText,
  formatDay,
  formFromDetail,
  missingToOpen,
  openWarnings,
  REASON_MIN,
  reasonReady,
  todayInVietnam,
} from '../lib/post-assessment';
import { scheduleOf } from '../lib/relay';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';
import '../post-assessment-desk.css';

/** An objective longer than this (or on several lines) is folded to two lines with "Xem thêm". */
const OBJECTIVE_FOLD = 180;

/**
 * OW-51 "Chi tiết đợt đánh giá" — tab "Tiến độ": the campaign's three phases beside its people step by step, then one row
 * per department grouped by who has to act (the owner's own work, nobody to take it, the heads', nobody to assess yet),
 * each row saying its state in words with the one action it needs; tab "Báo cáo" (`?tab=report`, G6) once it has tasks.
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
  useScrollToHash();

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
    <div className="po-owner pas-page pad-page" style={PULSE_TOKENS}>
      <Link className="pas-back" to={POST_ASSESSMENT_PATHS.list}><ArrowLeft size={15} aria-hidden="true" />Đánh giá sau học</Link>
      <header className="pad-title">
        <div className="pad-title__main">
          <div className="pad-title__row">
            <h1>{campaign.name}</h1>
            <CampaignStatusPill status={campaign.status} />
          </div>
          {campaign.objective && <Objective text={campaign.objective} />}
          <ScopeFacts campaign={campaign} />
        </div>
        {campaign.canManage && (
          <div className="pad-title__side">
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
          <Overview campaign={campaign} tasks={tasks} />

          <section className="pas-card pad-depts" aria-labelledby="pas-progress-title">
            <div className="pas-card__head">
              <h2 id="pas-progress-title">Tiến độ theo bộ phận</h2>
              {campaign.status !== 'DRAFT' && campaign.status !== 'CANCELLED' && <AssignProgress campaign={campaign} tasks={tasks} />}
            </div>
            {campaign.status === 'DRAFT' ? <DraftRows campaign={campaign} /> : <TaskRows campaign={campaign} tasks={tasks} />}
          </section>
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

/** Department names named in the header before "+N". */
const HEADER_DEPARTMENTS = 4;

/**
 * Under the objective, what only this campaign has: its departments (the first names, "+N" for the rest — every one is a
 * row below) and its period with the year and its length (the phase bar below shows the four dates without the year).
 * Who is assessed and how papers are graded are the same for every campaign since v3.22 / v3.23, so they are not repeated.
 */
function ScopeFacts({ campaign }: { campaign: CampaignDetail }) {
  const names = campaign.departments.map((d) => d.name);
  const rest = names.length - HEADER_DEPARTMENTS;
  const days = daysBetween(campaign.startDate, campaign.reviewDueDate);
  return (
    <ul className="pad-facts" aria-label="Phạm vi">
      <li title={names.length > HEADER_DEPARTMENTS ? names.join(', ') : undefined}>
        <Building2 size={14} aria-hidden="true" />
        {names.length === 0 ? <span>Chưa chọn bộ phận</span> : (
          <>
            <b>{names.length} bộ phận</b>
            <span className="pad-facts__names">
              · {names.slice(0, HEADER_DEPARTMENTS).join(', ')}
              {rest > 0 && <><span aria-hidden="true"> +{rest}</span><span className="sr-only"> và {rest} bộ phận khác</span></>}
            </span>
          </>
        )}
      </li>
      <li>
        <CalendarRange size={14} aria-hidden="true" />
        <b>{formatDay(campaign.startDate)} – {formatDay(campaign.reviewDueDate)}</b>
        {days > 0 && <span>· {days} ngày</span>}
      </li>
    </ul>
  );
}

/** The objective in two lines, "Xem thêm" when it is longer. */
function Objective({ text }: { text: string }) {
  const long = text.length > OBJECTIVE_FOLD || text.split('\n').length > 2;
  const [folded, setFolded] = useState(true);
  return (
    <div>
      <p id="pad-objective" className={`pad-objective${long && folded ? ' is-folded' : ''}`}>{text}</p>
      {long && (
        <button type="button" className="pas-linkbtn" aria-expanded={!folded} aria-controls="pad-objective" onClick={() => setFolded((v) => !v)}>
          {folded ? 'Xem thêm' : 'Thu gọn'}
        </button>
      )}
    </div>
  );
}

/** The campaign at a glance: its next date, its three phases with today on them, its people step by step. */
function Overview({ campaign, tasks }: { campaign: CampaignDetail; tasks: TaskSummary[] }) {
  const schedule = scheduleOf(campaign);
  const tone = phaseToneOf(campaign.status);
  const late = campaign.status === 'OPEN' && campaign.tasks.some((t) => t.flags.includes('ASSIGN_OVERDUE'));
  const people = tasks.length > 0 && campaign.status !== 'CANCELLED';
  return (
    <section className="pas-card pad-overview" aria-labelledby="pad-overview-title">
      <div className="pad-overview__top">
        <h2 id="pad-overview-title">{people ? 'Lịch và người làm bài' : 'Lịch của đợt'}</h2>
        <DueChip schedule={schedule} status={campaign.status} />
      </div>
      <div className={people ? 'pad-overview__split' : undefined}>
        <PhaseBar schedule={schedule} tone={tone} warnAssign={late} />
        {people && <PeopleFunnel counts={sumStages(tasks)} />}
      </div>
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

/** "#task-…" from the owner's inbox: bring that row into view and mark it for a moment. */
function useScrollToHash() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash.startsWith('#task-')) return;
    const row = document.getElementById(hash.slice(1));
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    row.classList.add('is-flash');
    const timer = window.setTimeout(() => row.classList.remove('is-flash'), 1600);
    return () => window.clearTimeout(timer);
  }, [hash]);
}
