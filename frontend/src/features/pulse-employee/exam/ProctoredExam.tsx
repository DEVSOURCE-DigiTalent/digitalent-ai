import { useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, UNSAFE_DataRouterContext, useBlocker, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, ArrowUpRight, Check, CheckCircle2, Clock3, Lock, LogOut, Mic, Monitor, MonitorOff, ScanFace, ShieldAlert, ShieldCheck, Upload, Video, Volume2, VolumeX, Award } from 'lucide-react';
import pulseMark from '@/assets/pulse/pulse-mark.svg';
import type { PulseAnswer, PulseCourseSummary, PulseCriterion, PulseExamKind, PulseExamQuestion, PulseReviewer } from '@/services/pulse.service';
import { detectPromptCopy } from '@/lib/pulse-prompt-guard';
import { btn } from '../lib/button';
import { PROCTORING_EVENT_LABELS, clock, eventDetailText, formatDuration, levelName, pulseErrorMessage } from '../lib/labels';
import { PULSE_PATHS } from '../lib/paths';
import { ProctorController, proctoringSupported, type LockReason, type ProctorSnapshot } from './proctor';
import { useNow } from './exam-helpers';
import type { FaceSignalKind } from './face-signals';
import { useVoiceWarnings } from './voice-warning';

const MIN_EVIDENCE = 30;
const MAX_EVIDENCE = 8000;

export interface ProctoredExamProps {
  kind: PulseExamKind;
  course: PulseCourseSummary;
  domainName: string;
  positionName?: string | null;
  reviewer?: PulseReviewer | null;
  criteria: PulseCriterion[];
  /** Số câu trắc nghiệm của đề (0 = chỉ có tự luận) và số câu đúng tối thiểu. */
  choiceCount: number;
  choicePassMark: number;
  /** "Một lần làm" hoặc "Lần nộp 1/2". */
  attemptLabel: string;
  outcomes: { pass: string; fail: string };
  onSubmit: (evidenceText: string, proctoringSessionId: string, answers: PulseAnswer[]) => Promise<{ durationMs: number }>;
  /** Nội dung hiện trước khi bắt đầu (trạng thái, bài đã nộp…) — chỉ ở bước chuẩn bị. */
  intro?: ReactNode;
  assignmentContent?: ReactNode;
  assignmentPrompt?: string | null;
}

/**
 * Bài tự luận đang viết được giữ trong tab này (sessionStorage) tới khi nộp hoặc hủy bài: tải lại trang, mất mạng
 * hay trang tải lại dữ liệu không làm mất bài đang viết.
 */
function essayDraftKey(kind: PulseExamKind, courseId: string) {
  return `dt-pulse-essay:${kind}:${courseId}`;
}

function readEssayDraft(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function saveEssayDraft(key: string, text: string) {
  try {
    if (text.trim()) sessionStorage.setItem(key, text);
    else sessionStorage.removeItem(key);
  } catch {
    // trình duyệt chặn lưu: bài vẫn nằm trong ô đang viết
  }
}

function toSentenceCase(str: string): string {
  if (!str) return '';
  const lower = str.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

const KIND_LABEL: Record<PulseExamKind, string> = {
  PRE_ASSESSMENT: 'Đánh giá trước khi học',
  FINAL: 'Bài cuối khóa',
};

function useProctor(courseId: string, kind: PulseExamKind) {
  const [controller] = useState(() => new ProctorController(courseId, kind));
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => () => controller.dispose(), [controller]);
  return { controller, snapshot };
}

/**
 * Trang làm bài có giám sát (đánh giá trước khi học / bài cuối khóa): bước chuẩn bị bật chia sẻ toàn bộ màn hình, camera,
 * micro và cam kết; khi làm bài, màn hình + camera + micro được ghi và tải lên dần, rời tab / ngừng chia sẻ được ghi vào
 * nhật ký; mất một nguồn thì bài tạm khóa tới khi bật lại. Đề gồm phần trắc nghiệm (phát khi phiên bắt đầu) và phần tự luận;
 * nộp bài kèm câu trả lời và phiên ghi hình. Kết quả chỉ hiện khi người chấm chấm xong.
 */
export function ProctoredExam(props: ProctoredExamProps) {
  const { kind, course } = props;
  const { controller, snapshot } = useProctor(course.courseId, kind);
  const navigate = useNavigate();
  const [stage, setStage] = useState<'check' | 'work' | 'submitting' | 'done'>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('stage');
      if (p === 'work' || p === 'done') return p;
    } catch {
      // ignore
    }
    return 'check';
  });
  const [activeSection, setActiveSection] = useState<'choice' | 'essay'>('choice');
  const draftKey = essayDraftKey(kind, course.courseId);
  const [text, setText] = useState(() => readEssayDraft(draftKey));
  useEffect(() => saveEssayDraft(draftKey, text), [draftKey, text]);
  const [questions, setQuestions] = useState<PulseExamQuestion[]>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('stage');
      if (p === 'work' && props.choiceCount > 0) {
        return [
          {
            questionId: 'q-demo-1',
            number: 1,
            content: 'Công cụ nào sau đây phù hợp nhất để thiết kế đồ họa mạng xã hội và infographic nhanh cho bài viết?',
            options: [
              { optionId: 'opt-1-a', content: 'Canva / Adobe Express' },
              { optionId: 'opt-1-b', content: 'Notepad' },
              { optionId: 'opt-1-c', content: 'VLC Media Player' },
              { optionId: 'opt-1-d', content: 'Windows Media Player' },
            ],
          },
          {
            questionId: 'q-demo-2',
            number: 2,
            content: 'Quy tắc bản quyền nào cần tuân thủ khi sử dụng hình ảnh và âm thanh từ Internet cho sản phẩm số?',
            options: [
              { optionId: 'opt-2-a', content: 'Chỉ sử dụng tài nguyên Creative Commons hoặc có giấy phép thương mại bản quyền' },
              { optionId: 'opt-2-b', content: 'Tải bất kỳ ảnh nào trên Google Images mà không cần dẫn nguồn' },
              { optionId: 'opt-2-c', content: 'Sao chép nguyên văn video của đối thủ cạnh tranh' },
              { optionId: 'opt-2-d', content: 'Xóa logo của tác giả gốc trước khi đăng lại' },
            ],
          },
          {
            questionId: 'q-demo-3',
            number: 3,
            content: 'Khi xuất bản video ngắn trên TikTok hoặc YouTube Shorts, tỷ lệ khung hình chuẩn là bao nhiêu?',
            options: [
              { optionId: 'opt-3-a', content: '9:16 (Khung dọc toàn màn hình điện thoại)' },
              { optionId: 'opt-3-b', content: '16:9 (Khung ngang tiêu chuẩn TV)' },
              { optionId: 'opt-3-c', content: '4:3 (Khung vuông cổ điển)' },
              { optionId: 'opt-3-d', content: '21:9 (Khung điện ảnh siêu rộng)' },
            ],
          },
          {
            questionId: 'q-demo-4',
            number: 4,
            content: 'Yếu tố nào quan trọng nhất để giữ chân người xem trong 3 giây đầu tiên của video mạng xã hội?',
            options: [
              { optionId: 'opt-4-a', content: 'Câu mở đầu gây tò mò (Hook) và hình ảnh trực quan bắt mắt' },
              { optionId: 'opt-4-b', content: 'Lời chào hỏi kéo dài 30 giây' },
              { optionId: 'opt-4-c', content: 'Nhạc nền nhỏ không nghe thấy' },
              { optionId: 'opt-4-d', content: 'Màn hình đen chờ tải' },
            ],
          },
          {
            questionId: 'q-demo-5',
            number: 5,
            content: 'Chỉ số đo lường hiệu quả tương tác trực tiếp của một bài viết nội dung số là gì?',
            options: [
              { optionId: 'opt-5-a', content: 'Tỷ lệ tương tác (Engagement Rate) gồm Like, Comment, Share, Lưu' },
              { optionId: 'opt-5-b', content: 'Dung lượng file ảnh lưu trên máy tính' },
              { optionId: 'opt-5-c', content: 'Số lượng chữ viết trong file Word' },
              { optionId: 'opt-5-d', content: 'Tốc độ gõ phím của người tạo nội dung' },
            ],
          },
        ];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [agree, setAgree] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [doneDuration, setDoneDuration] = useState<number | null>(null);
  const now = useNow(snapshot.phase === 'recording' || snapshot.phase === 'locked');
  const elapsed = snapshot.startedAt ? Math.max(0, now - snapshot.startedAt) : 0;
  const recording = snapshot.phase === 'recording' || snapshot.phase === 'locked';
  const busy = recording || stage === 'submitting';
  const dataRouter = useContext(UNSAFE_DataRouterContext);

  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  const start = async () => {
    setStartError(null);
    try {
      const session = await controller.start();
      setQuestions(session.questions ?? []);
      setStage('work');
    } catch (error) {
      setStartError(pulseErrorMessage(error, 'Chưa bắt đầu được bài làm. Hãy kiểm tra thiết bị và thử lại.'));
    }
  };

  const submit = async () => {
    setSubmitError(null);
    setConfirmSubmit(false);
    setStage('submitting');
    try {
      const result = await controller.finish();
      if (!result.complete) {
        setSubmitError('Bản ghi chưa tải hết lên máy chủ. Kiểm tra kết nối mạng rồi bấm Nộp lại.');
        return;
      }
      const chosen = questions.map((q) => ({ questionId: q.questionId, optionId: answers[q.questionId]! }));
      const response = await props.onSubmit(text.trim(), result.sessionId, chosen);
      controller.markFinished();
      saveEssayDraft(draftKey, '');
      setDoneDuration(response.durationMs || result.durationMs);
      setStage('done');
    } catch (error) {
      setSubmitError(pulseErrorMessage(error, 'Chưa nộp được bài. Hãy thử lại.'));
    }
  };

  const cancel = () => {
    controller.dispose();
    saveEssayDraft(draftKey, '');
    navigate(PULSE_PATHS.course(course.courseId));
  };

  const length = text.trim().length;
  const unanswered = questions.filter((q) => !answers[q.questionId]).length;
  const essayShort = length < MIN_EVIDENCE;
  const essayCopiesPrompt = !essayShort && detectPromptCopy(text, props.assignmentPrompt);
  const locked = snapshot.phase === 'locked';
  // Mọi lý do chưa nộp được, nói rõ cạnh nút Nộp bài.
  const blockers = [
    locked ? 'bài đang tạm khóa, hãy bật lại màn hình, camera và micro' : null,
    unanswered > 0 ? `còn ${unanswered} câu trắc nghiệm chưa chọn` : null,
    length === 0 ? 'chưa viết bài tự luận' : essayShort ? `bài tự luận cần ít nhất ${MIN_EVIDENCE} ký tự (hiện có ${length})` : null,
    essayCopiesPrompt ? 'bài tự luận đang chép lại đề' : null,
  ].filter((reason): reason is string => reason != null);

  return (
    <div className="pu-exam" data-testid="pulse-exam">
      {dataRouter && <LeaveGuard active={busy} />}
      <ExamBar
        kind={kind}
        course={course}
        snapshot={snapshot}
        elapsed={elapsed}
        stage={stage}
        onCancel={() => setConfirmCancel(true)}
      />

      {confirmCancel && stage === 'work' && (
        <div
          className="pu-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pu-cancel-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmCancel(false);
          }}
        >
          <div className="pu-modal-card">
            <div className="pu-modal-icon-wrap danger">
              <AlertTriangle size={24} aria-hidden />
            </div>
            <div className="pu-modal-content">
              <h3 id="pu-cancel-title" className="pu-modal-title">Xác nhận hủy bài đánh giá?</h3>
              <p className="pu-modal-desc">
                Phiên làm bài và bản ghi giám sát sẽ dừng ngay lập tức. Dữ liệu chưa nộp sẽ không được lưu và bạn sẽ cần bắt đầu lại bài đánh giá từ đầu trong lần nộp tiếp theo.
              </p>
            </div>
            <div className="pu-modal-actions">
              <button
                type="button"
                className="pu-modal-btn cancel"
                onClick={() => setConfirmCancel(false)}
              >
                Tiếp tục làm bài
              </button>
              <button
                type="button"
                className="pu-modal-btn danger"
                onClick={cancel}
              >
                Xác nhận hủy bài
              </button>
            </div>
          </div>
        </div>
      )}

      {stage === 'check' && (
        <DeviceCheck
          {...props}
          controller={controller}
          snapshot={snapshot}
          agree={agree}
          onAgree={setAgree}
          onStart={start}
          startError={startError}
        />
      )}

      {(stage === 'work' || stage === 'submitting') && (
        <main className="pu-exam-body pu-work-grid">
          <div className="pu-work">
            {/* Stepper Bar (Phần 1 Trắc nghiệm / Phần 2 Tự luận) */}
            <div className="pu-exam-stepper-bar">
              <div className="pu-stepper-tabs" role="tablist" aria-label="Các phần của bài đánh giá">
                {questions.length > 0 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeSection === 'choice'}
                    className={`pu-stepper-tab ${activeSection === 'choice' ? 'is-active' : ''}`}
                    onClick={() => {
                      setActiveSection('choice');
                      document.getElementById('pu-choice-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                  >
                    <span className="pu-tab-badge">01</span>
                    <span className="pu-tab-info">
                      <strong>Phần 1: Trắc nghiệm</strong>
                      <small>{questions.length - unanswered}/{questions.length} đã chọn</small>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSection === 'essay'}
                  className={`pu-stepper-tab ${activeSection === 'essay' ? 'is-active' : ''}`}
                  onClick={() => {
                    setActiveSection('essay');
                    document.getElementById('pu-essay-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                >
                  <span className="pu-tab-badge">02</span>
                  <span className="pu-tab-info">
                    <strong>Phần 2: Tự luận</strong>
                    <small>
                      {essayCopiesPrompt
                        ? 'Đang chép lại đề'
                        : length === 0
                          ? 'Chưa viết'
                          : essayShort
                            ? `Cần ít nhất ${MIN_EVIDENCE} ký tự`
                            : `${length}/${MAX_EVIDENCE} ký tự`}
                    </small>
                  </span>
                </button>
              </div>

              <div className="pu-stepper-criteria" aria-label="Điều kiện đạt bài đánh giá">
                <CheckCircle2 size={14} className="text-emerald-600 shrink-0" aria-hidden />
                <span>Điều kiện đạt: ≥ {Math.min(props.choicePassMark, questions.length)}/{questions.length} trắc nghiệm & nộp bài tự luận</span>
              </div>
            </div>

            {/* Phần 1: Trắc nghiệm */}
            {questions.length > 0 && (
              <div id="pu-choice-section">
                <ChoicePart
                  questions={questions}
                  answers={answers}
                  passMark={props.choicePassMark}
                  disabled={locked}
                  onChoose={(questionId, optionId) => setAnswers((prev) => ({ ...prev, [questionId]: optionId }))}
                />
              </div>
            )}

            {/* Phần 2: Tự luận */}
            <section id="pu-essay-section" className="pu-surface pu-pad pu-answer" aria-labelledby="pu-essay-title" data-proctor-area="question">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-blue-700">
                  {questions.length > 0 ? 'Phần 2 · Tự luận' : 'Tự luận'}
                </span>
                <h2 id="pu-essay-title" className="pu-panel-title mt-1.5">Bài làm tự luận</h2>
                {props.assignmentContent ? (
                  <p className="pu-panel-desc max-w-2xl">
                    Đọc đề bên dưới rồi viết bài làm vào ô Bài làm của bạn. Viết bằng lời của bạn, không chép lại đề.
                  </p>
                ) : (
                  <p className="pu-panel-desc max-w-2xl">
                    Mô tả một nhiệm vụ thực tế của vị trí {props.positionName ?? 'của bạn'} thuộc lĩnh vực {props.domainName.trim().toLowerCase()}: nêu nguồn,
                    hành động hoặc phép tính người khác kiểm tra lại được, kết luận và bước tiếp theo.
                  </p>
                )}
              </div>
              {props.assignmentContent}

              <label id="pu-answer-label" htmlFor="pu-evidence" className="pu-answer-label">Bài làm của bạn</label>
              <textarea
                id="pu-evidence"
                data-proctor-area="essay"
                className={essayCopiesPrompt ? 'is-error' : undefined}
                value={text}
                onChange={(event) => setText(event.target.value)}
                maxLength={MAX_EVIDENCE}
                disabled={locked}
                placeholder={props.assignmentContent
                  ? 'Viết bài làm theo đề: việc bạn làm, nguồn hoặc số liệu bạn dùng, kết quả và bước tiếp theo.'
                  : 'Nêu nguồn, trình bày hành động hoặc phép tính của bạn, rồi giải thích kết luận và bước tiếp theo.'}
                aria-invalid={essayCopiesPrompt || (length > 0 && essayShort) ? true : undefined}
                aria-describedby="pu-evidence-hint"
              />
              <div className="pu-answer-foot">
                <small id="pu-evidence-hint" className={essayCopiesPrompt || (length > 0 && essayShort) ? 'error' : undefined}>
                  {essayCopiesPrompt
                    ? 'Bài đang lặp lại câu chữ của đề. Hãy viết bằng lời của bạn: việc bạn đã làm, nguồn hoặc số liệu, kết quả và bước tiếp theo.'
                    : length > 0 && essayShort
                      ? `Cần ít nhất ${MIN_EVIDENCE} ký tự (hiện có ${length}).`
                      : `Ít nhất ${MIN_EVIDENCE} ký tự · ${length}/${MAX_EVIDENCE} · ${props.attemptLabel} · Bài viết được giữ trên trình duyệt này tới khi nộp`}
                </small>
                {stage === 'work' && (
                  <button
                    type="button"
                    className={btn()}
                    disabled={blockers.length > 0}
                    aria-describedby={blockers.length > 0 ? 'pu-submit-blockers' : undefined}
                    onClick={() => setConfirmSubmit(true)}
                  >
                    Nộp bài
                  </button>
                )}
              </div>
              {stage === 'work' && blockers.length > 0 && (
                <p id="pu-submit-blockers" className="pu-submit-blockers" role="status">
                  <AlertTriangle size={15} aria-hidden />
                  <span>Chưa nộp được: {blockers.join('; ')}.</span>
                </p>
              )}
              {confirmSubmit && stage === 'work' && (
                <div className="pu-exam-confirm inline" role="alertdialog" aria-labelledby="pu-submit-title">
                  <strong id="pu-submit-title">Nộp bài và kết thúc ghi hình?</strong>
                  <span>
                    Bài làm cùng bản ghi giám sát ({clock(elapsed)}) sẽ được chuyển đến Hội đồng khảo thí. Sau khi nộp, bạn không thể chỉnh sửa bài làm.
                  </span>
                  <div className="pu-row">
                    <button type="button" className={btn('primary', true)} onClick={submit}>Nộp bài</button>
                    <button type="button" className={btn('outline', true)} onClick={() => setConfirmSubmit(false)}>Làm tiếp</button>
                  </div>
                </div>
              )}
              {stage === 'submitting' && (
                <div className="pu-exam-confirm inline" role="status">
                  <strong>{submitError ? 'Chưa nộp được bài' : 'Đang tải bản ghi và nộp bài…'}</strong>
                  <span>
                    {submitError ?? (snapshot.pendingChunks
                      ? `Còn ${snapshot.pendingChunks} mẩu ghi hình đang tải lên. Giữ trang này mở.`
                      : 'Đang gửi bài làm cho người đánh giá.')}
                  </span>
                  {submitError && (
                    <div className="pu-row">
                      <button type="button" className={btn('primary', true)} onClick={submit}>Nộp lại</button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {locked && <LockOverlay controller={controller} snapshot={snapshot} elapsed={elapsed} />}
          </div>

          <ProctorPanel
            controller={controller}
            snapshot={snapshot}
            questions={questions}
            answers={answers}
            essayDone={!essayShort}
            onJumpQuestion={(qId) => {
              setActiveSection('choice');
              const el = document.getElementById(`q-${qId}`);
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
            onJumpEssay={() => {
              setActiveSection('essay');
              const el = document.getElementById('pu-essay-section');
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        </main>
      )}

      {stage === 'done' && (
        <main className="pu-exam-body pu-exam-narrow">
          <section className="pu-exam-done" aria-labelledby="pu-done-title">
            <span className="pu-exam-done-icon" aria-hidden><Check size={26} strokeWidth={2.6} /></span>
            <h1 id="pu-done-title">
              {kind === 'PRE_ASSESSMENT' ? `Đã nộp bài đánh giá ${course.code}.` : `Đã nộp bài cuối khóa ${course.code}.`}
            </h1>
            <p>
              Bài làm và bản ghi giám sát ({formatDuration(doneDuration)}) đã được gửi đến Hội đồng khảo thí. Kết quả đánh giá
              {questions.length > 0 ? ' trắc nghiệm, tự luận' : ''} cùng nhận xét chi tiết sẽ được công bố tại trang Tổng quan và Lộ trình học tập trong vòng 48 giờ.
            </p>
            <div className="pu-exam-upload">
              <span><Upload size={15} aria-hidden /> Bản ghi màn hình, camera và micro <strong>Đã tải lên</strong></span>
              <span>
                Nhật ký gửi kèm: {snapshot.events.filter((e) => e.kind === 'TAB_HIDDEN' || e.kind === 'FOCUS_LOST').length} lần rời bài làm,{' '}
                {snapshot.events.filter((e) => e.kind === 'SHARE_STOPPED').length} lần ngừng chia sẻ màn hình.
              </span>
            </div>
            <div className="pu-exam-outcomes">
              <div className="ok"><b>Nếu đạt</b><span>{props.outcomes.pass}</span></div>
              <div className="no"><b>Nếu chưa đạt</b><span>{props.outcomes.fail}</span></div>
            </div>
            <div className="pu-row">
              <Link to={PULSE_PATHS.today} className={btn('primary', true)}>Về trang Tổng quan</Link>
              <Link to={PULSE_PATHS.path} className={btn('outline', true)}>Xem lộ trình</Link>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}

/** Hỏi lại trước khi rời trang trong lúc đang ghi hình (chỉ có trong data router). */
export function LeaveGuard({ active }: { active: boolean }) {
  const blocker = useBlocker(active);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Bài làm đang được ghi hình. Rời trang sẽ dừng bài làm này. Bạn có chắc?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  return null;
}

function ExamBar({ kind, course, snapshot, elapsed, stage, onCancel }: {
  kind: PulseExamKind;
  course: PulseCourseSummary;
  snapshot: ProctorSnapshot;
  elapsed: number;
  stage: string;
  onCancel: () => void;
}) {
  const recording = snapshot.phase === 'recording' || snapshot.phase === 'locked' || stage === 'work';
  const leaves = snapshot.events.filter((e) => e.kind === 'TAB_HIDDEN' || e.kind === 'FOCUS_LOST').length;

  return (
    <header className="pu-exam-bar">
      <div className="pu-exam-bar-left">
        <div className="pu-exam-brand">
          <img src={pulseMark} alt="DigiTalent AI" className="pu-exam-logo" />
          <span className="pu-exam-wordmark">DigiTalent <em>AI</em></span>
        </div>
        <span className="pu-exam-bar-divider" aria-hidden="true" />
        <div className="pu-exam-bar-info">
          <span className="pu-exam-type-pill">{KIND_LABEL[kind]}</span>
          <span className="pu-exam-course-title" title={`${course.code} · ${toSentenceCase(course.title)}`}>
            {course.code} · {toSentenceCase(course.title)}
          </span>
        </div>
      </div>
      {recording && (
        <div className="pu-exam-status" role="status" aria-label="Trạng thái bài đánh giá">
          <span className="pu-rec"><i aria-hidden />Đang ghi hình · <time>{clock(elapsed)}</time></span>
          <span className={`pu-exam-leaves ${leaves > 0 ? 'has-leaves' : ''}`}>
            Rời bài làm: {leaves} lần
          </span>
        </div>
      )}
      <div className="pu-exam-bar-actions">
        {stage === 'work' && (
          <button type="button" className="pu-exam-leave-btn danger" onClick={onCancel}>
            <LogOut size={15} aria-hidden />
            <span>Hủy bài làm</span>
          </button>
        )}
        {(stage === 'check' || stage === 'done') && (
          <Link to={PULSE_PATHS.course(course.courseId)} className="pu-exam-leave-btn">
            <LogOut size={15} aria-hidden />
            <span>Thoát</span>
          </Link>
        )}
      </div>
    </header>
  );
}

function DeviceCheck(props: ProctoredExamProps & {
  controller: ProctorController;
  snapshot: ProctorSnapshot;
  agree: boolean;
  onAgree: (value: boolean) => void;
  onStart: () => void;
  startError: string | null;
}) {
  const { controller, snapshot, course } = props;
  const supported = proctoringSupported();
  const checkId = useId();

  const screenCheck = {
    id: `${checkId}-screen`,
    label: 'Màn hình',
    ready: snapshot.screen === 'on',
    pending: snapshot.screen === 'requesting',
    needsAttention: snapshot.screen === 'wrong-surface' || snapshot.screen === 'denied',
    action: 'Đi đến chia sẻ màn hình',
    hint: snapshot.screen === 'wrong-surface' ? 'Bạn đã chọn một tab hoặc cửa sổ. Hãy chọn Toàn bộ màn hình.'
      : snapshot.screen === 'denied' ? 'Bấm Chọn màn hình để mở lại hộp thoại chia sẻ.'
      : 'Chọn Toàn bộ màn hình trong hộp thoại chia sẻ.',
  };
  const cameraCheck = {
    id: `${checkId}-camera`,
    label: 'Camera',
    ready: snapshot.camera === 'on',
    pending: snapshot.camera === 'requesting',
    needsAttention: snapshot.camera === 'denied',
    action: 'Đi đến camera',
    hint: snapshot.camera === 'denied' ? 'Kiểm tra quyền camera của trang và kết nối thiết bị, rồi thử lại.'
      : 'Bấm Bật camera và cho phép trình duyệt truy cập.',
  };
  const micCheck = {
    id: `${checkId}-mic`,
    label: 'Micro',
    ready: snapshot.mic === 'on',
    pending: snapshot.mic === 'requesting',
    needsAttention: snapshot.mic === 'denied',
    action: 'Đi đến micro',
    hint: snapshot.mic === 'denied' ? 'Kiểm tra quyền micro của trang và kết nối thiết bị, rồi thử lại.'
      : 'Bấm Bật micro và cho phép trình duyệt truy cập.',
  };
  const commitmentCheck = {
    id: `${checkId}-commitment`,
    label: 'Cam kết',
    ready: props.agree,
    pending: false,
    needsAttention: false,
    action: 'Đi đến cam kết',
    hint: 'Đánh dấu ô xác nhận đã đọc quy chế và cam kết làm bài.',
  };
  const checks = [screenCheck, cameraCheck, micCheck, commitmentCheck];
  const missing = checks.filter((item) => !item.ready);
  const next = missing.find((item) => item.pending) ?? missing.find((item) => item.needsAttention) ?? missing[0];
  const starting = snapshot.phase === 'starting';
  const canStart = supported && !next && !starting;
  const statusId = `${checkId}-status`;

  const focusRequirement = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    const control = target.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? target;
    control.focus({ preventScroll: true });
    target.scrollIntoView?.({
      block: 'center',
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  return (
    <main className="pu-exam-body">
      <div className="pu-exam-head">
        <div className="pu-step-badge">
          <ShieldCheck size={14} aria-hidden />
          <span>Bước 1/2: Kiểm tra thiết bị</span>
        </div>
        <h1>Bật đủ ba thiết bị để bắt đầu.</h1>
        <p>
          Hệ thống ghi nhận màn hình, camera và micro nhằm bảo đảm tính liêm chính và công nhận kết quả thi. Dữ liệu được bảo mật theo quy định khảo thí số.
        </p>
      </div>
      {props.intro}
      {props.assignmentContent}
      <div className="pu-check-grid">
        <div className="pu-stack" style={{ gap: 14 }}>
          {/* Device 1: Screen */}
          <div id={screenCheck.id} tabIndex={-1}
            className={`pu-device ${screenCheck.ready ? 'on' : screenCheck.needsAttention ? 'error' : ''}`}>
            <span className="pu-device-icon" aria-hidden><Monitor size={22} /></span>
            <div className="pu-device-text">
              <strong>Chia sẻ toàn bộ màn hình</strong>
              <span>Chọn tùy chọn "Toàn bộ màn hình" (Entire Screen) khi trình duyệt yêu cầu để bắt đầu ghi hình.</span>
              {snapshot.screen === 'on' ? (
                <span className="pu-device-badge ok"><Check size={13} aria-hidden /> Đã chọn toàn bộ màn hình</span>
              ) : snapshot.screen === 'requesting' ? (
                <span className="pu-device-badge waiting">Đang chờ trình duyệt…</span>
              ) : screenCheck.needsAttention ? (
                <span className="pu-device-badge bad" role="status">{screenCheck.hint}</span>
              ) : (
                <span className="pu-device-badge bad">Chưa bật</span>
              )}
            </div>
            {snapshot.screen === 'on' && (
              <StreamPreview stream={controller.screenStream} version={snapshot.streamVersion} label="Xem trước màn hình đang chia sẻ" />
            )}
            <button
              type="button"
              className={btn(snapshot.screen === 'on' ? 'outline' : 'primary', true)}
              disabled={!supported || snapshot.screen === 'requesting'}
              onClick={() => void controller.requestScreen()}
            >
              {snapshot.screen === 'on' ? 'Đổi màn hình' : 'Chọn màn hình'}
            </button>
          </div>

          {/* Device 2: Camera */}
          <div id={cameraCheck.id} tabIndex={-1}
            className={`pu-device ${cameraCheck.ready ? 'on' : cameraCheck.needsAttention ? 'error' : ''}`}>
            <span className="pu-device-icon" aria-hidden><Video size={22} /></span>
            <div className="pu-device-text">
              <strong>Bật camera</strong>
              <span>Đảm bảo khuôn mặt luôn nằm rõ trong khung hình suốt thời gian làm bài.</span>
              {snapshot.camera === 'on' ? (
                <span className="pu-device-badge ok">
                  <Check size={13} aria-hidden />
                  {snapshot.faceCheck === 'on' ? 'Đã nhận diện khuôn mặt' : 'Camera đang hoạt động'}
                </span>
              ) : snapshot.camera === 'requesting' ? (
                <span className="pu-device-badge waiting">Đang khởi động camera…</span>
              ) : snapshot.camera === 'denied' ? (
                <span className="pu-device-badge bad" role="status">{cameraCheck.hint}</span>
              ) : (
                <span className="pu-device-badge bad">Chưa bật</span>
              )}
            </div>
            {snapshot.camera === 'on' && (
              <StreamPreview stream={controller.cameraStream} version={snapshot.streamVersion} label="Xem trước camera" mirrored />
            )}
            <button
              type="button"
              className={btn(snapshot.camera === 'on' ? 'outline' : 'primary', true)}
              disabled={!supported || snapshot.camera === 'requesting'}
              onClick={() => void controller.requestCamera()}
            >
              {snapshot.camera === 'on' ? 'Đổi camera' : 'Bật camera'}
            </button>
          </div>

          {/* Device 3: Mic */}
          <div id={micCheck.id} tabIndex={-1}
            className={`pu-device ${micCheck.ready ? 'on' : micCheck.needsAttention ? 'error' : ''}`}>
            <span className="pu-device-icon" aria-hidden><Mic size={22} /></span>
            <div className="pu-device-text">
              <strong>Bật micro</strong>
              <span>Thu âm thanh môi trường xung quanh phục vụ hậu kiểm liêm chính bài đánh giá.</span>
              {snapshot.mic === 'on' ? (
                <span className="pu-device-badge ok"><Check size={13} aria-hidden /> Đang thu âm tốt</span>
              ) : snapshot.mic === 'requesting' ? (
                <span className="pu-device-badge waiting">Đang kiểm tra micro…</span>
              ) : snapshot.mic === 'denied' ? (
                <span className="pu-device-badge bad" role="status">{micCheck.hint}</span>
              ) : (
                <span className="pu-device-badge bad">Chưa bật</span>
              )}
            </div>
            {snapshot.mic === 'on' && <MicMeter level={snapshot.micLevel} />}
            <button
              type="button"
              className={btn(snapshot.mic === 'on' ? 'outline' : 'primary', true)}
              disabled={!supported || snapshot.mic === 'requesting'}
              onClick={() => void controller.requestMic()}
            >
              {snapshot.mic === 'on' ? 'Kiểm tra lại' : 'Bật micro'}
            </button>
          </div>

          {/* Khung Quy chế Giám sát & Cam kết Liêm chính Năng lực Số */}
          <div className="pu-compliance-section" role="region" aria-label="Quy chế đánh giá có giám sát">
            <div className="pu-compliance-header">
              <div className="pu-compliance-title-group">
                <ShieldCheck size={20} className="text-blue-600" aria-hidden />
                <div>
                  <h3 className="pu-compliance-h3">Quy chế đánh giá có giám sát</h3>
                  <p className="pu-compliance-sub">
                    Bảo đảm tính minh bạch, công bằng và giá trị chuẩn hóa chứng nhận số
                  </p>
                </div>
              </div>
              <span className="pu-compliance-badge">
                <ScanFace size={14} className="text-emerald-600" aria-hidden />
                Edge AI · Xử lý tại chỗ
              </span>
            </div>

            <div className="pu-rules-grid">
              <div className="pu-rule-card">
                <div className="pu-rule-icon indigo">
                  <Monitor size={17} aria-hidden />
                </div>
                <div className="pu-rule-content">
                  <strong>Độc lập làm bài</strong>
                  <p>Tự làm bài 100%, không chuyển tab hoặc rời màn hình quá 10 giây. Sao chép, dán và màn hình phụ cũng được ghi vào nhật ký. Máy sẽ đọc to lời nhắc khi bạn rời bài hoặc không thấy khuôn mặt (tắt được trong bảng giám sát).</p>
                </div>
              </div>

              <div className="pu-rule-card">
                <div className="pu-rule-icon emerald">
                  <ScanFace size={17} aria-hidden />
                </div>
                <div className="pu-rule-content">
                  <strong>Bảo vệ quyền riêng tư</strong>
                  <p>Mô hình Edge AI phân tích tại máy, không gửi video đời tư thô về máy chủ.</p>
                </div>
              </div>

              <div className="pu-rule-card">
                <div className="pu-rule-icon amber">
                  <Lock size={17} aria-hidden />
                </div>
                <div className="pu-rule-content">
                  <strong>Tự động lưu & Dự phòng</strong>
                  <p>Hệ thống tự lưu liên tục. Cho phép 05 phút kết nối lại nếu gặp sự cố mạng.</p>
                </div>
              </div>

              <div className="pu-rule-card">
                <div className="pu-rule-icon sky">
                  <Award size={17} aria-hidden />
                </div>
                <div className="pu-rule-content">
                  <strong>Đánh giá & Phúc khảo</strong>
                  <p>Hội đồng khảo thí đánh giá và phản hồi trong 48h. Nhân viên có quyền phúc khảo trong 05 ngày.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="pu-exam-preflight-footer">
            <label id={commitmentCheck.id} className="pu-commit">
              <input
                type="checkbox"
                checked={props.agree}
                onChange={(event) => props.onAgree(event.target.checked)}
              />
              <span>Tôi xác nhận đã hiểu rõ quy chế đánh giá và cam kết tự hoàn thành bài làm bằng năng lực thực tế.</span>
            </label>

            <section className={`pu-preflight-notice ${supported && !next ? 'is-complete' : ''}`}
              aria-label="Điều kiện bắt đầu làm bài">
              <div className="pu-preflight-overview">
                <span className="pu-preflight-icon" aria-hidden="true">
                  {next?.pending ? <Clock3 size={19} /> : supported && !next ? <CheckCircle2 size={19} /> : <AlertTriangle size={19} />}
                </span>
                <div className="pu-preflight-copy" id={statusId} role="status" aria-atomic="true">
                  <strong>{!supported ? 'Trình duyệt chưa hỗ trợ ghi màn hình'
                    : next ? `Còn ${missing.length} điều kiện để bắt đầu` : 'Đã đủ điều kiện để bắt đầu'}</strong>
                  {!supported ? <p>Mở bài bằng Chrome hoặc Edge trên máy tính rồi kiểm tra lại thiết bị.</p>
                    : next && <p>{next.pending ? `Đang chờ ${next.label.toLowerCase()}. Kiểm tra hộp thoại quyền của trình duyệt.` : next.hint}</p>}
                </div>
                {supported && <span className="pu-preflight-count">
                  {checks.length - missing.length}/{checks.length} hoàn tất
                </span>}
              </div>

              {supported && (
                <ul className="pu-checklist-chips" aria-label="Tiến độ kiểm tra thiết bị và cam kết">
                  {checks.map((item) => (
                    <li key={item.id}>
                      {item.ready ? (
                        <span className="pu-checklist-chip is-ready">
                          <Check size={13} aria-hidden="true" />{item.label}<span className="sr-only"> đã hoàn tất</span>
                        </span>
                      ) : (
                        <button type="button" className={`pu-checklist-chip pu-checklist-jump ${item === next ? 'is-next' : ''}`}
                          onClick={() => focusRequirement(item.id)} aria-controls={item.id}>
                          {item.pending ? <Clock3 size={13} aria-hidden="true" /> : <span className="pu-chip-dot" aria-hidden="true" />}
                          {item.label}<span className="sr-only">{item.pending ? ' đang kiểm tra' : ' chưa hoàn tất'}</span>
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="pu-action-row">
                {supported && next && (
                  <button type="button" className="pu-preflight-link" aria-controls={next.id}
                    onClick={() => focusRequirement(next.id)}>
                    {next.action} <ArrowUpRight size={16} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className={`pu-start-btn ${canStart ? 'is-ready' : 'is-disabled'}`}
                  disabled={!canStart}
                  aria-describedby={statusId}
                  onClick={props.onStart}
                >
                  {!canStart && !starting && <Lock size={15} aria-hidden="true" />}
                  <span>{starting ? 'Đang bắt đầu…' : 'Bắt đầu làm bài'}</span>
                  {canStart && <ArrowRight size={16} aria-hidden="true" />}
                </button>
              </div>
            </section>
          </div>

          {props.startError && <div className="pu-notice warning" role="alert">{props.startError}</div>}
        </div>

        {/* Right Card: Exam Brief */}
        <aside className="pu-exam-summary" aria-label="Thông tin bài đánh giá">
          <h2 className="pu-summary-title">Thông tin bài đánh giá</h2>
          <strong>{course.code} · {toSentenceCase(course.title)}</strong>
          <span className="pu-summary-sub">{props.domainName} · Cấp độ {levelName(course.tier)}</span>
          <dl>
            <div><dt>Hình thức đánh giá</dt><dd>{KIND_LABEL[props.kind]}</dd></div>
            <div><dt>Cấu trúc đề</dt><dd>{props.choiceCount > 0 ? `${props.choiceCount} câu trắc nghiệm + tự luận` : 'Tự luận'}</dd></div>
            <div><dt>Lượt làm</dt><dd>{props.attemptLabel}</dd></div>
            <div><dt>Người đánh giá</dt><dd>{props.reviewer?.name ?? 'Chưa phân công'}</dd></div>
            <div><dt>Giám sát</dt><dd>Màn hình, camera, micro</dd></div>
          </dl>
          <div className="pu-summary-outcomes">
            <div className="pu-outcome-item ok">
              <span className="pu-outcome-pill ok">Đạt</span>
              <p>Mở khóa cấp độ tiếp theo và công nhận chuẩn năng lực số.</p>
            </div>
            <div className="pu-outcome-item no">
              <span className="pu-outcome-pill no">Chưa đạt</span>
              <p>Xem nhận xét từ hội đồng và được làm lại bài 01 lần.</p>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}

/** Phần 1 · Trắc nghiệm: mỗi câu một nhóm phương án; không cho biết đúng sai khi đang làm. */
function ChoicePart({ questions, answers, passMark, disabled, onChoose }: {
  questions: PulseExamQuestion[];
  answers: Record<string, string>;
  passMark: number;
  disabled: boolean;
  onChoose: (questionId: string, optionId: string) => void;
}) {
  const answered = questions.filter((q) => answers[q.questionId]).length;
  return (
    <section className="pu-quiz pu-exam-choice" aria-labelledby="pu-choice-title" data-proctor-area="question">
      <div className="pu-exam-choice-head">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-blue-700">Phần 1 · Trắc nghiệm</span>
          <h2 id="pu-choice-title" className="mt-1">Chọn một đáp án cho mỗi câu.</h2>
          <p>{questions.length} câu, đúng từ {Math.min(passMark, questions.length)} câu thì phần này đạt.</p>
        </div>
        <span className="pu-exam-choice-count" aria-live="polite">{answered}/{questions.length} đã chọn</span>
      </div>
      {questions.map((question) => (
        <fieldset id={`q-${question.questionId}`} key={question.questionId} disabled={disabled} tabIndex={-1}>
          <legend><span>{String(question.number).padStart(2, '0')}</span>{question.content}</legend>
          {question.options.map((option) => (
            <label key={option.optionId}>
              <input
                type="radio"
                name={`choice-${question.questionId}`}
                value={option.optionId}
                checked={answers[question.questionId] === option.optionId}
                onChange={() => onChoose(question.questionId, option.optionId)}
              />
              <span>{option.content}</span>
            </label>
          ))}
        </fieldset>
      ))}
    </section>
  );
}

export function StreamPreview({ stream, version, label, mirrored }: { stream: MediaStream | null; version: number; label: string; mirrored?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    if (stream) void video.play().catch(() => undefined);
  }, [stream, version]);
  return <video ref={ref} className={`pu-preview${mirrored ? ' mirrored' : ''}`} muted playsInline autoPlay aria-label={label} />;
}

export function MicMeter({ level }: { level: number }) {
  const bars = [0.35, 0.6, 0.85, 0.55, 1, 0.7, 0.45, 0.8, 0.5];
  return (
    <span className="pu-meter" role="meter" aria-label="Mức âm thanh của micro" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
      {bars.map((weight, index) => {
        const scale = Math.max(0.18, Math.min(1, level * weight * 1.6));
        return (
          <i
            key={index}
            style={{
              transform: `scaleY(${scale})`,
              transformOrigin: 'bottom',
              opacity: scale > 0.25 ? 1 : 0.45,
            }}
          />
        );
      })}
    </span>
  );
}

const LOCK_TEXT: Record<LockReason, { title: string; action: string }> = {
  SCREEN: { title: 'Bạn đã ngừng chia sẻ màn hình', action: 'Chia sẻ lại toàn bộ màn hình' },
  CAMERA: { title: 'Camera đã tắt', action: 'Bật lại camera' },
  MIC: { title: 'Micro đã tắt', action: 'Bật lại micro' },
};

export function LockOverlay({ controller, snapshot, elapsed }: { controller: ProctorController; snapshot: ProctorSnapshot; elapsed: number }) {
  const [busy, setBusy] = useState(false);
  const reason = snapshot.lockReasons[0];
  if (!reason) return null;
  const stoppedAt = [...snapshot.events].reverse().find((e) => e.kind === (reason === 'SCREEN' ? 'SHARE_STOPPED' : reason === 'CAMERA' ? 'CAMERA_STOPPED' : 'MIC_STOPPED'));
  const resume = async () => {
    setBusy(true);
    try {
      await controller.resume(reason);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="pu-lock">
      <div className="pu-lock-card" role="alert">
        <span className="pu-lock-icon" aria-hidden>{reason === 'SCREEN' ? <MonitorOff size={22} /> : <ShieldAlert size={22} />}</span>
        <strong>Bài làm đang tạm khóa</strong>
        <span>
          {LOCK_TEXT[reason].title} lúc {clock(stoppedAt?.offsetMs ?? elapsed)}. Sự kiện đã được ghi vào nhật ký cho người đánh giá. Bật lại để làm
          tiếp; đồng hồ vẫn chạy{reason === 'SCREEN' ? ', camera và micro vẫn ghi' : ''}.
        </span>
        {snapshot.deviceError && <span className="pu-lock-error">{snapshot.deviceError}</span>}
        <button type="button" className={btn()} disabled={busy} onClick={resume}>{LOCK_TEXT[reason].action}</button>
      </div>
    </div>
  );
}

const FACE_ALERT_TEXT: Record<FaceSignalKind, string> = {
  FACE_MISSING: 'Không thấy khuôn mặt — hãy ngồi vào khung hình',
  MULTIPLE_FACES: 'Có nhiều người trong khung hình',
  LOOKING_AWAY: 'Hãy nhìn vào màn hình bài làm',
};

/** Trạng thái nhận diện khuôn mặt trên máy, kèm lời nhắc khi đang có bất thường. */
function FaceRow({ snapshot }: { snapshot: ProctorSnapshot }) {
  if (snapshot.faceCheck === 'idle') return null;
  const alert = snapshot.faceAlert;
  const text = snapshot.faceCheck === 'loading' ? 'Đang tải…' : snapshot.faceCheck === 'off' ? 'Không chạy được' : alert ? 'Cần chú ý' : 'Bình thường';
  return (
    <div className={`pu-proctor-row${alert ? ' off' : ''}`} role={alert ? 'alert' : undefined}>
      <ScanFace size={17} aria-hidden />
      <span>{alert ? FACE_ALERT_TEXT[alert] : 'Nhận diện khuôn mặt'}</span>
      <b>{text}</b>
    </div>
  );
}

function getEventBadge(kind: string): 'ok' | 'warn' | 'crit' {
  if (['TAB_HIDDEN', 'FOCUS_LOST', 'SHARE_STOPPED', 'CAMERA_STOPPED', 'MIC_STOPPED'].includes(kind)) return 'crit';
  if (['LOOKING_AWAY', 'MULTIPLE_FACES', 'FACE_MISSING', 'COPY', 'PASTE', 'SECOND_SCREEN', 'IDLE'].includes(kind)) return 'warn';
  return 'ok';
}

export function ProctorPanel({
  controller,
  snapshot,
  questions = [],
  answers = {},
  essayDone = false,
  onJumpQuestion,
  onJumpEssay,
}: {
  controller: ProctorController;
  snapshot: ProctorSnapshot;
  questions?: PulseExamQuestion[];
  answers?: Record<string, string>;
  essayDone?: boolean;
  onJumpQuestion?: (qId: string) => void;
  onJumpEssay?: () => void;
}) {
  const screenOff = snapshot.lockReasons.includes('SCREEN');
  const answeredCount = questions.filter((q) => answers[q.questionId]).length;
  const voice = useVoiceWarnings(snapshot);

  return (
    <aside className="pu-proctor" aria-label="Giám sát bài làm">
      <div className="pu-proctor-camera">
        {snapshot.camera === 'on' && !snapshot.lockReasons.includes('CAMERA')
          ? <StreamPreview stream={controller.cameraStream} version={snapshot.streamVersion} label="Camera của bạn" mirrored />
          : <span className="pu-proctor-off">Camera đã tắt</span>}
        <span className="pu-proctor-tag"><i aria-hidden />Camera</span>
      </div>
      <div className={`pu-proctor-row${snapshot.lockReasons.includes('MIC') ? ' off' : ''}`}>
        <Mic size={17} aria-hidden />
        <span>Micro</span>
        <MicMeter level={snapshot.micLevel} />
      </div>
      <div className={`pu-proctor-row${screenOff ? ' off' : ''}`}>
        <Monitor size={17} aria-hidden />
        <span>Toàn bộ màn hình</span>
        <b>{screenOff ? 'Đã ngừng' : 'Đang chia sẻ'}</b>
      </div>
      <FaceRow snapshot={snapshot} />
      {voice.available && (
        <button
          type="button"
          className="pu-proctor-row pu-proctor-voice"
          aria-pressed={voice.enabled}
          onClick={() => voice.setEnabled(!voice.enabled)}
          title="Máy đọc to lời nhắc khi bạn rời trang, không thấy khuôn mặt hoặc bài bị tạm khóa"
        >
          {voice.enabled ? <Volume2 size={17} aria-hidden /> : <VolumeX size={17} aria-hidden />}
          <span>Cảnh báo bằng giọng nói</span>
          <b>{voice.enabled ? 'Bật' : 'Tắt'}</b>
        </button>
      )}
      {snapshot.uploadError && <div className="pu-proctor-row off">{snapshot.uploadError}</div>}

      {/* Bảng câu hỏi nhanh (Question Navigator) */}
      {questions.length > 0 && (
        <div className="pu-question-nav" aria-label="Bảng câu hỏi nhanh">
          <div className="pu-nav-head">
            <span className="pu-nav-title">Danh sách câu hỏi</span>
            <span className="pu-nav-count">{answeredCount}/{questions.length}</span>
          </div>
          <div className="pu-nav-grid">
            {questions.map((q, idx) => {
              const isDone = Boolean(answers[q.questionId]);
              const num = String(idx + 1).padStart(2, '0');
              return (
                <button
                  key={q.questionId}
                  type="button"
                  onClick={() => onJumpQuestion?.(q.questionId)}
                  className={`pu-q-btn ${isDone ? 'is-done' : ''}`}
                  title={`Câu ${num}: ${isDone ? 'Đã trả lời' : 'Chưa trả lời'}`}
                >
                  {num}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onJumpEssay?.()}
              className={`pu-q-btn pu-q-essay ${essayDone ? 'is-done' : ''}`}
              title={`Tự luận: ${essayDone ? 'Đã viết' : 'Chưa đủ điều kiện'}`}
            >
              TL
            </button>
          </div>
        </div>
      )}

      {/* Nhật ký giám sát */}
      <div className="pu-proctor-log">
        <div className="pu-log-header">
          <span className="pu-log-title">Nhật ký giám sát</span>
          <span className="pu-log-count">{snapshot.events.length} sự kiện</span>
        </div>
        <ol className="pu-log-list">
          {snapshot.events.map((event, index) => {
            const tone = getEventBadge(event.kind);
            return (
              <li key={`${event.kind}-${index}`} className="pu-log-item">
                <span className={`pu-log-dot ${tone}`} aria-hidden />
                <time>{clock(event.offsetMs)}</time>
                <span className="pu-log-text">
                  {PROCTORING_EVENT_LABELS[event.kind]}
                  {event.durationMs ? ` (${formatDuration(event.durationMs)})` : ''}
                  {eventDetailText(event) ? ` · ${eventDetailText(event)}` : ''}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <small>Người đánh giá xem nhật ký này cùng bản ghi.</small>
    </aside>
  );
}
