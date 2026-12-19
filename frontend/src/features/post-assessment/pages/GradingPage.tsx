import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Check, CircleAlert, Lock, MessageSquareText, Sparkles, Undo2 } from 'lucide-react';
import { Modal } from '@/components/shared';
import { PageLoading } from '@/components/shared/LoadingState';
import { useCurrentUser } from '@/hooks/use-current-user';
import {
  useAiReview,
  useApproveEvaluation,
  useCompleteEvaluation,
  useGradingSheet,
  useReturnEvaluation,
  useSaveEvaluation,
} from '@/hooks/use-assessment-grading';
import type { GradingSheet } from '@/services/assessment-grading.service';
import type { PaperSection, Verdict } from '@/services/assessment-paper.service';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import { AnswerContent, BlockCard, QuestionKey } from '../components/blocks';
import { LoadError, Pill } from '../components/parts';
import {
  choiceTally,
  EVALUATION_STATUS,
  formProblems,
  formFromSheet,
  GRADING_LIMITS,
  inputOf,
  missingToComplete,
  sameForm,
  VERDICT_LABEL,
  type GradingForm,
} from '../lib/grading';
import { errorCode, errorText, formatDay, REASON_MIN, reasonReady } from '../lib/post-assessment';
import { deskOf, gradingPath, taskHome, type Desk } from '../lib/paths';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-grading.css';

/**
 * SHR-09 / MT-09 "Chấm bài": what one person handed in, block by block, and the grade on the right (spec §22): Đạt / Chưa
 * đạt and a comment for the employee, with the AI's reading of the paper as a suggestion. Whoever runs the task grades and
 * finishes; R&D or a mentor chosen to grade sends the grade for approval, and the person who runs the task approves it or
 * sends it back.
 */
export function GradingPage() {
  const { assignmentId } = useParams();
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  const { data, isLoading, isError, error } = useGradingSheet(assignmentId);
  if (isLoading) return <PageLoading label="Đang tải bài cần chấm" variant="detail" />;
  const back = data ? taskHome(desk, data.campaignId, data.taskId) : taskHome(desk, undefined, '');
  return (
    <div className="po-owner pas-page pas-gradepage" style={PULSE_TOKENS}>
      <Link className="pas-back" to={back}>
        <ArrowLeft size={15} aria-hidden="true" />
        {data ? `${data.taskTitle} · ${data.campaignName}` : desk === 'RND' || desk === 'MENTOR' ? 'Hỗ trợ đánh giá' : 'Đánh giá sau học'}
      </Link>
      {isError || !data
        ? <LoadError error={error} fallback="Không tìm thấy bài cần chấm." />
        // A new revision (saved elsewhere, approved, sent back) starts the form again from what the server has.
        : <Desk key={`${data.person.assignmentId}:${data.evaluation?.revision ?? 0}:${data.evaluation?.status ?? ''}`} sheet={data} desk={desk} />}
    </div>
  );
}

type Mode = 'grade' | 'approve' | 'read';

function Desk({ sheet, desk }: { sheet: GradingSheet; desk: Desk }) {
  const navigate = useNavigate();
  const saved = useMemo(() => formFromSheet(sheet), [sheet]);
  const [form, setForm] = useState<GradingForm>(saved);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const dirty = !sameForm(form, saved);
  const mode: Mode = sheet.canGrade ? 'grade' : sheet.canApprove ? 'approve' : 'read';
  const save = useSaveEvaluation(sheet.person.assignmentId);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const go = (to: string) => (dirty && mode === 'grade' ? setLeaveTo(to) : navigate(to));
  const other = (id: string | null | undefined) => (id ? gradingPath(desk, sheet.taskId, id) : null);
  const previous = other(sheet.previousId);
  const next = other(sheet.nextId);
  const evaluation = sheet.evaluation;
  const state = evaluation?.publishedAt ? { label: 'Đã công bố', tone: 'ok' as const } : evaluation ? EVALUATION_STATUS[evaluation.status] : { label: 'Chưa chấm', tone: 'warn' as const };

  return (
    <>
      <header className="pas-head pas-gradehead">
        <div>
          <div className="pas-head__title">
            <h1>{sheet.person.fullName}</h1>
            <Pill tone={state.tone}>{state.label}</Pill>
          </div>
          <p>{[sheet.person.employeeCode, sheet.person.positionName, sheet.person.departmentName, sheet.person.submittedAt && `Nộp ${formatDay(sheet.person.submittedAt)}`].filter(Boolean).join(' · ')}</p>
          <p>{sheet.paperTitle} · chấm trước {formatDay(sheet.reviewDueAt)}</p>
        </div>
        <nav className="pas-actions" aria-label="Bài khác">
          {previous && <button type="button" className="pas-btn pas-btn--ghost" onClick={() => go(previous)}><ArrowLeft size={15} aria-hidden="true" />Người trước</button>}
          {next && <button type="button" className="pas-btn pas-btn--ghost" onClick={() => go(next)}>Người sau<ArrowRight size={15} aria-hidden="true" /></button>}
        </nav>
      </header>

      {evaluation?.returnNote && evaluation.status === 'DRAFT' && (
        <p className="pas-note pas-note--warn" role="status"><Undo2 size={15} aria-hidden="true" /><span><b>Được gửi lại để sửa:</b> {evaluation.returnNote}</span></p>
      )}
      {sheet.externalReviewerName && sheet.isHandler && mode !== 'approve' && !evaluation?.publishedAt && (
        <p className="pas-note" role="status"><MessageSquareText size={15} aria-hidden="true" />{sheet.externalReviewerName} chấm bài này giúp bạn. Bạn duyệt khi họ chấm xong.</p>
      )}

      <div className="pas-grade">
        <div className="pas-grade__blocks">
          {sheet.sections.map((section, index) => (
            <Block key={section.id} sheet={sheet} section={section} number={index + 1} />
          ))}
        </div>
        <aside className="pas-grade__side" aria-label="Phiếu chấm">
          <Sheet sheet={sheet} form={form} setForm={setForm} mode={mode} dirty={dirty} />
        </aside>
      </div>

      <Modal
        open={leaveTo !== null}
        onClose={() => setLeaveTo(null)}
        size="sm"
        title="Lưu phiếu chấm trước khi chuyển?"
        description="Bạn có kết luận hoặc nhận xét chưa lưu."
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" onClick={() => setLeaveTo(null)}>Ở lại</button>
            <button type="button" className="pas-btn pas-btn--ghost" onClick={() => { const to = leaveTo!; setLeaveTo(null); navigate(to); }}>Bỏ thay đổi</button>
            <button
              type="button"
              className="pas-btn pas-btn--primary"
              disabled={save.isPending || formProblems(form).length > 0}
              onClick={async () => {
                try {
                  await save.mutateAsync(inputOf(sheet, form));
                  const to = leaveTo!;
                  setLeaveTo(null);
                  navigate(to);
                } catch (error) {
                  toast.error(errorText(error, 'Chưa lưu được phiếu chấm.'));
                }
              }}
            >
              {save.isPending ? 'Đang lưu…' : 'Lưu rồi chuyển'}
            </button>
          </>
        )}
      >
        {formProblems(form).length > 0 && <p className="pas-error">Sửa trước: {formProblems(form).join('; ')}.</p>}
      </Modal>
    </>
  );
}

// ----- One block: what was handed in ----------------------------------------------------------------

function Block({ sheet, section, number }: { sheet: GradingSheet; section: PaperSection; number: number }) {
  const answer = sheet.answers.find((a) => a.sectionId === section.id);
  if (section.kind === 'MULTIPLE_CHOICE') {
    return (
      <BlockCard section={section} number={number} badge={<Pill tone="info">{answer?.correctCount ?? 0}/{answer?.questionCount ?? section.questions.length} câu đúng</Pill>}>
        <QuestionKey section={section} answer={answer} />
      </BlockCard>
    );
  }
  return (
    <BlockCard section={section} number={number}>
      <div className="pas-handin">
        <h3>Bài làm</h3>
        <AnswerContent section={section} text={answer?.text} files={answer?.files ?? []} />
      </div>
    </BlockCard>
  );
}

// ----- The AI's reading ------------------------------------------------------------------------------

/** A suggestion only: "Dùng nhận xét này" copies the text into the comment, the conclusion stays the grader's click. */
function AiPanel({ sheet, onUseComment }: { sheet: GradingSheet; onUseComment: (comment: string) => void }) {
  const ask = useAiReview(sheet.person.assignmentId);
  const review = sheet.aiReview;
  if (!sheet.aiAvailable && !review) return null;
  if (!review) {
    if (!sheet.aiConfigured) return <div className="pas-gradesheet__ai"><p className="pas-muted pas-ai-off">Chưa bật AI gợi ý.</p></div>;
    return (
      <div className="pas-gradesheet__ai">
        <button
          type="button"
          className="pas-btn pas-btn--ghost pas-ai-ask"
          disabled={ask.isPending}
          onClick={async () => {
            try {
              await ask.mutateAsync();
            } catch (error) {
              toast.error(errorCode(error) === 'AI_NOT_CONFIGURED' ? 'Chưa bật AI gợi ý.' : errorText(error, 'AI chưa trả lời được. Thử lại sau.'));
            }
          }}
        >
          <Sparkles size={15} aria-hidden="true" />{ask.isPending ? 'AI đang đọc bài…' : 'AI gợi ý kết quả'}
        </button>
      </div>
    );
  }
  return (
    <section className="pas-ai" aria-labelledby="pas-ai-title">
      <p className="pas-ai__head">
        <Sparkles size={14} aria-hidden="true" />
        <b id="pas-ai-title">AI gợi ý</b>
        <Pill tone={review.verdict === 'PASSED' ? 'ok' : 'bad'}>{VERDICT_LABEL[review.verdict]}</Pill>
      </p>
      <p className="pas-ai__summary">{review.comment}</p>
      {review.reasons.length > 0 && (
        <ul className="pas-ai__reasons">
          {review.reasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
      )}
      <div className="pas-ai__foot">
        <small>Chỉ để tham khảo · bạn quyết định</small>
        <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" onClick={() => onUseComment(review.comment)}>Dùng nhận xét này</button>
      </div>
    </section>
  );
}

// ----- The grade ------------------------------------------------------------------------------------

function Sheet({ sheet, form, setForm, mode, dirty }: {
  sheet: GradingSheet; form: GradingForm; setForm: (change: (form: GradingForm) => GradingForm) => void; mode: Mode; dirty: boolean;
}) {
  const editable = mode === 'grade';
  const missing = missingToComplete(form);
  const problems = formProblems(form);
  const tally = choiceTally(sheet);
  const save = useSaveEvaluation(sheet.person.assignmentId);
  const complete = useCompleteEvaluation(sheet.person.assignmentId);
  const busy = save.isPending || complete.isPending;
  const outside = !sheet.isHandler;
  // A finished grade is changed by finishing it again: a draft save would quietly take it back to "Đang chấm".
  const finished = sheet.evaluation?.status === 'FINAL';

  const run = async (finish: boolean) => {
    try {
      await (finish ? complete : save).mutateAsync(inputOf(sheet, form));
      toast.success(finish ? (outside ? 'Đã gửi phiếu chấm cho người phụ trách duyệt.' : finished ? 'Đã lưu kết quả.' : 'Đã chấm xong bài.') : 'Đã lưu bản nháp.');
    } catch (error) {
      toast.error(errorText(error, 'Chưa lưu được phiếu chấm.'));
    }
  };

  return (
    <div className="pas-card pas-gradesheet">
      {tally && <p className="pas-gradesheet__tally">Trắc nghiệm đúng <b>{tally.correct}/{tally.total}</b> câu</p>}
      {editable && <AiPanel sheet={sheet} onUseComment={(comment) => setForm((f) => ({ ...f, feedback: comment.slice(0, GRADING_LIMITS.feedback) }))} />}

      <section className="pas-gradesheet__part" aria-labelledby="pas-verdict-title">
        <h2 id="pas-verdict-title">Kết luận</h2>
        <div className="pas-seg pas-verdictseg" role="group" aria-label="Kết luận">
          {(['PASSED', 'FAILED'] as Verdict[]).map((v) => (
            <button key={v} type="button" aria-pressed={form.verdict === v} data-verdict={v} disabled={!editable} onClick={() => setForm((f) => ({ ...f, verdict: v }))}>
              {VERDICT_LABEL[v]}
            </button>
          ))}
        </div>
        <div className="pas-field">
          <label htmlFor="pas-feedback">Nhận xét gửi nhân viên</label>
          <textarea
            id="pas-feedback"
            className="pas-textarea pas-textarea--feedback"
            maxLength={GRADING_LIMITS.feedback}
            value={form.feedback}
            disabled={!editable}
            onChange={(e) => setForm((f) => ({ ...f, feedback: e.target.value }))}
          />
        </div>
      </section>

      {mode === 'grade' && (
        <div className="pas-gradesheet__foot">
          {problems.length > 0 && <p className="pas-error" role="alert"><CircleAlert size={14} aria-hidden="true" />{problems.join('; ')}.</p>}
          {problems.length === 0 && missing.length > 0 && <p className="pas-muted pas-gradesheet__missing">Còn thiếu: {missing.join(', ')}.</p>}
          <div className="pas-actions">
            {!finished && (
              <button type="button" className="pas-btn pas-btn--ghost" disabled={busy || problems.length > 0 || !dirty} onClick={() => void run(false)}>
                {save.isPending ? 'Đang lưu…' : dirty ? 'Lưu nháp' : 'Đã lưu'}
              </button>
            )}
            <button type="button" className="pas-btn pas-btn--primary" disabled={busy || problems.length > 0 || missing.length > 0 || (finished && !dirty)} onClick={() => void run(true)}>
              <Check size={15} aria-hidden="true" />
              {complete.isPending ? 'Đang gửi…' : outside ? 'Gửi duyệt' : finished ? (dirty ? 'Lưu thay đổi' : 'Đã chấm xong') : 'Hoàn tất chấm'}
            </button>
          </div>
        </div>
      )}
      {mode === 'approve' && <Approve sheet={sheet} />}
      {mode === 'read' && <ReadNote sheet={sheet} />}
    </div>
  );
}

function ReadNote({ sheet }: { sheet: GradingSheet }) {
  const e = sheet.evaluation;
  const text = e?.publishedAt
    ? `Đã công bố ngày ${formatDay(e.publishedAt)}.`
    : e?.status === 'FINAL'
      ? `${e.graderName ?? 'Người chấm'} đã chấm xong${e.approvedByName && e.approvedByName !== e.graderName ? `, ${e.approvedByName} duyệt` : ''}. Kết quả chờ công bố.`
      : e?.status === 'AWAITING_APPROVAL'
        ? 'Phiếu chấm đang chờ người phụ trách duyệt.'
        : sheet.externalReviewerName && sheet.isHandler
          ? `${sheet.externalReviewerName} đang chấm bài này.`
          : 'Bạn chỉ xem được phiếu chấm này.';
  return <p className="pas-lock"><Lock size={14} aria-hidden="true" />{text}</p>;
}

function Approve({ sheet }: { sheet: GradingSheet }) {
  const e = sheet.evaluation!;
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState('');
  const approve = useApproveEvaluation(sheet.person.assignmentId);
  const sendBack = useReturnEvaluation(sheet.person.assignmentId);
  return (
    <div className="pas-gradesheet__foot">
      <p className="pas-muted">{e.graderName ?? 'Người chấm'} chấm xong ngày {formatDay(e.evaluatedAt)}.</p>
      <div className="pas-actions">
        <button type="button" className="pas-btn pas-btn--ghost" disabled={approve.isPending} onClick={() => setReturning(true)}><Undo2 size={15} aria-hidden="true" />Gửi lại để sửa</button>
        <button
          type="button"
          className="pas-btn pas-btn--primary"
          disabled={approve.isPending}
          onClick={async () => {
            try {
              await approve.mutateAsync({ revision: e.revision });
              toast.success('Đã duyệt phiếu chấm.');
            } catch (error) {
              toast.error(errorText(error, 'Chưa duyệt được.'));
            }
          }}
        >
          <Check size={15} aria-hidden="true" />{approve.isPending ? 'Đang duyệt…' : 'Duyệt'}
        </button>
      </div>
      <Modal
        open={returning}
        onClose={() => !sendBack.isPending && setReturning(false)}
        size="sm"
        title="Gửi lại phiếu chấm"
        description={`${e.graderName ?? 'Người chấm'} nhận lại phiếu kèm lời nhắn của bạn.`}
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" disabled={sendBack.isPending} onClick={() => setReturning(false)}>Để sau</button>
            <button
              type="button"
              className="pas-btn pas-btn--primary"
              disabled={sendBack.isPending || !reasonReady(note)}
              onClick={async () => {
                try {
                  await sendBack.mutateAsync({ note: note.trim(), revision: e.revision });
                  toast.success('Đã gửi lại phiếu chấm.');
                  setReturning(false);
                } catch (error) {
                  toast.error(errorText(error, 'Chưa gửi lại được.'));
                }
              }}
            >
              {sendBack.isPending ? 'Đang gửi…' : 'Gửi lại'}
            </button>
          </>
        )}
      >
        <div className="pas-field">
          <label htmlFor="pas-return-note">Cần sửa gì (ít nhất {REASON_MIN} ký tự)</label>
          <textarea id="pas-return-note" className="pas-textarea" maxLength={1000} value={note} onChange={(ev) => setNote(ev.target.value)} />
        </div>
      </Modal>
    </div>
  );
}
