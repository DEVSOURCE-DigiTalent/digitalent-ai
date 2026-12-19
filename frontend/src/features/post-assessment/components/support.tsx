import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Building2, Check, ClipboardList, PenLine, Undo2, X } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useSupportAction } from '@/hooks/use-assessment-grading';
import type { SupportActionCode, SupportRequest } from '@/services/assessment-grading.service';
import { Pill } from './parts';
import { SUPPORT_STATUS, SUPPORT_TARGET_LABEL, supportWork } from '../lib/grading';
import { dueLabel, errorText, formatDay, REASON_MIN, reasonReady } from '../lib/post-assessment';
import { paperPath, type Desk } from '../lib/paths';

const NOTE_MAX = 1000;

/** A short dialog asking for a note: a reason when `required` (≥ 10 characters with words), else optional. */
export function NoteDialog({ title, description, label, confirmLabel, required, danger, busy, onConfirm, onClose }: {
  title: string; description?: string; label: string; confirmLabel: string; required: boolean; danger?: boolean; busy: boolean;
  onConfirm: (note: string) => void; onClose: () => void;
}) {
  const id = useId();
  const [note, setNote] = useState('');
  const ready = required ? reasonReady(note) : true;
  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      size="sm"
      title={title}
      description={description}
      footer={(
        <>
          <button type="button" className="pas-btn pas-btn--ghost" disabled={busy} onClick={onClose}>Để sau</button>
          <button type="button" className={`pas-btn ${danger ? 'pas-btn--danger' : 'pas-btn--primary'}`} disabled={busy || !ready} onClick={() => onConfirm(note.trim())}>
            {busy ? 'Đang gửi…' : confirmLabel}
          </button>
        </>
      )}
    >
      <div className="pas-field">
        <label htmlFor={id}>{label}{required ? ` (ít nhất ${REASON_MIN} ký tự)` : ' (không bắt buộc)'}</label>
        <textarea id={id} className="pas-textarea" maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

/** One support request: who asks what, by when, where it stands. `children` = the buttons for whoever looks at it. */
export function SupportCard({ request, showOrganization, showTask = true, children }: {
  request: SupportRequest; showOrganization?: boolean; showTask?: boolean; children?: ReactNode;
}) {
  const state = SUPPORT_STATUS[request.status];
  const live = request.status === 'OPEN' || request.status === 'ASSIGNED' || request.status === 'IN_PROGRESS';
  return (
    <article className={`pas-support${live ? '' : ' is-closed'}`}>
      <header className="pas-support__head">
        <div className="pas-support__title">
          {showOrganization && <span className="pas-support__org"><Building2 size={13} aria-hidden="true" />{request.organizationName}</span>}
          <h3>{supportWork(request)}{showTask ? ` · ${request.taskTitle}` : ''}</h3>
          <p>{[showTask && request.campaignName, `Gửi ${SUPPORT_TARGET_LABEL[request.target]}`, request.requestedByName && `bởi ${request.requestedByName}`, formatDay(request.createdAt)].filter(Boolean).join(' · ')}</p>
        </div>
        <Pill tone={state.tone}>{state.label}</Pill>
      </header>
      <blockquote className="pas-support__message">{request.message}</blockquote>
      <dl className="pas-support__facts">
        <div><dt>Hạn nộp bài</dt><dd>{formatDay(request.submitDueAt)}</dd></div>
        <div><dt>Hạn chấm</dt><dd>{formatDay(request.reviewDueAt)}{live && <small> · {dueLabel(request.reviewDueAt)}</small>}</dd></div>
        {request.handlerName && <div><dt>Người nhận</dt><dd>{request.handlerName}</dd></div>}
        {request.wantsGrading && request.papersToGrade > 0 && (
          <div><dt>Bài được nhờ chấm</dt><dd>{request.papersToGrade - request.papersLeft}/{request.papersToGrade} đã chấm</dd></div>
        )}
      </dl>
      {request.resolutionNote && <p className="pas-support__note"><b>{request.status === 'DONE' ? 'Ghi chú' : 'Lý do'}:</b> {request.resolutionNote}</p>}
      {children && <div className="pas-support__actions">{children}</div>}
    </article>
  );
}

type Dialog = Extract<SupportActionCode, 'CANCEL' | 'COMPLETE' | 'RETURN' | 'DECLINE'>;

const DIALOGS: Record<Dialog, { title: string; label: string; confirm: string; required: boolean; danger?: boolean; done: string; action: 'cancel' | 'complete' | 'return' | 'decline' }> = {
  CANCEL: { title: 'Hủy yêu cầu hỗ trợ?', label: 'Lý do', confirm: 'Hủy yêu cầu', required: false, danger: true, done: 'Đã hủy yêu cầu.', action: 'cancel' },
  COMPLETE: { title: 'Báo đã xong?', label: 'Ghi chú cho người phụ trách', confirm: 'Báo đã xong', required: false, done: 'Đã báo xong việc.', action: 'complete' },
  RETURN: { title: 'Trả lại yêu cầu?', label: 'Lý do trả lại', confirm: 'Trả lại', required: true, danger: true, done: 'Đã trả lại yêu cầu.', action: 'return' },
  DECLINE: { title: 'Từ chối yêu cầu?', label: 'Lý do từ chối', confirm: 'Từ chối', required: true, danger: true, done: 'Đã từ chối yêu cầu.', action: 'decline' },
};

/**
 * The buttons a request offers the caller (the server's `actions`): accept, the links to the work once accepted, finish,
 * send back, decline or cancel. `onGrade` opens the caller's grading list for that task.
 */
export function SupportActions({ request, desk, onGrade }: { request: SupportRequest; desk: Desk; onGrade?: (taskId: string) => void }) {
  const act = useSupportAction();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const has = (code: SupportActionCode) => request.actions.includes(code);
  const working = request.status === 'IN_PROGRESS' && has('COMPLETE');
  const run = async (action: 'accept' | 'cancel' | 'complete' | 'return' | 'decline', note: string | undefined, done: string) => {
    try {
      await act.mutateAsync({ id: request.id, action, note: note || undefined });
      toast.success(done);
      setDialog(null);
    } catch (error) {
      toast.error(errorText(error, 'Chưa cập nhật được yêu cầu.'));
    }
  };
  const current = dialog ? DIALOGS[dialog] : null;
  return (
    <>
      {has('ACCEPT') && (
        <button type="button" className="pas-btn pas-btn--primary pas-btn--small" disabled={act.isPending} onClick={() => void run('accept', undefined, 'Đã nhận yêu cầu.')}>
          <Check size={14} aria-hidden="true" />Nhận việc
        </button>
      )}
      {working && request.wantsCompose && (
        <Link className="pas-btn pas-btn--ghost pas-btn--small" to={paperPath(desk, request.taskId)}><PenLine size={14} aria-hidden="true" />Soạn bài</Link>
      )}
      {working && request.wantsGrading && onGrade && (
        <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" onClick={() => onGrade(request.taskId)}>
          <ClipboardList size={14} aria-hidden="true" />Bài cần chấm{request.papersLeft > 0 ? ` (${request.papersLeft})` : ''}
        </button>
      )}
      {has('COMPLETE') && (
        <button type="button" className="pas-btn pas-btn--primary pas-btn--small" disabled={act.isPending} onClick={() => setDialog('COMPLETE')}>
          <Check size={14} aria-hidden="true" />Báo đã xong
        </button>
      )}
      {has('DECLINE') && <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={act.isPending} onClick={() => setDialog('DECLINE')}><X size={14} aria-hidden="true" />Từ chối</button>}
      {has('RETURN') && <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={act.isPending} onClick={() => setDialog('RETURN')}><Undo2 size={14} aria-hidden="true" />Trả lại</button>}
      {has('CANCEL') && <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={act.isPending} onClick={() => setDialog('CANCEL')}>Hủy yêu cầu</button>}
      {current && (
        <NoteDialog
          title={current.title}
          description={dialog === 'COMPLETE' && request.wantsGrading ? 'Mọi bài bạn được nhờ chấm cần chấm xong trước.' : undefined}
          label={current.label}
          confirmLabel={current.confirm}
          required={current.required}
          danger={current.danger}
          busy={act.isPending}
          onConfirm={(note) => void run(current.action, note, current.done)}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
