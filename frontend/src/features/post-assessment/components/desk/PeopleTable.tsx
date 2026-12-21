import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Clock3, Undo2 } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useAssignPaper } from '@/hooks/use-assessment-paper';
import { useCurrentUser } from '@/hooks/use-current-user';
import { personInitials } from '@/lib/utils';
import type { Assignment } from '@/services/assessment-paper.service';
import type { EligiblePerson, TaskDetail } from '@/services/post-assessment.service';
import { paperStateOf } from '../../lib/desk';
import { dueRange, isPending, reopenRange, vietnamDay } from '../../lib/paper';
import { errorText, formatDay, isRealDay, todayInVietnam } from '../../lib/post-assessment';
import { deskOf, gradingPath } from '../../lib/paths';
import { FLOW_COLUMNS, flowOf, type FlowColumn } from '../../lib/task-flow';
import { DateField } from '../DateField';
import { MoreMenu } from '../relay/MoreMenu';
import { CancelDialog, ReopenDialog } from '../TaskAssign';
import { StateTag } from './DeskParts';

type Filter = 'ALL' | FlowColumn;

const metaOf = (p: Pick<EligiblePerson, 'employeeCode' | 'departmentName' | 'positionName'>, withDepartment: boolean) =>
  (withDepartment ? [p.departmentName, p.positionName] : [p.positionName ?? p.employeeCode]).filter(Boolean).join(' · ');

const shortDay = (at: string) => formatDay(vietnamDay(at)).slice(0, 5);

/** The button on a paper's row: grade it, approve a helper's grade, or just read it. */
function openLabel(a: Assignment): { label: string; primary: boolean } {
  if (a.status === 'SUBMITTED' && a.evaluationStatus === 'AWAITING_APPROVAL') return { label: 'Duyệt', primary: true };
  if (a.status === 'SUBMITTED' && !a.reviewerUserId && a.evaluationStatus !== 'FINAL') return { label: 'Chấm bài', primary: true };
  return { label: 'Xem bài', primary: false };
}

/**
 * OW-52 / MG-17 "Người làm bài": everyone of the task in one table — who, their paper in words, its due date, the one
 * action it needs (Chấm bài, Duyệt, Xem bài; Gia hạn / Thu hồi behind "⋯"). People without a paper are ticked (all by
 * default) and get it from the bar under the table, which stays there while papers can still be given. Filters by stage
 * with their counts; under 600 px of container each row becomes a small card.
 */
export function PeopleTable({ detail, reveal = false }: { detail: TaskDetail; reveal?: boolean }) {
  const { task, campaign } = detail;
  const flow = flowOf(detail);
  const today = todayInVietnam();
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  const withDepartment = task.kind === 'MANAGERS';
  const published = task.status === 'PUBLISHED';
  const running = detail.canManage && campaign.status === 'OPEN';
  const pickable = detail.canAssign && running && today <= vietnamDay(campaign.assignDueAt) && !published && task.status !== 'SKIPPED';
  const [filter, setFilter] = useState<Filter>('ALL');
  const [left, setLeft] = useState<string[]>([]);
  const [dialog, setDialog] = useState<{ kind: 'reopen' | 'cancel'; assignment: Assignment } | null>(null);
  const allBox = useRef<HTMLInputElement>(null);

  const picked = flow.waiting.filter((p) => !left.includes(p.employeeId));
  const toggle = (id: string) => setLeft((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const count: Record<Filter, number> = {
    ALL: flow.waiting.length + flow.working.length + flow.submitted.length + flow.graded.length,
    WAITING: flow.waiting.length, WORKING: flow.working.length, SUBMITTED: flow.submitted.length, GRADED: flow.graded.length,
  };
  const some = picked.length > 0 && picked.length < flow.waiting.length;
  useEffect(() => { if (allBox.current) allBox.current.indeterminate = some; }, [some]);

  const show = (column: FlowColumn) => filter === 'ALL' || filter === column;
  const cols = pickable ? 5 : 4;

  const personCell = (p: { fullName: string; employeeCode: string; departmentName: string; positionName?: string | null }, self = false, inputId?: string) => {
    const body = (
      <>
        <span className="pad-avatar" aria-hidden="true">{personInitials(p.fullName)}</span>
        <span className="pad-person__name"><b>{p.fullName}{self && ' (bạn)'}</b><small>{metaOf(p, withDepartment)}</small></span>
      </>
    );
    return <td className="pad-col-person"><div className="pad-person">{inputId ? <label htmlFor={inputId}>{body}</label> : body}</div></td>;
  };

  const assignmentRow = (a: Assignment, i: number) => {
    const state = paperStateOf(a);
    const range = reopenRange(a, campaign.reviewDueAt, today);
    const changeable = running && !a.isSelf && isPending(a.status) && !published;
    const opens = !a.isSelf && (a.status === 'SUBMITTED' || a.status === 'GRADED' || a.status === 'PASSED' || a.status === 'FAILED');
    const action = opens ? openLabel(a) : null;
    const turning = reveal && (a.status === 'PASSED' || a.status === 'FAILED');
    return (
      <tr key={a.id} className={turning ? 'is-reveal' : undefined} style={{ '--i': i } as CSSProperties}>
        {pickable && <td className="pad-col-check" />}
        {personCell(a, a.isSelf)}
        <td className="pad-col-state">
          <StateTag label={state.label} tone={state.tone} detail={a.reviewerName && a.status === 'SUBMITTED' ? `${a.reviewerName} chấm` : undefined} />
        </td>
        <td className="pad-col-due">{isPending(a.status) ? `Hạn ${shortDay(a.dueAt)}` : a.submittedAt ? `Nộp ${shortDay(a.submittedAt)}` : ''}</td>
        <td className="pad-col-act">
          {action && (
            <Link className={`pas-btn pas-btn--small ${action.primary ? 'pas-btn--primary' : 'pas-btn--ghost'}`} to={gradingPath(desk, task.id, a.id)} aria-label={`${action.label}: ${a.fullName}`}>
              {action.label}
            </Link>
          )}
          {changeable && (
            <MoreMenu label={`Thao tác với bài của ${a.fullName}`}>
              {range.min <= range.max && <button type="button" role="menuitem" onClick={() => setDialog({ kind: 'reopen', assignment: a })}><Clock3 size={14} aria-hidden="true" />Gia hạn</button>}
              <button type="button" role="menuitem" onClick={() => setDialog({ kind: 'cancel', assignment: a })}><Undo2 size={14} aria-hidden="true" />Thu hồi</button>
            </MoreMenu>
          )}
        </td>
      </tr>
    );
  };

  const rows = [
    ...(show('WAITING') ? flow.waiting.map((p) => {
      const id = `pad-pick-${p.employeeId}`;
      const on = pickable && !left.includes(p.employeeId);
      return (
        <tr key={p.employeeId} className={on ? 'is-picked' : undefined}>
          {pickable && (
            <td className="pad-col-check">
              <input id={id} type="checkbox" className="pad-check" checked={on} onChange={() => toggle(p.employeeId)} aria-label={`Chọn ${p.fullName}`} />
            </td>
          )}
          {personCell(p, false, pickable ? id : undefined)}
          <td className="pad-col-state"><StateTag label="Chưa có bài" tone="neutral" /></td>
          <td className="pad-col-due" />
          <td className="pad-col-act" />
        </tr>
      );
    }) : []),
    ...(show('WORKING') ? flow.working.map(assignmentRow) : []),
    ...(show('SUBMITTED') ? flow.submitted.map(assignmentRow) : []),
    ...(show('GRADED') ? flow.graded.map(assignmentRow) : []),
  ];

  return (
    <section className="pas-card pad-people" id="pas-flow" aria-labelledby="pas-flow-title">
      <div className="pas-card__head">
        <h2 id="pas-flow-title">Người làm bài</h2>
        <span className="pas-muted">{detail.eligible.length} người học xong đủ khóa của vị trí</span>
      </div>

      {count.ALL > 0 && (
        <div className="pad-filter" role="group" aria-label="Lọc người làm bài">
          <button type="button" aria-pressed={filter === 'ALL'} onClick={() => setFilter('ALL')}>Tất cả<span>{count.ALL}</span></button>
          {FLOW_COLUMNS.map((c) => (
            <button key={c.key} type="button" aria-pressed={filter === c.key} disabled={count[c.key] === 0 && filter !== c.key} onClick={() => setFilter(c.key)}>
              {published ? c.done : c.label}<span>{count[c.key]}</span>
            </button>
          ))}
        </div>
      )}

      {count.ALL === 0 ? (
        <p className="pad-people__empty">Chưa ai học xong đủ khóa của vị trí mình.</p>
      ) : (
        <table className="pad-table">
          <thead>
            <tr>
              {pickable && (
                <th className="pad-col-check">
                  {flow.waiting.length > 1 && show('WAITING') && (
                    <input
                      ref={allBox}
                      type="checkbox"
                      className="pad-check"
                      aria-label="Chọn tất cả người chưa có bài"
                      checked={picked.length === flow.waiting.length}
                      onChange={() => setLeft(picked.length === flow.waiting.length ? flow.waiting.map((p) => p.employeeId) : [])}
                    />
                  )}
                </th>
              )}
              <th>Người làm bài</th>
              <th>Tình trạng</th>
              <th>Hạn / ngày nộp</th>
              <th><span className="sr-only">Thao tác</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.length > 0 ? rows : (
              <tr><td colSpan={cols} className="pad-people__empty">Không có ai ở bước này.</td></tr>
            )}
          </tbody>
        </table>
      )}

      {pickable && flow.waiting.length > 0 && <AssignBar detail={detail} picked={picked} total={flow.waiting.length} onDone={() => setLeft([])} />}
      {!published && flow.graded.length > 0 && <p className="pad-people__note">Kết quả chưa công bố, nhân viên chưa thấy.</p>}

      {(detail.notCompletedCount > 0 || (!withDepartment && detail.headsElsewhereCount > 0)) && (
        <ul className="pas-tags" aria-label="Không có trong danh sách">
          {detail.notCompletedCount > 0 && <li>{detail.notCompletedCount} người chưa học xong đủ khóa</li>}
          {!withDepartment && detail.headsElsewhereCount > 0 && <li>{detail.headsElsewhereCount} trưởng phòng ở nhiệm vụ “Các trưởng phòng”</li>}
        </ul>
      )}
      {flow.cancelled.length > 0 && (
        <details className="pas-flow__off">
          <summary>{flow.cancelled.length} bài đã thu hồi</summary>
          <ul>{flow.cancelled.map((a) => <li key={a.id}><b>{a.fullName}</b>{a.cancelReason && `: ${a.cancelReason}`}</li>)}</ul>
        </details>
      )}
      {dialog?.kind === 'reopen' && <ReopenDialog taskId={task.id} assignment={dialog.assignment} reviewDueAt={campaign.reviewDueAt} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'cancel' && <CancelDialog taskId={task.id} assignment={dialog.assignment} onClose={() => setDialog(null)} />}
    </section>
  );
}

/** Under the table: how many are ticked, the due date, "Giao bài cho N người" (confirmed once). */
function AssignBar({ detail, picked, total, onDone }: { detail: TaskDetail; picked: EligiblePerson[]; total: number; onDone: () => void }) {
  const { campaign, task, paper } = detail;
  const range = dueRange(campaign.submitDueAt, todayInVietnam());
  const [due, setDue] = useState(range.max);
  const [confirming, setConfirming] = useState(false);
  const assign = useAssignPaper(task.id);
  const dueBad = !isRealDay(due) || due < range.min || due > range.max;
  const ready = Boolean(paper) && paper!.problemCount === 0;
  const submit = async () => {
    try {
      const { assignedCount } = await assign.mutateAsync({ employeeIds: picked.map((p) => p.employeeId), dueDate: due });
      setConfirming(false);
      onDone();
      toast.success(`Đã giao bài cho ${assignedCount} người.`);
    } catch (error) {
      setConfirming(false);
      toast.error(errorText(error, 'Chưa giao được bài.'));
    }
  };
  return (
    <div className="pad-assign">
      <p className="pad-assign__who"><b>Đã chọn {picked.length}/{total}</b> người chưa có bài</p>
      <div className="pas-field">
        <label htmlFor="pas-due">Hạn nộp</label>
        <DateField id="pas-due" min={range.min} max={range.max} value={due} invalid={dueBad} onChange={setDue} />
      </div>
      <button type="button" id="pas-assign-go" className="pas-btn pas-btn--primary" disabled={!ready || picked.length === 0 || dueBad} onClick={() => setConfirming(true)}>
        {picked.length > 0 ? `Giao bài cho ${picked.length} người` : 'Chọn người để giao'}
      </button>
      {dueBad && <p className="pad-assign__why">Chọn từ {formatDay(range.min)} đến {formatDay(range.max)}.</p>}
      {!ready && <p className="pad-assign__why">{paper ? `Bài còn thiếu ${paper.problemCount} mục.` : 'Cần soạn bài trước.'}</p>}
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
    </div>
  );
}
