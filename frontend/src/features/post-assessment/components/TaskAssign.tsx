import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Lock } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useCancelAssignment, useReopenAssignment } from '@/hooks/use-assessment-paper';
import type { Assignment } from '@/services/assessment-paper.service';
import type { TaskDetail } from '@/services/post-assessment.service';
import { reopenRange, vietnamDay } from '../lib/paper';
import { addDays, errorText, formatDay, isRealDay, REASON_MIN, reasonReady, todayInVietnam } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { BlockKinds } from './blocks';
import { DateField } from './DateField';
import { Pill } from './parts';

/**
 * The paper in one line and what still keeps it from being handed out. The main action ("Soạn bài", "Soạn tiếp") belongs to
 * "Việc tiếp theo", so this card only links to the paper itself and stays away while there is none to show.
 */
export function PaperCard({ detail }: { detail: TaskDetail }) {
  const { paper, task } = detail;
  if (!paper) {
    if (detail.canAssign) return null;
    return (
      <section className="pas-card" aria-labelledby="pas-paper-title">
        <h2 id="pas-paper-title">Bài đánh giá</h2>
        <p className="pas-muted pas-flat">Chưa có bài.</p>
      </section>
    );
  }
  return (
    <section className="pas-card" aria-labelledby="pas-paper-title">
      <div className="pas-card__head">
        <h2 id="pas-paper-title">Bài đánh giá</h2>
        <Link className="pas-btn pas-btn--ghost pas-btn--small" to={POST_ASSESSMENT_PATHS.paper(task.id)}>
          {paper.locked || !detail.canAssign ? 'Xem bài' : 'Sửa bài'}
        </Link>
      </div>
      <div className="pas-paperline">
        <BlockKinds kinds={paper.sectionKinds} />
        <div>
          <b>{paper.title}</b>
          <span className="pas-muted">{paper.sectionKinds.length} khối</span>
        </div>
        {paper.locked ? <Pill tone="neutral"><Lock size={12} aria-hidden="true" />Đã giao</Pill>
          : paper.problemCount > 0 ? <Pill tone="warn">Còn thiếu {paper.problemCount} mục</Pill> : <Pill tone="ok">Đủ để giao</Pill>}
      </div>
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

export function ReopenDialog({ taskId, assignment, reviewDueAt, onClose }: { taskId: string; assignment: Assignment; reviewDueAt: string; onClose: () => void }) {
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
            <DateField id="pas-until" min={range.min} max={range.max} value={until} invalid={bad} onChange={setUntil} />
            <small>Từ {formatDay(range.min)} đến {formatDay(range.max)}</small>
          </div>
          <Reason value={reason} onChange={setReason} />
      </div>
    </Modal>
  );
}

export function CancelDialog({ taskId, assignment, onClose }: { taskId: string; assignment: Assignment; onClose: () => void }) {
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
