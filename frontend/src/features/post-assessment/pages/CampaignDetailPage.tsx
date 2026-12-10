import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, Info, Pencil } from 'lucide-react';
import { Modal } from '@/components/shared';
import { PageLoading } from '@/components/shared/LoadingState';
import { backState } from '@/lib/back-target';
import {
  useArchiveCampaign,
  useCancelCampaign,
  useOpenCampaign,
  usePostAssessmentCampaign,
  useSetTaskHandler,
} from '@/hooks/use-post-assessments';
import type { CampaignDetail, TaskSummary } from '@/services/post-assessment.service';
import { CampaignStatusPill, CriteriaList, FlagPills, Pill, TaskStatusPill, Timeline } from '../components/parts';
import { dueLabel, errorText, formatDay, formFromDetail, levelLabel, missingToOpen, todayInVietnam } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import '../post-assessment.css';

const MEMBERS_WITHOUT_HEAD = '/enterprise/members?tab=departments&manager=none';
const REASON_MIN = 10;

/**
 * OW-51 "Chi tiết đợt đánh giá" (G1 = tab Tiến độ): the campaign, then one row per task — each department's task with its
 * head, and "Các trưởng phòng" that the owner does. A task without a head can be taken over or handed back once a head is
 * chosen.
 */
export function CampaignDetailPage() {
  const { id } = useParams();
  const { data, isLoading, isError } = usePostAssessmentCampaign(id);
  if (isLoading) return <PageLoading label="Đang tải đợt đánh giá" variant="detail" />;
  if (isError || !data) {
    return (
      <div className="pas-page">
        <Link className="pas-back" to={POST_ASSESSMENT_PATHS.list}><ArrowLeft size={15} aria-hidden="true" />Đánh giá sau học</Link>
        <p role="alert" className="pas-problems" style={{ listStyle: 'none', paddingLeft: 14 }}>Không tìm thấy đợt đánh giá.</p>
      </div>
    );
  }
  return <CampaignView campaign={data} />;
}

function CampaignView({ campaign }: { campaign: CampaignDetail }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'open' | 'cancel' | 'archive' | null>(null);
  const [reason, setReason] = useState('');
  const open = useOpenCampaign();
  const cancel = useCancelCampaign();
  const archive = useArchiveCampaign();
  const missing = campaign.status === 'DRAFT' ? missingToOpen(formFromDetail(campaign)) : [];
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

  const departmentTasks = campaign.tasks.filter((t) => t.kind === 'DEPARTMENT');
  const managersTask = campaign.tasks.find((t) => t.kind === 'MANAGERS');

  return (
    <div className="pas-page">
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
      {campaign.status === 'CANCELLED' && (
        <p className="pas-lock">Đã hủy ngày {formatDay(campaign.cancelledAt)}{campaign.cancelReason ? `: ${campaign.cancelReason}` : '.'}</p>
      )}

      <section className="pas-card" aria-label="Các mốc">
        <Timeline startsAt={campaign.startsAt} assignDueAt={campaign.assignDueAt} submitDueAt={campaign.submitDueAt} reviewDueAt={campaign.reviewDueAt} />
      </section>

      <section className="pas-card" aria-labelledby="pas-progress-title">
        <div className="pas-card__head">
          <h2 id="pas-progress-title">Tiến độ theo bộ phận</h2>
          {campaign.status !== 'DRAFT' && campaign.status !== 'CANCELLED' && (
            <span className="pas-muted">Hạn giao bài {formatDay(campaign.assignDueAt)} · {dueLabel(campaign.assignDueAt)}</span>
          )}
        </div>
        {campaign.status === 'DRAFT' ? <DraftDepartments campaign={campaign} /> : (
          <TaskTable campaign={campaign} tasks={[...(managersTask ? [managersTask] : []), ...departmentTasks]} />
        )}
      </section>

      <section className="pas-card" aria-labelledby="pas-scope-title">
        <h2 id="pas-scope-title">Phạm vi</h2>
        <dl className="pas-summary">
          <dt>Khóa học</dt>
          <dd>{campaign.courses.length === 0 ? <span className="pas-muted">Chưa chọn</span> : (
            <ul className="pas-tags">{campaign.courses.map((c) => <li key={c.code}>{c.title} · {levelLabel(c.tier)}</li>)}</ul>
          )}</dd>
          <dt>Học xong từ</dt><dd>{campaign.completedFrom ? formatDay(campaign.completedFrom) : 'Mọi lần học xong'}</dd>
          <dt>Ngưỡng đạt</dt><dd>{campaign.passPercent}% điểm tổng</dd>
        </dl>
      </section>

      <section className="pas-card" aria-labelledby="pas-criteria-title">
        <h2 id="pas-criteria-title">Tiêu chí</h2>
        <CriteriaList criteria={campaign.criteria} />
      </section>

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
        <p style={{ margin: 0, fontSize: 14 }}>Sau khi mở, khóa học, ngày hoàn thành, ngày bắt đầu, ngưỡng đạt và tiêu chí không đổi được nữa.</p>
      </Modal>

      <Modal
        open={dialog === 'cancel'}
        onClose={() => !busy && setDialog(null)}
        title="Hủy đợt đánh giá?"
        description="Nhiệm vụ chưa công bố của mọi bộ phận bị hủy. Trưởng phòng nhận thông báo kèm lý do."
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" disabled={busy} onClick={() => setDialog(null)}>Không hủy</button>
            <button type="button" className="pas-btn pas-btn--danger" disabled={busy || reason.trim().length < REASON_MIN} onClick={doCancel}>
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

/** A draft has no task yet: the departments chosen and who each would cover today. */
function DraftDepartments({ campaign }: { campaign: CampaignDetail }) {
  if (campaign.departments.length === 0) return <p className="pas-muted" style={{ margin: 0 }}>Chưa chọn bộ phận.</p>;
  return (
    <table className="pas-tasks">
      <thead><tr><th>Bộ phận</th><th>Trưởng phòng</th><th>Đủ điều kiện</th><th>Chưa học xong</th></tr></thead>
      <tbody>
        {campaign.departments.map((d) => (
          <tr key={d.departmentId}>
            <td data-label="Bộ phận"><strong>{d.name}</strong>{d.archived && <span className="pas-muted"> (đã lưu trữ)</span>}</td>
            <td data-label="Trưởng phòng">{d.hasActiveHead ? d.headName : <Pill tone="bad">Chưa có trưởng phòng</Pill>}</td>
            <td data-label="Đủ điều kiện" className="num">{d.eligibleCount}</td>
            <td data-label="Chưa học xong" className="num">{d.notCompletedCount}</td>
          </tr>
        ))}
        <tr>
          <td data-label="Bộ phận"><strong>Các trưởng phòng</strong></td>
          <td data-label="Trưởng phòng">Bạn</td>
          <td data-label="Đủ điều kiện" className="num">{campaign.managersEligibleCount}</td>
          <td data-label="Chưa học xong" className="num">{campaign.managersNotCompletedCount}</td>
        </tr>
      </tbody>
    </table>
  );
}

function TaskTable({ campaign, tasks }: { campaign: CampaignDetail; tasks: TaskSummary[] }) {
  const setHandler = useSetTaskHandler();
  const running = campaign.status === 'OPEN' || campaign.status === 'SCHEDULED';
  const hasHead = (task: TaskSummary) => campaign.departments.find((d) => d.departmentId === task.departmentId)?.hasActiveHead ?? false;

  const change = async (task: TaskSummary, byOwner: boolean) => {
    try {
      await setHandler.mutateAsync({ id: campaign.id, taskId: task.id, byOwner });
      toast.success(byOwner ? `Bạn làm thay nhiệm vụ của ${task.title}.` : `Đã trả nhiệm vụ của ${task.title} cho trưởng phòng.`);
    } catch (error) {
      toast.error(errorText(error, 'Không đổi được người phụ trách.'));
    }
  };

  if (tasks.length === 0) return <p className="pas-muted" style={{ margin: 0 }}>Chưa có nhiệm vụ.</p>;
  return (
    <table className="pas-tasks">
      <thead><tr><th>Nhiệm vụ</th><th>Người phụ trách</th><th>Đủ điều kiện</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
      <tbody>
        {tasks.map((task) => {
          const mine = task.kind === 'MANAGERS' || task.handledByOwner;
          const changeable = campaign.canManage && running && task.kind === 'DEPARTMENT' && ['WAITING', 'OPEN', 'ASSIGNED'].includes(task.status);
          const visible = task.status !== 'CANCELLED';
          return (
            <tr key={task.id} id={`task-${task.id}`}>
              <td data-label="Nhiệm vụ">
                <strong>{task.title}</strong>
                <FlagPills flags={task.flags} />
              </td>
              <td data-label="Người phụ trách">
                {task.handler.kind === 'OWNER' ? (task.kind === 'MANAGERS' ? 'Bạn' : 'Bạn (làm thay)')
                  : task.handler.kind === 'MANAGER' ? task.handler.name
                    : <span className="pas-muted">Chưa có</span>}
              </td>
              <td data-label="Đủ điều kiện" className="num">{task.eligibleCount}</td>
              <td data-label="Trạng thái"><TaskStatusPill status={task.status} /></td>
              <td>
                <div className="pas-cell-actions">
                  {visible && (
                    <Link
                      className={`pas-btn pas-btn--small ${mine && task.status === 'OPEN' ? 'pas-btn--primary' : 'pas-btn--ghost'}`}
                      to={POST_ASSESSMENT_PATHS.ownerTask(campaign.id, task.id)}
                    >
                      {mine ? 'Mở nhiệm vụ' : 'Xem'}
                    </Link>
                  )}
                  {changeable && !task.handledByOwner && (
                    <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={setHandler.isPending} onClick={() => change(task, true)}>
                      Tôi làm thay
                    </button>
                  )}
                  {changeable && task.handledByOwner && hasHead(task) && (
                    <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={setHandler.isPending} onClick={() => change(task, false)}>
                      Trả lại cho trưởng phòng
                    </button>
                  )}
                  {changeable && !hasHead(task) && (
                    <Link
                      className="pas-btn pas-btn--ghost pas-btn--small"
                      to={MEMBERS_WITHOUT_HEAD}
                      state={backState(POST_ASSESSMENT_PATHS.campaign(campaign.id), campaign.name)}
                    >
                      Chọn trưởng phòng
                    </Link>
                  )}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
