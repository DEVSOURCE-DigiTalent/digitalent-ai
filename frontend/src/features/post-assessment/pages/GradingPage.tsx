import { useEffect, useId, useMemo, useState } from 'react';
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
import type { GradingAiReview, GradingSheet } from '@/services/assessment-grading.service';
import type { PaperSection, Verdict } from '@/services/assessment-paper.service';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import { AnswerContent, BlockCard, QuestionKey } from '../components/blocks';
import { LoadError, Pill } from '../components/parts';
import {
  EVALUATION_STATUS,
  formatPercent,
  formatScore,
  formProblems,
  formFromSheet,
  GRADING_LIMITS,
  inputOf,
  levelName,
  liveOverall,
  livePointsByCriterion,
  missingToComplete,
  pointsProblem,
  sameForm,
  suggestedDomainLevel,
  suggestedLevel,
  type GradingForm,
} from '../lib/grading';
import { formatPoints } from '../lib/paper';
import { errorCode, errorText, formatDay, REASON_MIN, reasonReady, shortCompetencyCode } from '../lib/post-assessment';
import { deskOf, gradingPath, taskHome, type Desk } from '../lib/paths';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-grading.css';

/**
 * SHR-09 / MT-09 "Chấm bài": what one person handed in, block by block, with the score lines to fill beside each block and
 * the grade on the right (spec §8 R18, §9). Whoever runs the task grades and finishes; R&D or a mentor chosen to grade
 * sends the grade for approval, and the person who runs the task approves it or sends it back.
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
            <Block key={section.id} sheet={sheet} section={section} number={index + 1} form={form} setForm={setForm} editable={mode === 'grade'} />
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
        description="Bạn có điểm hoặc nhận xét chưa lưu."
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" onClick={() => setLeaveTo(null)}>Ở lại</button>
            <button type="button" className="pas-btn pas-btn--ghost" onClick={() => { const to = leaveTo!; setLeaveTo(null); navigate(to); }}>Bỏ thay đổi</button>
            <button
              type="button"
              className="pas-btn pas-btn--primary"
              disabled={save.isPending || formProblems(sheet, form).length > 0}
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
        {formProblems(sheet, form).length > 0 && <p className="pas-error">Sửa trước: {formProblems(sheet, form).join('; ')}.</p>}
      </Modal>
    </>
  );
}

// ----- One block: the answer and its score lines ---------------------------------------------------

function Block({ sheet, section, number, form, setForm, editable }: {
  sheet: GradingSheet; section: PaperSection; number: number; form: GradingForm; setForm: (change: (form: GradingForm) => GradingForm) => void; editable: boolean;
}) {
  const answer = sheet.answers.find((a) => a.sectionId === section.id);
  if (section.kind === 'MULTIPLE_CHOICE') {
    return (
      <BlockCard section={section} number={number} badge={<Pill tone="info">Máy chấm · {formatPoints(answer?.autoPoints ?? 0)}/{formatPoints(section.points)} điểm</Pill>}>
        <QuestionKey section={section} answer={answer} />
      </BlockCard>
    );
  }
  const given = section.rubric.reduce((sum, item) => {
    const text = form.points[item.id] ?? '';
    return sum + (text.trim() && !pointsProblem(text, item.maxPoints) ? Number(text.replace(',', '.')) : 0);
  }, 0);
  const done = section.rubric.every((item) => (form.points[item.id] ?? '').trim() && !pointsProblem(form.points[item.id]!, item.maxPoints));
  return (
    <BlockCard
      section={section}
      number={number}
      badge={<Pill tone={done ? 'ok' : 'warn'}>{formatScore(given)}/{formatPoints(section.points)} điểm</Pill>}
    >
      <div className="pas-handin">
        <h3>Bài làm</h3>
        <AnswerContent section={section} text={answer?.text} files={answer?.files ?? []} />
      </div>
      <ScoreLines sheet={sheet} section={section} form={form} setForm={setForm} editable={editable} />
    </BlockCard>
  );
}

function ScoreLines({ sheet, section, form, setForm, editable }: {
  sheet: GradingSheet; section: PaperSection; form: GradingForm; setForm: (change: (form: GradingForm) => GradingForm) => void; editable: boolean;
}) {
  const headingId = useId();
  const [notesOpen, setNotesOpen] = useState<Record<string, boolean>>({});
  const review = sheet.aiReviews.find((r) => r.sectionId === section.id);
  const canAsk = editable && sheet.aiSectionIds.includes(section.id);
  const names = new Map(sheet.criteria.map((c) => [c.competencyId, `${shortCompetencyCode(c.competencyCode)} ${c.competencyName}`]));
  const setPoints = (id: string, text: string) => setForm((f) => ({ ...f, points: { ...f.points, [id]: text } }));
  const setNote = (id: string, text: string) => setForm((f) => ({ ...f, notes: { ...f.notes, [id]: text } }));
  return (
    <div className="pas-scorelines">
      <div className="pas-scorelines__head">
        <h3 id={headingId}>Chấm theo thang</h3>
        {canAsk && <AiButton sheet={sheet} section={section} />}
      </div>
      {review && <AiSuggestion review={review} section={section} editable={editable} onUse={(points) => setForm((f) => ({ ...f, points: { ...f.points, ...points } }))} />}
      <ul aria-labelledby={headingId}>
        {section.rubric.map((item) => {
          const text = form.points[item.id] ?? '';
          const problem = pointsProblem(text, item.maxPoints);
          const inputId = `pts-${item.id}`;
          const showNote = notesOpen[item.id] || Boolean(form.notes[item.id]);
          return (
            <li key={item.id} className="pas-scoreline">
              <div className="pas-scoreline__text">
                <label htmlFor={inputId}><b>{item.title}</b></label>
                {item.competencyId && names.get(item.competencyId) && <small>{names.get(item.competencyId)}</small>}
                {item.description && <span className="pas-sheet__text">{item.description}</span>}
              </div>
              <div className="pas-scoreline__points">
                <input
                  id={inputId}
                  className="pas-input pas-input--points"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="—"
                  value={text}
                  disabled={!editable}
                  aria-invalid={problem ? true : undefined}
                  aria-describedby={problem ? `${inputId}-err` : undefined}
                  onChange={(e) => setPoints(item.id, e.target.value)}
                />
                <span>/ {formatPoints(item.maxPoints)}</span>
              </div>
              {problem && <p id={`${inputId}-err`} className="pas-error pas-scoreline__error">{problem}</p>}
              {editable && !showNote && (
                <button type="button" className="pas-textbtn" onClick={() => setNotesOpen((o) => ({ ...o, [item.id]: true }))}>Thêm nhận xét</button>
              )}
              {showNote && (
                <textarea
                  className="pas-textarea pas-scoreline__note"
                  aria-label={`Nhận xét cho “${item.title}”`}
                  maxLength={GRADING_LIMITS.comment}
                  value={form.notes[item.id] ?? ''}
                  disabled={!editable}
                  onChange={(e) => setNote(item.id, e.target.value)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AiButton({ sheet, section }: { sheet: GradingSheet; section: PaperSection }) {
  const ask = useAiReview(sheet.person.assignmentId);
  if (!sheet.aiConfigured) return <span className="pas-muted pas-ai-off">Chưa bật AI gợi ý điểm</span>;
  return (
    <button
      type="button"
      className="pas-btn pas-btn--ghost pas-btn--small"
      disabled={ask.isPending}
      onClick={async () => {
        try {
          await ask.mutateAsync(section.id);
        } catch (error) {
          toast.error(errorCode(error) === 'AI_NOT_CONFIGURED' ? 'Chưa bật AI gợi ý điểm.' : errorText(error, 'AI chưa trả lời được. Thử lại sau.'));
        }
      }}
    >
      <Sparkles size={14} aria-hidden="true" />{ask.isPending ? 'AI đang đọc bài…' : 'Gợi ý điểm bằng AI'}
    </button>
  );
}

function AiSuggestion({ review, section, editable, onUse }: {
  review: GradingAiReview; section: PaperSection; editable: boolean; onUse: (points: Record<string, string>) => void;
}) {
  const titles = new Map(section.rubric.map((r) => [r.id, r]));
  const items = review.items.filter((i) => titles.has(i.rubricItemId));
  return (
    <div className="pas-ai">
      <p className="pas-ai__head"><Sparkles size={14} aria-hidden="true" /><b>AI gợi ý</b><span>chỉ để tham khảo, bạn quyết định điểm</span></p>
      {review.summary && <p className="pas-ai__summary">{review.summary}</p>}
      <ul>
        {items.map((item) => (
          <li key={item.rubricItemId}>
            <span>{titles.get(item.rubricItemId)!.title}</span>
            <b>{formatScore(item.points)}/{formatPoints(titles.get(item.rubricItemId)!.maxPoints)}</b>
            {item.reason && <small>{item.reason}</small>}
          </li>
        ))}
      </ul>
      {editable && items.length > 0 && (
        <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" onClick={() => onUse(Object.fromEntries(items.map((i) => [i.rubricItemId, formatScore(i.points)])))}>
          Dùng điểm AI gợi ý
        </button>
      )}
    </div>
  );
}

// ----- The grade ------------------------------------------------------------------------------------

const LEVEL_SHORT = ['Chưa đạt', 'Cơ bản', 'Trung cấp', 'Nâng cao'];

function LevelSwitch({ label, max, value, suggested, disabled, onChange }: {
  label: string; max: number; value: number | null | undefined; suggested?: number | null; disabled: boolean; onChange: (level: number) => void;
}) {
  return (
    <div className="pas-seg pas-seg--sm pas-levelseg" role="group" aria-label={label}>
      {Array.from({ length: max + 1 }, (_, level) => (
        <button
          key={level}
          type="button"
          aria-pressed={value === level}
          className={suggested === level && value !== level ? 'is-suggested' : undefined}
          title={suggested === level ? 'Mức gợi ý theo điểm' : undefined}
          disabled={disabled}
          onClick={() => onChange(level)}
        >
          {LEVEL_SHORT[level] ?? `Mức ${level}`}
        </button>
      ))}
    </div>
  );
}

function Sheet({ sheet, form, setForm, mode, dirty }: {
  sheet: GradingSheet; form: GradingForm; setForm: (change: (form: GradingForm) => GradingForm) => void; mode: Mode; dirty: boolean;
}) {
  const editable = mode === 'grade';
  const overall = liveOverall(sheet, form);
  const byCriterion = livePointsByCriterion(sheet, form);
  const missing = missingToComplete(sheet, form);
  const problems = formProblems(sheet, form);
  const reached = overall.percent >= sheet.passPercent;
  const save = useSaveEvaluation(sheet.person.assignmentId);
  const complete = useCompleteEvaluation(sheet.person.assignmentId);
  const busy = save.isPending || complete.isPending;
  const outside = !sheet.isHandler;

  const run = async (finish: boolean) => {
    try {
      await (finish ? complete : save).mutateAsync(inputOf(sheet, form));
      toast.success(finish ? (outside ? 'Đã gửi phiếu chấm cho người phụ trách duyệt.' : 'Đã chấm xong bài.') : 'Đã lưu bản nháp.');
    } catch (error) {
      toast.error(errorText(error, 'Chưa lưu được phiếu chấm.'));
    }
  };

  return (
    <div className="pas-card pas-gradesheet">
      <div className="pas-overall">
        <span className="pas-label">Điểm tổng</span>
        <strong className={reached ? 'is-ok' : 'is-warn'}>{formatPercent(overall.percent)}</strong>
        <span className="pas-muted">{formatScore(overall.earned)}/{formatPoints(overall.total)} điểm · đạt từ {sheet.passPercent}%</span>
        <span className="pas-overall__bar" aria-hidden="true">
          <span style={{ width: `${Math.min(100, overall.percent)}%` }} />
          <i style={{ left: `${sheet.passPercent}%` }} />
        </span>
        {sheet.autoPoints > 0 && <small className="pas-muted">Trắc nghiệm máy chấm {formatPoints(sheet.autoPoints)} điểm</small>}
      </div>

      <section className="pas-gradesheet__part" aria-labelledby="pas-crit-title">
        <h2 id="pas-crit-title">Tiêu chí</h2>
        <ul className="pas-critlist">
          {sheet.criteria.map((c) => {
            const live = byCriterion.get(c.competencyId);
            const percent = live?.percent ?? null;
            const suggestion = suggestedLevel(c.targetLevel, percent, sheet.passPercent);
            const value = form.levels[c.competencyId];
            return (
              <li key={c.competencyId}>
                <div className="pas-critlist__head">
                  <b>{shortCompetencyCode(c.competencyCode)} {c.competencyName}</b>
                  <small>Cần đạt {levelName(c.targetLevel)} · điểm {formatPercent(percent)}</small>
                </div>
                <LevelSwitch
                  label={`Mức đạt: ${c.competencyName}`}
                  max={c.targetLevel}
                  value={value}
                  suggested={suggestion}
                  disabled={!editable}
                  onChange={(level) => setForm((f) => ({ ...f, levels: { ...f.levels, [c.competencyId]: level } }))}
                />
                {editable && value == null && (
                  <button type="button" className="pas-textbtn" onClick={() => setForm((f) => ({ ...f, levels: { ...f.levels, [c.competencyId]: suggestion } }))}>
                    Dùng mức gợi ý: {levelName(suggestion)}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="pas-gradesheet__part" aria-labelledby="pas-dom-title">
        <h2 id="pas-dom-title">Mức theo lĩnh vực</h2>
        <ul className="pas-critlist">
          {sheet.domains.map((d) => {
            const suggestion = suggestedDomainLevel(sheet.criteria.filter((c) => c.categoryId === d.categoryId).map((c) => form.levels[c.competencyId]));
            const facts = [
              d.survey != null && `khảo sát ${levelName(d.survey)}`,
              d.afterCourse != null && `sau khóa ${levelName(d.afterCourse)}`,
              d.required != null && `cần ${levelName(d.required)}`,
            ].filter(Boolean).join(' · ');
            return (
              <li key={d.categoryId}>
                <div className="pas-critlist__head">
                  <b>{d.number}. {d.name}</b>
                  {facts && <small>{facts}</small>}
                </div>
                <LevelSwitch
                  label={`Mức lĩnh vực ${d.name}`}
                  max={d.maxLevel}
                  value={form.domains[d.categoryId]}
                  suggested={suggestion}
                  disabled={!editable}
                  onChange={(level) => setForm((f) => ({ ...f, domains: { ...f.domains, [d.categoryId]: level } }))}
                />
                {editable && form.domains[d.categoryId] == null && suggestion != null && (
                  <button type="button" className="pas-textbtn" onClick={() => setForm((f) => ({ ...f, domains: { ...f.domains, [d.categoryId]: suggestion } }))}>
                    Dùng mức thấp nhất của tiêu chí: {levelName(suggestion)}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="pas-gradesheet__part" aria-labelledby="pas-verdict-title">
        <h2 id="pas-verdict-title">Kết luận</h2>
        <div className="pas-seg pas-verdictseg" role="group" aria-label="Kết luận">
          {(['PASSED', 'FAILED'] as Verdict[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={form.verdict === v}
              disabled={!editable || (v === 'PASSED' && !reached)}
              title={v === 'PASSED' && !reached ? `Điểm tổng chưa tới ${sheet.passPercent}%` : undefined}
              onClick={() => setForm((f) => ({ ...f, verdict: v, countsAsEvidence: v === 'PASSED' ? f.countsAsEvidence : false }))}
            >
              {v === 'PASSED' ? 'Đạt' : 'Chưa đạt'}
            </button>
          ))}
        </div>
        <label className={`pas-check${form.verdict !== 'PASSED' ? ' is-off' : ''}`}>
          <input
            type="checkbox"
            checked={form.verdict === 'PASSED' && form.countsAsEvidence}
            disabled={!editable || form.verdict !== 'PASSED'}
            onChange={(e) => setForm((f) => ({ ...f, countsAsEvidence: e.target.checked }))}
          />
          <span>Ghi nhận làm minh chứng năng lực<small>Mức của tiêu chí đạt được xác nhận khi công bố.</small></span>
        </label>
        <div className="pas-field">
          <label htmlFor="pas-feedback">Nhận xét gửi nhân viên</label>
          <textarea
            id="pas-feedback"
            className="pas-textarea"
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
            <button type="button" className="pas-btn pas-btn--ghost" disabled={busy || problems.length > 0 || !dirty} onClick={() => void run(false)}>
              {save.isPending ? 'Đang lưu…' : dirty ? 'Lưu nháp' : 'Đã lưu'}
            </button>
            <button type="button" className="pas-btn pas-btn--primary" disabled={busy || problems.length > 0 || missing.length > 0} onClick={() => void run(true)}>
              <Check size={15} aria-hidden="true" />{complete.isPending ? 'Đang gửi…' : outside ? 'Gửi duyệt' : 'Hoàn tất chấm'}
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
  const [evidence, setEvidence] = useState(e.countsAsEvidence);
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState('');
  const approve = useApproveEvaluation(sheet.person.assignmentId);
  const sendBack = useReturnEvaluation(sheet.person.assignmentId);
  return (
    <div className="pas-gradesheet__foot">
      <p className="pas-muted">{e.graderName ?? 'Người chấm'} chấm xong ngày {formatDay(e.evaluatedAt)}. Xem lại điểm rồi duyệt.</p>
      {e.verdict === 'PASSED' && (
        <label className="pas-check">
          <input type="checkbox" checked={evidence} onChange={(ev) => setEvidence(ev.target.checked)} />
          <span>Ghi nhận làm minh chứng năng lực</span>
        </label>
      )}
      <div className="pas-actions">
        <button type="button" className="pas-btn pas-btn--ghost" disabled={approve.isPending} onClick={() => setReturning(true)}><Undo2 size={15} aria-hidden="true" />Gửi lại để sửa</button>
        <button
          type="button"
          className="pas-btn pas-btn--primary"
          disabled={approve.isPending}
          onClick={async () => {
            try {
              await approve.mutateAsync({ countsAsEvidence: e.verdict === 'PASSED' && evidence, revision: e.revision });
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
