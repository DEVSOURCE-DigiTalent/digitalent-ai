import { useId, useState } from 'react';
import { toast } from 'sonner';
import { CircleAlert, Megaphone, Send, Users } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useCreateSupportRequest, usePublishTask, useSetReviewer, useSkipTask, useSupportRequests } from '@/hooks/use-assessment-grading';
import type { SupportRequest, SupportTarget } from '@/services/assessment-grading.service';
import type { TaskDetail } from '@/services/post-assessment.service';
import { NoteDialog, SupportActions, SupportCard } from './support';
import {
  activeGraders,
  gradingProgress,
  isLiveSupport,
  liveSupportTo,
  publishBlockerLines,
  SUPPORT_MESSAGE_MIN,
  SUPPORT_TARGET_LABEL,
  supportFormProblem,
} from '../lib/grading';
import { errorText, formatDay } from '../lib/post-assessment';
import type { Desk } from '../lib/paths';

/**
 * "Chấm & công bố" on OW-52 / MG-17 (spec §8 R20): how many papers are handed in, graded and approved, what still stops the
 * publication, and the one button that sends every result at once. A task with nobody to assess can be closed instead.
 */
export function ResultsCard({ detail }: { detail: TaskDetail }) {
  const { task, assignments } = detail;
  const progress = gradingProgress(assignments);
  const publish = usePublishTask();
  const [confirming, setConfirming] = useState(false);
  const blockers = publishBlockerLines(detail.publishBlockers);
  const published = task.status === 'PUBLISHED';
  if (!published && progress.total === 0) return null;

  const submit = async () => {
    try {
      const result = await publish.mutateAsync(task.id);
      setConfirming(false);
      const parts = [`${result.passed} đạt`, `${result.failed} chưa đạt`, result.expired > 0 && `${result.expired} không nộp`].filter(Boolean).join(', ');
      toast.success(`Đã công bố kết quả: ${parts}.${result.campaignClosed ? ' Đợt đánh giá đã khép lại.' : ''}`);
    } catch (error) {
      setConfirming(false);
      toast.error(errorText(error, 'Chưa công bố được kết quả.'));
    }
  };

  return (
    <section className="pas-card pas-results" aria-labelledby="pas-results-title">
      <div className="pas-card__head">
        <h2 id="pas-results-title">Chấm & công bố</h2>
        {detail.canManage && !published && (
          <button type="button" className="pas-btn pas-btn--primary" disabled={!detail.canPublish || publish.isPending} onClick={() => setConfirming(true)}>
            <Megaphone size={15} aria-hidden="true" />Công bố kết quả
          </button>
        )}
      </div>
      <dl className="pas-results__counts">
        <div><dt>Đã nộp</dt><dd><b>{progress.submitted}</b>/{progress.total}</dd></div>
        <div><dt>Đã chấm xong</dt><dd><b>{progress.graded}</b>/{progress.submitted}</dd></div>
        {progress.awaitingApproval > 0 && <div className="is-warn"><dt>Chờ bạn duyệt</dt><dd><b>{progress.awaitingApproval}</b></dd></div>}
        {progress.stillOpen > 0 && <div><dt>Còn trong hạn nộp</dt><dd><b>{progress.stillOpen}</b></dd></div>}
      </dl>
      {published ? (
        <p className="pas-note pas-note--ok" role="status">Đã công bố ngày {formatDay(task.publishedAt)}. Nhân viên đã xem được điểm, kết luận và nhận xét.</p>
      ) : detail.canManage && blockers.length > 0 ? (
        <p className="pas-results__blockers"><CircleAlert size={14} aria-hidden="true" />Chưa công bố được: {blockers.join(', ')}.</p>
      ) : detail.canManage && detail.canPublish ? (
        <p className="pas-muted pas-flat">Mọi bài đã chấm xong. Công bố để nhân viên xem kết quả.</p>
      ) : null}
      <Modal
        open={confirming}
        onClose={() => !publish.isPending && setConfirming(false)}
        size="sm"
        title="Công bố kết quả?"
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" disabled={publish.isPending} onClick={() => setConfirming(false)}>Để sau</button>
            <button type="button" className="pas-btn pas-btn--primary" disabled={publish.isPending} onClick={() => void submit()}>{publish.isPending ? 'Đang công bố…' : 'Công bố'}</button>
          </>
        )}
      >
        <p className="pas-flat">
          {progress.graded} người nhận điểm, kết luận và nhận xét ngay.
          {progress.total > progress.submitted && ` ${progress.total - progress.submitted} người không nộp sẽ được ghi là không nộp.`}
          {' '}Sau khi công bố không sửa điểm được nữa.
        </p>
      </Modal>
    </section>
  );
}

/** "Không giao bài" for a task with nobody to assess (or a head who decides not to): closes it with a reason. */
export function SkipButton({ detail }: { detail: TaskDetail }) {
  const skip = useSkipTask();
  const [open, setOpen] = useState(false);
  if (!detail.canSkip) return null;
  return (
    <>
      <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" onClick={() => setOpen(true)}>Không giao bài</button>
      {open && (
        <NoteDialog
          title="Đóng nhiệm vụ mà không giao bài?"
          description="Nhiệm vụ được ghi là “Không giao”, không ai trong nhóm này được đánh giá ở đợt này."
          label="Lý do"
          confirmLabel="Không giao bài"
          required
          danger
          busy={skip.isPending}
          onConfirm={async (reason) => {
            try {
              await skip.mutateAsync({ taskId: detail.task.id, reason });
              toast.success('Đã đóng nhiệm vụ.');
              setOpen(false);
            } catch (error) {
              toast.error(errorText(error, 'Chưa đóng được nhiệm vụ.'));
            }
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * "Nhờ hỗ trợ" (spec §6.5, G5): ask the company's R&D (when it is in charge) or a DigiTalent mentor to write the paper,
 * grade it, or both; follow the request; once a helper took the grading, give them the papers still to grade.
 */
export function SupportPanel({ detail, desk }: { detail: TaskDetail; desk: Desk }) {
  const { task, campaign } = detail;
  const requests = useSupportRequests(task.id, detail.canManage);
  const [asking, setAsking] = useState(false);
  if (!detail.canManage) return null;
  const list = requests.data ?? [];
  const running = campaign.status === 'OPEN' && (task.status === 'OPEN' || task.status === 'ASSIGNED');
  const targets: SupportTarget[] = [...(detail.researchAvailable ? (['RND'] as const) : []), 'MENTOR'];
  const free = targets.filter((t) => !liveSupportTo(list, t));
  const live = list.filter((r) => isLiveSupport(r.status));
  const closed = list.filter((r) => !isLiveSupport(r.status));
  if (!running && list.length === 0) return null;

  return (
    <section className="pas-card" aria-labelledby="pas-support-title">
      <div className="pas-card__head">
        <h2 id="pas-support-title">Nhờ hỗ trợ</h2>
        {running && free.length > 0 && (
          <button type="button" className="pas-btn pas-btn--ghost" onClick={() => setAsking(true)}><Send size={15} aria-hidden="true" />Gửi yêu cầu</button>
        )}
      </div>
      {list.length === 0 && (
        <p className="pas-muted pas-flat">
          Cần người soạn đề hay chấm bài? Gửi yêu cầu tới {detail.researchAvailable ? 'R&D của công ty hoặc ' : ''}mentor DigiTalent.
        </p>
      )}
      {live.map((r) => (
        <SupportCard key={r.id} request={r} showTask={false}>
          <SupportActions request={r} desk={desk} />
        </SupportCard>
      ))}
      <ReviewerChoice detail={detail} requests={list} />
      {closed.length > 0 && (
        <details className="pas-desk__closed">
          <summary>Yêu cầu đã kết thúc ({closed.length})</summary>
          <div className="pas-support-grid">{closed.map((r) => <SupportCard key={r.id} request={r} showTask={false} />)}</div>
        </details>
      )}
      {asking && <AskDialog detail={detail} targets={free} onClose={() => setAsking(false)} />}
    </section>
  );
}

/** Give the papers still to grade to a helper who took the grading, or take them back (R11: never one's own paper). */
function ReviewerChoice({ detail, requests }: { detail: TaskDetail; requests: SupportRequest[] }) {
  const setReviewer = useSetReviewer();
  const graders = activeGraders(requests);
  if (graders.length === 0 || detail.task.status === 'PUBLISHED') return null;
  const movable = detail.assignments.filter((a) => a.status === 'SUBMITTED' && a.evaluationStatus !== 'AWAITING_APPROVAL' && !a.isSelf);
  const run = async (reviewerUserId: string | null, name: string | null) => {
    try {
      const list = await setReviewer.mutateAsync({ taskId: detail.task.id, reviewerUserId });
      const count = list.filter((a) => (reviewerUserId ? a.reviewerUserId === reviewerUserId : !a.reviewerUserId) && a.status === 'SUBMITTED').length;
      toast.success(reviewerUserId ? `Đã giao ${count} bài cho ${name}.` : 'Bạn chấm lại các bài chưa chấm xong.');
    } catch (error) {
      toast.error(errorText(error, 'Chưa đổi được người chấm.'));
    }
  };
  return (
    <div className="pas-reviewer">
      <Users size={16} aria-hidden="true" />
      <div>
        {graders.map((g) => {
          const given = detail.assignments.filter((a) => a.reviewerUserId === g.userId && a.status !== 'CANCELLED').length;
          return (
            <p key={g.userId}>
              <b>{g.name}</b> ({SUPPORT_TARGET_LABEL[g.target]}) đã nhận chấm bài{given > 0 ? ` · đang giữ ${given} bài` : ''}.
              {' '}
              <button type="button" className="pas-textbtn" disabled={setReviewer.isPending || movable.length === 0} onClick={() => void run(g.userId, g.name)}>
                {movable.length > 0 ? `Giao ${movable.length} bài chưa chấm` : 'Chưa có bài nộp để giao'}
              </button>
              {given > 0 && (
                <>
                  {' · '}
                  <button type="button" className="pas-textbtn" disabled={setReviewer.isPending} onClick={() => void run(null, null)}>Tự chấm lại</button>
                </>
              )}
            </p>
          );
        })}
      </div>
    </div>
  );
}

function AskDialog({ detail, targets, onClose }: { detail: TaskDetail; targets: SupportTarget[]; onClose: () => void }) {
  const id = useId();
  const create = useCreateSupportRequest();
  const locked = Boolean(detail.paper?.locked);
  const [target, setTarget] = useState<SupportTarget | null>(targets.length === 1 ? targets[0] : null);
  const [wantsCompose, setCompose] = useState(!locked && !detail.paper);
  const [wantsGrading, setGrading] = useState(locked || Boolean(detail.paper));
  const [message, setMessage] = useState('');
  const [tried, setTried] = useState(false);
  const problem = supportFormProblem({ target, wantsCompose, wantsGrading, message });
  const submit = async () => {
    setTried(true);
    if (problem) return;
    try {
      await create.mutateAsync({ taskId: detail.task.id, target: target!, wantsCompose, wantsGrading, message: message.trim() });
      toast.success(target === 'RND' ? 'Đã gửi yêu cầu tới R&D.' : 'Đã gửi yêu cầu tới DigiTalent. Bạn nhận thông báo khi mentor nhận việc.');
      onClose();
    } catch (error) {
      toast.error(errorText(error, 'Chưa gửi được yêu cầu.'));
    }
  };
  return (
    <Modal
      open
      onClose={() => !create.isPending && onClose()}
      size="md"
      title="Nhờ hỗ trợ"
      description={`${detail.task.title} · chấm trước ${formatDay(detail.campaign.reviewDueAt)}`}
      footer={(
        <>
          <button type="button" className="pas-btn pas-btn--ghost" disabled={create.isPending} onClick={onClose}>Để sau</button>
          <button type="button" className="pas-btn pas-btn--primary" disabled={create.isPending || (tried && Boolean(problem))} onClick={() => void submit()}>
            {create.isPending ? 'Đang gửi…' : 'Gửi yêu cầu'}
          </button>
        </>
      )}
    >
      <div className="pas-dialogform">
        <fieldset className="pas-field pas-fieldset">
          <legend>Gửi tới</legend>
          <div className="pas-seg" role="group" aria-label="Gửi tới">
            {targets.map((t) => (
              <button key={t} type="button" aria-pressed={target === t} onClick={() => setTarget(t)}>{SUPPORT_TARGET_LABEL[t]}</button>
            ))}
          </div>
          {target === 'MENTOR' && <small>DigiTalent chọn mentor. Mentor chỉ thấy bài và câu trả lời của người được giao cho họ chấm.</small>}
        </fieldset>
        <fieldset className="pas-field pas-fieldset">
          <legend>Cần giúp</legend>
          <label className={`pas-check${locked ? ' is-off' : ''}`}>
            <input type="checkbox" checked={wantsCompose && !locked} disabled={locked} onChange={(e) => setCompose(e.target.checked)} />
            <span>Soạn bài{locked && <small>Bài đã giao cho nhân viên nên không soạn lại được.</small>}</span>
          </label>
          <label className="pas-check">
            <input type="checkbox" checked={wantsGrading} onChange={(e) => setGrading(e.target.checked)} />
            <span>Chấm bài<small>Bạn vẫn duyệt từng phiếu chấm trước khi công bố.</small></span>
          </label>
        </fieldset>
        <div className="pas-field">
          <label htmlFor={id}>Lời nhắn (ít nhất {SUPPORT_MESSAGE_MIN} ký tự)</label>
          <textarea id={id} className="pas-textarea" maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Ví dụ: cần một bài tình huống về chăm sóc khách hàng qua điện thoại." />
        </div>
        {tried && problem && <p className="pas-error" role="alert"><CircleAlert size={14} aria-hidden="true" />{problem}</p>}
      </div>
    </Modal>
  );
}
