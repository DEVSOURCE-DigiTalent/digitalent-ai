import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Check, Lock, Undo2, Users } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useAssignPaper, useCancelAssignment, useReopenAssignment } from '@/hooks/use-assessment-paper';
import { personInitials } from '@/lib/utils';
import type { Assignment } from '@/services/assessment-paper.service';
import type { EligiblePerson, TaskDetail } from '@/services/post-assessment.service';
import { useCurrentUser } from '@/hooks/use-current-user';
import { assignmentState, dueRange, formatPoints, isPending, isSubmitted, orderAssignments, progressOf, reopenRange, vietnamDay } from '../lib/paper';
import { gradeState } from '../lib/grading';
import { addDays, errorText, formatDay, isRealDay, REASON_MIN, reasonReady, todayInVietnam } from '../lib/post-assessment';
import { deskOf, gradingPath, POST_ASSESSMENT_PATHS } from '../lib/paths';
import { BlockKinds } from './blocks';
import { Pill } from './parts';

const metaOf = (person: Pick<EligiblePerson, 'employeeCode' | 'departmentName' | 'positionName'>, withDepartment: boolean) =>
  [person.employeeCode, withDepartment ? person.departmentName : null, person.positionName].filter(Boolean).join(' · ');

/** Step 1: the paper in one line, and what still keeps it from being handed out. */
export function PaperCard({ detail }: { detail: TaskDetail }) {
  const { paper, task } = detail;
  const to = POST_ASSESSMENT_PATHS.paper(task.id);
  if (!paper) {
    return (
      <section className="pas-card" aria-labelledby="pas-paper-title">
        <div className="pas-card__head">
          <h2 id="pas-paper-title">Bài đánh giá</h2>
          {detail.canAssign && <Link className="pas-btn pas-btn--primary" to={to}>Soạn bài</Link>}
        </div>
        <p className="pas-muted pas-flat">Chưa có bài.</p>
      </section>
    );
  }
  return (
    <section className="pas-card" aria-labelledby="pas-paper-title">
      <div className="pas-card__head">
        <h2 id="pas-paper-title">Bài đánh giá</h2>
        <Link className={`pas-btn ${paper.problemCount > 0 && detail.canAssign ? 'pas-btn--primary' : 'pas-btn--ghost'}`} to={to}>
          {paper.locked || !detail.canAssign ? 'Xem bài' : paper.problemCount > 0 ? 'Soạn tiếp' : 'Sửa bài'}
        </Link>
      </div>
      <div className="pas-paperline">
        <BlockKinds kinds={paper.sectionKinds} />
        <div>
          <b>{paper.title}</b>
          <span className="pas-muted">{paper.sectionKinds.length} khối · {formatPoints(paper.totalPoints)} điểm</span>
        </div>
        {paper.locked ? <Pill tone="neutral"><Lock size={12} aria-hidden="true" />Đã giao</Pill>
          : paper.problemCount > 0 ? <Pill tone="warn">Còn thiếu {paper.problemCount} mục</Pill> : <Pill tone="ok">Đủ để giao</Pill>}
      </div>
    </section>
  );
}

/** Step 2: who does it (everyone eligible unless unticked) and until when. */
export function AssignCard({ detail }: { detail: TaskDetail }) {
  const { campaign, task, paper, eligible } = detail;
  const managersTask = task.kind === 'MANAGERS';
  const waiting = eligible.filter((p) => !p.hasPaper);
  const today = todayInVietnam();
  const range = dueRange(campaign.submitDueAt, today);
  const [left, setLeft] = useState<string[]>([]);
  const [due, setDue] = useState(range.max);
  const [confirming, setConfirming] = useState(false);
  const assign = useAssignPaper(task.id);
  const picked = waiting.filter((p) => !left.includes(p.employeeId));
  const dueBad = !isRealDay(due) || due < range.min || due > range.max;
  const ready = Boolean(paper) && paper!.problemCount === 0;

  const toggle = (id: string) => setLeft((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const submit = async () => {
    try {
      const { assignedCount } = await assign.mutateAsync({ employeeIds: picked.map((p) => p.employeeId), dueDate: due });
      setConfirming(false);
      setLeft([]);
      toast.success(`Đã giao bài cho ${assignedCount} người.`);
    } catch (error) {
      setConfirming(false);
      toast.error(errorText(error, 'Chưa giao được bài.'));
    }
  };

  return (
    <section className="pas-card" aria-labelledby="pas-assign-title">
      <div className="pas-card__head">
        <h2 id="pas-assign-title">{detail.assignments.length > 0 ? 'Giao thêm' : 'Giao bài'}{waiting.length > 0 && ` · ${waiting.length} người`}</h2>
        {detail.canAssign && waiting.length > 1 && (
          <button type="button" className="pas-linkbtn" onClick={() => setLeft(picked.length === waiting.length ? waiting.map((p) => p.employeeId) : [])}>
            {picked.length === waiting.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
          </button>
        )}
      </div>
      {waiting.length === 0 ? (
        <div className="pas-empty pas-empty--small">
          <Users size={26} aria-hidden="true" />
          <h2>{eligible.length > 0 ? 'Mọi người đủ điều kiện đều đã có bài' : 'Chưa ai đủ điều kiện'}</h2>
          <p>Ai học xong khóa của đợt{campaign.completedFrom ? ` từ ngày ${formatDay(campaign.completedFrom)}` : ''} sẽ tự hiện ở đây.</p>
        </div>
      ) : (
        <ul className="pas-people pas-people--pick">
          {waiting.map((person) => {
            const on = detail.canAssign && !left.includes(person.employeeId);
            return (
              <li key={person.employeeId} className={`pas-person${on ? ' is-on' : ''}`}>
                <label>
                  {detail.canAssign && <input type="checkbox" checked={on} onChange={() => toggle(person.employeeId)} />}
                  <span className="pas-avatar" aria-hidden="true">{personInitials(person.fullName)}</span>
                  <span className="pas-person__name">{person.fullName}<small>{metaOf(person, managersTask)}</small></span>
                </label>
                <span className="pas-person__done" aria-label="Khóa đã học xong">
                  {person.completed.map((c) => <Pill key={c.code} tone="ok">{c.title} · {formatDay(c.completedAt)}</Pill>)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <ul className="pas-tags" aria-label="Không có trong danh sách">
        {detail.notCompletedCount > 0 && <li>{detail.notCompletedCount} người chưa học xong khóa nào của đợt</li>}
        {!managersTask && detail.headsElsewhereCount > 0 && <li>{detail.headsElsewhereCount} trưởng phòng ở nhiệm vụ “Các trưởng phòng”</li>}
      </ul>
      {detail.canAssign && waiting.length > 0 && (
        <div className="pas-assignbar">
          <div className="pas-field">
            <label htmlFor="pas-due">Hạn nộp</label>
            <input id="pas-due" type="date" className="pas-input" min={range.min} max={range.max} value={due} aria-invalid={dueBad || undefined} onChange={(e) => setDue(e.target.value)} />
          </div>
          {dueBad && <p className="pas-inline-error">Chọn từ {formatDay(range.min)} đến {formatDay(range.max)}.</p>}
          <div className="pas-assignbar__go">
            {!ready && <span className="pas-muted">{paper ? `Bài còn thiếu ${paper.problemCount} mục.` : 'Cần soạn bài trước.'}</span>}
            <button type="button" className="pas-btn pas-btn--primary" disabled={!ready || picked.length === 0 || dueBad} onClick={() => setConfirming(true)}>
              {picked.length > 0 ? `Giao cho ${picked.length} người` : 'Chọn người để giao'}
            </button>
          </div>
        </div>
      )}
      <Modal
        open={confirming}
        onClose={() => !assign.isPending && setConfirming(false)}
        size="sm"
        title={`Giao bài cho ${picked.length} người?`}
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" disabled={assign.isPending} onClick={() => setConfirming(false)}>Để sau</button>
            <button type="button" className="pas-btn pas-btn--primary" disabled={assign.isPending} onClick={() => void submit()}>{assign.isPending ? 'Đang giao…' : 'Giao bài'}</button>
          </>
        )}
      >
        <p className="pas-flat">Hạn nộp hết ngày <b>{isRealDay(due) ? formatDay(due) : ''}</b>. Mọi người nhận thông báo ngay.{!paper?.locked && ' Bài sẽ khóa, không sửa được nữa.'}</p>
      </Modal>
    </section>
  );
}

/** Step 3: who has done it. A paper is opened again or taken back one person at a time, always with a reason. */
export function FollowCard({ detail }: { detail: TaskDetail }) {
  const { task, campaign, assignments } = detail;
  const [dialog, setDialog] = useState<{ kind: 'reopen' | 'cancel'; assignment: Assignment } | null>(null);
  const progress = progressOf(assignments);
  const managersTask = task.kind === 'MANAGERS';
  const running = detail.canManage && campaign.status === 'OPEN';
  const today = todayInVietnam();
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  return (
    <section className="pas-card" aria-labelledby="pas-follow-title">
      <div className="pas-card__head">
        <h2 id="pas-follow-title">Theo dõi</h2>
        <div className="pas-progress">
          <span>Đã nộp <strong>{progress.submitted}</strong>/{progress.total}</span>
          <span className="pas-meter" aria-hidden="true"><span style={{ width: `${progress.total > 0 ? (progress.submitted / progress.total) * 100 : 0}%` }} /></span>
          {progress.submitted > 0 && <span>Đã chấm <strong>{progress.graded}</strong>/{progress.submitted}</span>}
          {progress.overdue > 0 && <span className="is-warn">{progress.overdue} người quá hạn</span>}
        </div>
      </div>
      <ul className="pas-people">
        {orderAssignments(assignments).map((a) => {
          const submitted = isSubmitted(a.status);
          const state = gradeState(a) ?? assignmentState(a);
          const gradeLabel = a.status !== 'SUBMITTED' ? 'Xem phiếu chấm' : a.evaluationStatus === 'AWAITING_APPROVAL' ? 'Duyệt' : a.reviewerUserId ? 'Xem bài' : 'Chấm bài';
          const range = reopenRange(a, campaign.reviewDueAt, today);
          const changeable = running && !a.isSelf && isPending(a.status);
          return (
            <li key={a.id} className={`pas-person pas-person--follow${a.status === 'CANCELLED' ? ' is-off' : ''}`}>
              <span className="pas-avatar" aria-hidden="true">{personInitials(a.fullName)}</span>
              <span className="pas-person__name">
                {a.fullName}{a.isSelf && ' (bạn)'}
                <small>{metaOf(a, managersTask)}</small>
                {a.status === 'CANCELLED' && a.cancelReason && <small>Lý do: {a.cancelReason}</small>}
              </span>
              <span className="pas-person__state">
                <Pill tone={state.tone}>{a.status === 'PASSED' && <Check size={12} aria-hidden="true" />}{state.label}</Pill>
                {a.status !== 'CANCELLED' && <small>{submitted ? `Nộp ${formatDay(a.submittedAt)}` : `Hạn ${formatDay(a.dueAt)}${a.reopened ? ' · đã gia hạn' : ''}`}</small>}
              </span>
              <span className="pas-person__actions">
                {submitted && !a.isSelf && (
                  <Link className={`pas-btn pas-btn--small ${gradeLabel === 'Chấm bài' || gradeLabel === 'Duyệt' ? 'pas-btn--primary' : 'pas-btn--ghost'}`} to={gradingPath(desk, task.id, a.id)}>{gradeLabel}</Link>
                )}
                {changeable && range.min <= range.max && <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" onClick={() => setDialog({ kind: 'reopen', assignment: a })}>Gia hạn</button>}
                {changeable && (
                  <button type="button" className="pas-iconbtn" aria-label={`Thu hồi bài của ${a.fullName}`} title="Thu hồi bài" onClick={() => setDialog({ kind: 'cancel', assignment: a })}><Undo2 size={16} aria-hidden="true" /></button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {dialog?.kind === 'reopen' && <ReopenDialog taskId={task.id} assignment={dialog.assignment} reviewDueAt={campaign.reviewDueAt} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'cancel' && <CancelDialog taskId={task.id} assignment={dialog.assignment} onClose={() => setDialog(null)} />}
    </section>
  );
}

function Reason({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="pas-field">
      <label htmlFor="pas-reason">Lý do (ít nhất {REASON_MIN} ký tự)</label>
      <textarea id="pas-reason" className="pas-textarea" maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function ReopenDialog({ taskId, assignment, reviewDueAt, onClose }: { taskId: string; assignment: Assignment; reviewDueAt: string; onClose: () => void }) {
  const range = reopenRange(assignment, reviewDueAt, todayInVietnam());
  const suggested = addDays(range.min, 2);
  const [until, setUntil] = useState(suggested > range.max ? range.max : suggested);
  const [reason, setReason] = useState('');
  const reopen = useReopenAssignment(taskId);
  const bad = !isRealDay(until) || until < range.min || until > range.max;
  const submit = async () => {
    try {
      await reopen.mutateAsync({ id: assignment.id, until, reason: reason.trim() });
      toast.success(`Đã gia hạn cho ${assignment.fullName} đến ${formatDay(until)}.`);
      onClose();
    } catch (error) {
      toast.error(errorText(error, 'Chưa gia hạn được.'));
    }
  };
  return (
    <Modal
      open
      onClose={() => !reopen.isPending && onClose()}
      size="sm"
      title={`Gia hạn cho ${assignment.fullName}`}
      description={`Hạn hiện tại: ${formatDay(vietnamDay(assignment.dueAt))}.`}
      footer={(
        <>
          <button type="button" className="pas-btn pas-btn--ghost" disabled={reopen.isPending} onClick={onClose}>Để sau</button>
          <button type="button" className="pas-btn pas-btn--primary" disabled={reopen.isPending || bad || !reasonReady(reason)} onClick={() => void submit()}>{reopen.isPending ? 'Đang lưu…' : 'Gia hạn'}</button>
        </>
      )}
    >
      <div className="pas-dialogform">
          <div className="pas-field">
            <label htmlFor="pas-until">Hạn mới</label>
            <input id="pas-until" type="date" className="pas-input" min={range.min} max={range.max} value={until} aria-invalid={bad || undefined} onChange={(e) => setUntil(e.target.value)} />
            <small>Từ {formatDay(range.min)} đến {formatDay(range.max)}</small>
          </div>
          <Reason value={reason} onChange={setReason} />
      </div>
    </Modal>
  );
}

function CancelDialog({ taskId, assignment, onClose }: { taskId: string; assignment: Assignment; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const cancel = useCancelAssignment(taskId);
  const submit = async () => {
    try {
      await cancel.mutateAsync({ id: assignment.id, reason: reason.trim() });
      toast.success(`Đã thu hồi bài của ${assignment.fullName}.`);
      onClose();
    } catch (error) {
      toast.error(errorText(error, 'Chưa thu hồi được.'));
    }
  };
  return (
    <Modal
      open
      onClose={() => !cancel.isPending && onClose()}
      size="sm"
      title={`Thu hồi bài của ${assignment.fullName}?`}
      description="Phần đang làm dở không nộp được nữa. Nhân viên nhận thông báo kèm lý do. Bạn có thể giao lại sau."
      footer={(
        <>
          <button type="button" className="pas-btn pas-btn--ghost" disabled={cancel.isPending} onClick={onClose}>Không thu hồi</button>
          <button type="button" className="pas-btn pas-btn--danger" disabled={cancel.isPending || !reasonReady(reason)} onClick={() => void submit()}>{cancel.isPending ? 'Đang thu hồi…' : 'Thu hồi'}</button>
        </>
      )}
    >
      <Reason value={reason} onChange={setReason} />
    </Modal>
  );
}
