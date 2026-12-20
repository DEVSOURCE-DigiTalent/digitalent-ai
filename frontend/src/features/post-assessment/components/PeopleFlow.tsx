import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Check, Clock3, Undo2 } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useAssignPaper } from '@/hooks/use-assessment-paper';
import { useCurrentUser } from '@/hooks/use-current-user';
import { personInitials } from '@/lib/utils';
import type { Assignment } from '@/services/assessment-paper.service';
import type { EligiblePerson, TaskDetail } from '@/services/post-assessment.service';
import { dueRange, isPending, reopenRange, vietnamDay } from '../lib/paper';
import { gradeState } from '../lib/grading';
import { errorText, formatDay, isRealDay, todayInVietnam } from '../lib/post-assessment';
import { deskOf, gradingPath } from '../lib/paths';
import { FLOW_COLUMNS, flowOf, type FlowColumn } from '../lib/task-flow';
import { DateField } from './DateField';
import { MoreMenu } from './relay/MoreMenu';
import { useFlip } from './relay/use-flip';
import { CancelDialog, ReopenDialog } from './TaskAssign';
import '../post-assessment-relay.css';

interface Props {
  detail: TaskDetail;
  /** Set right after "Công bố kết quả": the results turn over once (plan §5.4). */
  reveal?: boolean;
}

const metaOf = (p: Pick<EligiblePerson, 'employeeCode' | 'departmentName' | 'positionName'>, withDepartment: boolean) =>
  (withDepartment ? [p.departmentName, p.positionName] : [p.positionName ?? p.employeeCode]).filter(Boolean).join(' · ');

const shortDay = (at: string) => formatDay(vietnamDay(at)).slice(0, 5);

/**
 * The line under a name: what the column does not already say. Late or reopened papers carry their date; a paper handed
 * in its day, or who grades it; a grade its verdict ("chưa công bố" is said once under the column).
 */
function chipLine(a: Assignment): string {
  if (isPending(a.status)) {
    if (a.overdue) return `Quá hạn ${shortDay(a.dueAt)}`;
    if (a.reopened) return `Gia hạn đến ${shortDay(a.dueAt)}`;
    return a.status === 'IN_PROGRESS' ? 'Đã mở bài' : 'Chưa làm';
  }
  if (a.status === 'EXPIRED') return 'Không nộp';
  if (a.status === 'SUBMITTED') {
    if (a.evaluationStatus === 'AWAITING_APPROVAL' || a.evaluationStatus === 'DRAFT' || a.reviewerName) return gradeState(a)?.label ?? 'Đã nộp';
    return a.submittedAt ? `Nộp ${shortDay(a.submittedAt)}` : 'Đã nộp';
  }
  if (a.status === 'PASSED' || a.status === 'FAILED') return a.status === 'PASSED' ? 'Đạt' : 'Chưa đạt';
  return a.verdict === 'PASSED' ? 'Đạt' : 'Chưa đạt';
}

/**
 * OW-52 / MG-17 "Người làm bài" (plan §5.4): everyone of the task once, in four columns, Chưa có bài → Đang làm → Đã nộp →
 * Đã chấm. People without a paper are picked in their column and get it from the bar under it; handed out, they slide to
 * "Đang làm". A paper handed in opens the grading desk; one still being done has "Gia hạn" / "Thu hồi" in its menu.
 * Two by two from 560 px of container, side by side from 980 px; narrower, a row of buttons shows one column at a time.
 */
export function PeopleFlow({ detail, reveal = false }: Props) {
  const { task, campaign } = detail;
  const flow = flowOf(detail);
  const today = todayInVietnam();
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  const withDepartment = task.kind === 'MANAGERS';
  const published = task.status === 'PUBLISHED';
  const running = detail.canManage && campaign.status === 'OPEN';
  const pickable = detail.canAssign && running && today <= vietnamDay(campaign.assignDueAt) && !published && task.status !== 'SKIPPED';
  const [shown, setShown] = useState<FlowColumn>(flow.waiting.length > 0 && pickable ? 'WAITING' : flow.submitted.length > 0 ? 'SUBMITTED' : 'WORKING');
  const [left, setLeft] = useState<string[]>([]);
  const [dialog, setDialog] = useState<{ kind: 'reopen' | 'cancel'; assignment: Assignment } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const signature = [flow.waiting.map((p) => p.employeeId), flow.working.map((a) => a.employeeId), flow.submitted.map((a) => a.employeeId), flow.graded.map((a) => a.employeeId)]
    .map((ids) => ids.join(',')).join('|');
  useFlip(ref, signature, { duration: 360, max: 12, stagger: 30 });

  const picked = flow.waiting.filter((p) => !left.includes(p.employeeId));
  const toggle = (id: string) => setLeft((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const count: Record<FlowColumn, number> = {
    WAITING: flow.waiting.length, WORKING: flow.working.length, SUBMITTED: flow.submitted.length, GRADED: flow.graded.length,
  };

  const column = (key: FlowColumn, children: ReactNode, empty: string, foot?: ReactNode) => {
    const meta = FLOW_COLUMNS.find((c) => c.key === key)!;
    const title = published ? meta.done : meta.label;
    return (
      <section key={key} className="pas-flow__col" data-col={key} aria-labelledby={`pas-flow-${key}`}>
        <div className="pas-flow__head">
          <h3 id={`pas-flow-${key}`}>{title}</h3><span className="pas-flow__count">{count[key]}</span>
          {key === 'WAITING' && pickable && flow.waiting.length > 1 && (
            <button type="button" className="pas-linkbtn" onClick={() => setLeft(picked.length === flow.waiting.length ? flow.waiting.map((p) => p.employeeId) : [])}>
              {picked.length === flow.waiting.length ? 'Bỏ chọn' : 'Chọn tất cả'}
            </button>
          )}
        </div>
        {count[key] === 0 ? <p className="pas-flow__empty">{empty}</p> : <ul className="pas-flow__chips">{children}</ul>}
        {foot}
      </section>
    );
  };

  const assignmentChip = (a: Assignment, i: number) => {

    const line = chipLine(a);
    const range = reopenRange(a, campaign.reviewDueAt, today);
    const changeable = running && !a.isSelf && isPending(a.status) && !published;
    const opens = !a.isSelf && (a.status === 'SUBMITTED' || a.status === 'GRADED' || a.status === 'PASSED' || a.status === 'FAILED');
    const verdict = a.status === 'GRADED' ? (a.verdict === 'PASSED' ? ' is-verdict-pass' : ' is-verdict-fail') : '';
    const tone = a.status === 'PASSED' ? ' is-pass' : a.status === 'FAILED' ? ' is-fail' : a.overdue && isPending(a.status) ? ' is-late' : verdict;
    const turning = reveal && (a.status === 'PASSED' || a.status === 'FAILED') ? ' is-reveal' : '';
    const body = (
      <>
        <span className="pas-avatar pas-avatar--sm" aria-hidden="true">{personInitials(a.fullName)}</span>
        <span className="pas-pchip__name">
          {a.fullName}{a.isSelf && ' (bạn)'}
          <small>
            {a.reopened && isPending(a.status) && <Clock3 size={11} aria-label="Đã gia hạn" />}
            {(a.status === 'PASSED' || (a.status === 'GRADED' && a.verdict === 'PASSED')) && <Check size={11} aria-hidden="true" />}
            {line}
          </small>
        </span>
      </>
    );
    return (
      <li key={a.id} data-flip={a.employeeId} className={`pas-pchip${tone}${turning}`} style={{ '--i': i } as CSSProperties}>
        {opens ? <Link className="pas-pchip__main" to={gradingPath(desk, task.id, a.id)} aria-label={`${a.fullName}: ${line}, mở bài`}>{body}</Link> : <span className="pas-pchip__main">{body}</span>}
        {changeable && (
          <MoreMenu label={`Thao tác với bài của ${a.fullName}`}>
            {range.min <= range.max && <button type="button" role="menuitem" onClick={() => setDialog({ kind: 'reopen', assignment: a })}><Clock3 size={14} aria-hidden="true" />Gia hạn</button>}
            <button type="button" role="menuitem" onClick={() => setDialog({ kind: 'cancel', assignment: a })}><Undo2 size={14} aria-hidden="true" />Thu hồi</button>
          </MoreMenu>
        )}
      </li>
    );
  };

  return (
    <section className="pas-card pas-flow" id="pas-flow" aria-labelledby="pas-flow-title" data-shown={shown}>
      <div className="pas-card__head">
        <h2 id="pas-flow-title">Người làm bài</h2>
        <span className="pas-muted">{detail.eligible.length} người học xong đủ khóa của vị trí</span>
      </div>
      <div className="pas-flow__switch" role="group" aria-label="Xem cột">
        {FLOW_COLUMNS.map((c) => (
          <button key={c.key} type="button" aria-pressed={shown === c.key} onClick={() => setShown(c.key)}>
            {published ? c.done : c.label}<span>{count[c.key]}</span>
          </button>
        ))}
      </div>
      <div className="pas-flow__grid" ref={ref}>
        {column('WAITING', flow.waiting.map((p) => (
          <li key={p.employeeId} data-flip={p.employeeId} className={`pas-pchip${pickable && !left.includes(p.employeeId) ? ' is-on' : ''}`}>
            {pickable ? (
              <button type="button" className="pas-pchip__main" aria-pressed={!left.includes(p.employeeId)} onClick={() => toggle(p.employeeId)}>
                <span className="pas-pchip__tick" aria-hidden="true"><Check size={12} /></span>
                <span className="pas-pchip__name">{p.fullName}<small>{metaOf(p, withDepartment)}</small></span>
              </button>
            ) : (
              <span className="pas-pchip__main">
                <span className="pas-avatar pas-avatar--sm" aria-hidden="true">{personInitials(p.fullName)}</span>
                <span className="pas-pchip__name">{p.fullName}<small>{metaOf(p, withDepartment)}</small></span>
              </span>
            )}
          </li>
        )), detail.eligible.length === 0 ? 'Chưa ai học xong đủ khóa' : 'Ai cũng đã có bài',
        pickable && flow.waiting.length > 0 ? <AssignBar detail={detail} picked={picked} onDone={() => setLeft([])} /> : undefined)}
        {column('WORKING', flow.working.map(assignmentChip), published ? 'Ai cũng đã nộp' : 'Chưa ai đang làm')}
        {column('SUBMITTED', flow.submitted.map(assignmentChip), 'Chưa có bài chờ chấm')}
        {column('GRADED', flow.graded.map(assignmentChip), 'Chưa chấm bài nào',
          !published && flow.graded.length > 0 ? <p className="pas-flow__foot">Chưa công bố, nhân viên chưa thấy kết quả.</p> : undefined)}
      </div>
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

/** Under "Chưa có bài": the due date and "Giao bài cho N người", confirmed once. */
function AssignBar({ detail, picked, onDone }: { detail: TaskDetail; picked: EligiblePerson[]; onDone: () => void }) {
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
    <div className="pas-flow__bar">
      <div className="pas-field">
        <label htmlFor="pas-due">Hạn nộp</label>
        <DateField id="pas-due" min={range.min} max={range.max} value={due} invalid={dueBad} onChange={setDue} />
      </div>
      {dueBad && <p className="pas-inline-error">Chọn từ {formatDay(range.min)} đến {formatDay(range.max)}.</p>}
      {!ready && <p className="pas-flow__why">{paper ? `Bài còn thiếu ${paper.problemCount} mục.` : 'Cần soạn bài trước.'}</p>}
      <button type="button" id="pas-assign-go" className="pas-btn pas-btn--primary" disabled={!ready || picked.length === 0 || dueBad} onClick={() => setConfirming(true)}>
        {picked.length > 0 ? `Giao bài cho ${picked.length} người` : 'Chọn người để giao'}
      </button>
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
