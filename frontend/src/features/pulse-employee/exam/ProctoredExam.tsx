import { useRealtimeHold } from '@/hooks/use-realtime-hold';
import { useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, UNSAFE_DataRouterContext, useBlocker, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Check, CheckCircle2, Clock3, LogOut, Mic, Monitor, MonitorOff, PenLine, ScanFace, ShieldAlert, ShieldCheck, Upload, Video, Volume2, VolumeX } from 'lucide-react';
import pulseMark from '@/assets/pulse/pulse-mark.svg';
import type { PulseAnswer, PulseCourseSummary, PulseCriterion, PulseExamKind, PulseExamQuestion, PulseReviewer } from '@/services/pulse.service';
import { detectPromptCopy } from '@/lib/pulse-prompt-guard';
import { useCurrentUser } from '@/hooks/use-current-user';
import { btn } from '../lib/button';
import { PROCTORING_EVENT_LABELS, clock, eventDetailText, formatDuration, levelName, pulseErrorMessage } from '../lib/labels';
import { PULSE_PATHS } from '../lib/paths';
import { ProctorController, proctoringSupported, type LockReason, type ProctorSnapshot } from './proctor';
import { useNow } from './exam-helpers';
import { answersForPaper, clearExamDraft, examDraftKey, readExamDraft, writeExamDraft } from './exam-draft';
import type { FaceSignalKind } from './face-signals';
import { VoiceAlerts, browserSpeaker, voiceAlertsSupported, type Speaker } from './voice-alerts';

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
  /** Chưa đạt thì sao, một dòng ngắn ("Làm lại sau 24 giờ, trong 7 ngày"). */
  retryNote?: string;
}

/** Tên khóa như soạn ("Ứng dụng AI cơ bản" giữ chữ AI); chỉ tên viết hoa toàn bộ mới đổi về dạng câu. */
function displayTitle(str: string): string {
  if (!str || str !== str.toUpperCase()) return str;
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
  // Bản nháp trên máy: tải lại trang hay trang dựng lại giữa bài không làm mất phần đã làm.
  const userId = useCurrentUser((state) => state.user?.id);
  const draftKey = examDraftKey(userId, kind, course.courseId);
  const [restored] = useState(() => readExamDraft(draftKey));
  const [text, setText] = useState(() => restored?.text ?? '');
  const essayRef = useRef<HTMLTextAreaElement>(null);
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
  const [answers, setAnswers] = useState<Record<string, string>>(() => restored?.answers ?? {});
  const [agree, setAgree] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [doneDuration, setDoneDuration] = useState<number | null>(null);
  const now = useNow(snapshot.phase === 'recording' || snapshot.phase === 'locked');
  const elapsed = snapshot.startedAt ? Math.max(0, now - snapshot.startedAt) : 0;
  const recording = snapshot.phase === 'recording' || snapshot.phase === 'locked';
  // Người làm bài đã xác nhận hủy: không chặn rời trang nữa (tránh hỏi lần hai bằng hộp thoại của trình duyệt).
  const [leaving, setLeaving] = useState(false);
  const busy = (recording || stage === 'submitting') && !leaving;
  // The paper must not be reloaded while it is being answered; once sent the page follows the server again.
  useRealtimeHold(recording || stage === 'work' || stage === 'submitting');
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

  // Saved 400 ms after the last change; leaving the page or the exam sooner writes what is pending at once.
  const pendingDraft = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (stage !== 'work') return;
    const save = () => {
      writeExamDraft(draftKey, text, answers);
      pendingDraft.current = null;
    };
    pendingDraft.current = save;
    const timer = setTimeout(save, 400);
    return () => clearTimeout(timer);
  }, [draftKey, stage, text, answers]);
  useEffect(() => {
    const flush = () => pendingDraft.current?.();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  const start = async () => {
    setStartError(null);
    try {
      const session = await controller.start();
      const paper = session.questions ?? [];
      setQuestions(paper);
      setAnswers((previous) => answersForPaper(previous, paper));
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
      pendingDraft.current = null;
      clearExamDraft(draftKey);
      controller.markFinished();
      setDoneDuration(response.durationMs || result.durationMs);
      setStage('done');
    } catch (error) {
      setSubmitError(pulseErrorMessage(error, 'Chưa nộp được bài. Hãy thử lại.'));
    }
  };

  const cancel = () => {
    pendingDraft.current = null;
    clearExamDraft(draftKey);
    controller.dispose();
    setConfirmCancel(false);
    setLeaving(true);
  };
  // Chuyển trang ở lần dựng sau, khi bộ chặn rời trang đã tắt.
  useEffect(() => {
    if (leaving) navigate(PULSE_PATHS.course(course.courseId));
  }, [leaving, navigate, course.courseId]);

  const length = text.trim().length;
  const unanswered = questions.filter((q) => !answers[q.questionId]).length;
  const essayShort = length < MIN_EVIDENCE;
  const essayCopiesPrompt = !essayShort && detectPromptCopy(text, props.assignmentPrompt);
  const locked = snapshot.phase === 'locked';
  // Lý do chưa nộp được, hiện ngay cạnh nút Nộp bài (thanh "đang chia sẻ màn hình" của trình duyệt hay che chân trang);
  // mỗi lý do có nút đưa thẳng tới chỗ cần làm.
  const firstUnanswered = questions.find((q) => !answers[q.questionId]);
  const blockers: { text: string; jump?: 'choice' | 'essay' }[] = [
    unanswered > 0 ? { text: `Còn ${unanswered} câu trắc nghiệm chưa chọn.`, jump: 'choice' as const } : null,
    essayCopiesPrompt
      ? { text: 'Phần tự luận đang chép lại đề bài. Hãy viết bằng lời của bạn: việc thực tế đã làm, nguồn, cách kiểm tra và kết luận.', jump: 'essay' as const }
      : length === 0
        ? { text: 'Chưa viết bài tự luận: viết vào ô "Bài làm của bạn" ngay dưới đề.', jump: 'essay' as const }
        : essayShort
          ? { text: `Bài tự luận cần ít nhất ${MIN_EVIDENCE} ký tự (hiện có ${length}).`, jump: 'essay' as const }
          : null,
    locked ? { text: 'Bài đang tạm khóa: bật lại thiết bị đã tắt để làm tiếp.' } : null,
  ].filter((reason) => reason != null);

  const smooth = (): ScrollBehavior =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  /** Đưa tới ô viết bài tự luận và đặt con trỏ vào đó. */
  const focusEssay = () => {
    setActiveSection('essay');
    const field = essayRef.current;
    if (!field) return;
    field.scrollIntoView?.({ behavior: smooth(), block: 'center' });
    if (!field.disabled) field.focus({ preventScroll: true });
  };
  const jumpToQuestion = (questionId: string) => {
    setActiveSection('choice');
    document.getElementById(`q-${questionId}`)?.scrollIntoView?.({ behavior: smooth(), block: 'center' });
  };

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
              <h3 id="pu-cancel-title" className="pu-modal-title">Hủy bài làm?</h3>
              <p className="pu-modal-desc">Ghi hình dừng ngay và phần đã làm bị xóa.</p>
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
                Hủy bài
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
                  onClick={focusEssay}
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
                  disabled={snapshot.phase === 'locked'}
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
              {props.assignmentContent && (
                <div className="pu-essay-prompt" role="group" aria-label="Đề bài tự luận">
                  <span className="pu-essay-eyebrow">Đề bài · chỉ để đọc</span>
                  {props.assignmentContent}
                </div>
              )}

              {restored && stage === 'work' && (
                <p className="pu-exam-restored" role="status">
                  <CheckCircle2 size={15} aria-hidden />
                  Đã khôi phục phần làm dở lưu trên máy này lúc {new Date(restored.savedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}.
                </p>
              )}

              <div className="pu-answer-label">
                <PenLine size={16} aria-hidden />
                <label id="pu-answer-label" htmlFor="pu-evidence">Bài làm của bạn</label>
                <small>Viết bài vào ô dưới đây</small>
              </div>
              <textarea
                id="pu-evidence"
                ref={essayRef}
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
                aria-describedby={stage === 'work' && blockers.length > 0 ? 'pu-evidence-hint pu-submit-blockers' : 'pu-evidence-hint'}
              />
              {stage === 'work' && blockers.length > 0 && (
                <div id="pu-submit-blockers" className="pu-submit-blockers" role="status" aria-live="polite">
                  <strong><AlertTriangle size={15} aria-hidden /> Chưa nộp được bài</strong>
                  <ul>
                    {blockers.map((reason) => (
                      <li key={reason.text}>
                        <span>{reason.text}</span>
                        {reason.jump === 'essay' && (
                          <button type="button" className="pu-blocker-jump" onClick={focusEssay}>Viết bài tự luận</button>
                        )}
                        {reason.jump === 'choice' && firstUnanswered && (
                          <button type="button" className="pu-blocker-jump" onClick={() => jumpToQuestion(firstUnanswered.questionId)}>
                            Đến câu {firstUnanswered.number}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="pu-answer-foot">
                <small id="pu-evidence-hint" className={essayCopiesPrompt || (length > 0 && essayShort) ? 'error' : undefined}>
                  Ít nhất {MIN_EVIDENCE} ký tự · {length}/{MAX_EVIDENCE} · {props.attemptLabel}
                </small>
                {stage === 'work' && (
                  <button
                    type="button"
                    className={btn()}
                    disabled={blockers.length > 0}
                    onClick={() => setConfirmSubmit(true)}
                  >
                    Nộp bài
                  </button>
                )}
              </div>
              {confirmSubmit && stage === 'work' && (
                <div className="pu-exam-confirm inline" role="alertdialog" aria-labelledby="pu-submit-title">
                  <strong id="pu-submit-title">Nộp bài và kết thúc ghi hình?</strong>
                  <span>
                    Bài làm và bản ghi ({clock(elapsed)}) sẽ gửi tới người chấm. Nộp rồi không sửa được.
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

            {snapshot.phase === 'locked' && <LockOverlay controller={controller} snapshot={snapshot} elapsed={elapsed} />}
          </div>

          <ProctorPanel
            controller={controller}
            snapshot={snapshot}
            questions={questions}
            answers={answers}
            essayDone={!essayShort && !essayCopiesPrompt}
            essayError={essayCopiesPrompt}
            onJumpQuestion={jumpToQuestion}
            onJumpEssay={focusEssay}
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
              Bài làm và bản ghi ({formatDuration(doneDuration)}) đã gửi tới người chấm. Kết quả và nhận xét hiện ở trang Lộ trình khi chấm xong.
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
          <span className="pu-exam-course-title" title={`${course.code} · ${displayTitle(course.title)}`}>
            {course.code} · {displayTitle(course.title)}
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
    hint: snapshot.screen === 'wrong-surface' ? 'Bạn đã chọn tab hoặc cửa sổ. Hãy chọn Toàn bộ màn hình.' : 'Chưa được phép chia sẻ. Bấm lại để thử.',
  };
  const cameraCheck = {
    id: `${checkId}-camera`,
    label: 'Camera',
    ready: snapshot.camera === 'on',
    pending: snapshot.camera === 'requesting',
    needsAttention: snapshot.camera === 'denied',
    hint: 'Chưa có quyền camera. Kiểm tra quyền rồi bấm lại.',
  };
  const micCheck = {
    id: `${checkId}-mic`,
    label: 'Micro',
    ready: snapshot.mic === 'on',
    pending: snapshot.mic === 'requesting',
    needsAttention: snapshot.mic === 'denied',
    hint: 'Chưa có quyền micro. Kiểm tra quyền rồi bấm lại.',
  };
  const commitmentCheck = { id: `${checkId}-commitment`, label: 'Cam kết', ready: props.agree, pending: false, needsAttention: false, hint: '' };
  const checks = [screenCheck, cameraCheck, micCheck, commitmentCheck];
  const missing = checks.filter((item) => !item.ready);
  const next = missing.find((item) => item.pending) ?? missing.find((item) => item.needsAttention) ?? missing[0];
  const starting = snapshot.phase === 'starting';
  const canStart = supported && !next && !starting;
  const statusId = `${checkId}-status`;
  const noticeRef = useRef<HTMLElement>(null);
  const [nudging, setNudging] = useState(false);
  const attempt = props.attemptLabel.replace(/^Lần nộp\s+/i, '');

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

  /** Nút không bao giờ bị khóa: chưa đủ điều kiện thì đưa tới việc còn thiếu và làm khung điều kiện nháy lên để thấy lý do. */
  const tryStart = () => {
    if (starting) return;
    if (canStart) {
      props.onStart();
      return;
    }
    setNudging(true);
    window.setTimeout(() => setNudging(false), 800);
    if (supported && next) focusRequirement(next.id);
    else noticeRef.current?.scrollIntoView?.({ block: 'center' });
  };

  const stepButton = (check: typeof screenCheck, label: string, onClick: () => void) => (
    <button
      type="button"
      className={btn(next?.id === check.id ? 'primary' : 'outline', true)}
      disabled={!supported || check.pending}
      onClick={onClick}
    >
      {label}
    </button>
  );
  const status = (check: typeof screenCheck, okText: string, waitText: string) => (
    check.ready ? <span className="pu-device-badge ok">{okText}</span>
      : check.pending ? <span className="pu-device-badge waiting">{waitText}</span>
      : check.needsAttention ? <span className="pu-device-badge bad" role="status">{check.hint}</span>
      : <span className="pu-device-badge idle">Chưa bật</span>
  );
  const stepClass = (check: typeof screenCheck) =>
    `pu-device ${check.ready ? 'on' : check.needsAttention ? 'error' : ''} ${next?.id === check.id ? 'is-next' : ''}`;
  const stepMark = (check: typeof screenCheck, index: number) => (
    <span className="pu-device-step" aria-hidden>{check.ready ? <Check size={15} strokeWidth={3} /> : index}</span>
  );

  return (
    <main className="pu-exam-body">
      <div className="pu-exam-head">
        <div className="pu-step-badge">
          <ShieldCheck size={14} aria-hidden />
          <span>Bước 1/2 · Kiểm tra thiết bị</span>
        </div>
        <h1>4 bước để bắt đầu</h1>
      </div>
      {!supported && <div className="pu-notice warning" role="alert">Bài này cần máy tính có Chrome hoặc Edge.</div>}
      {props.intro}
      <div className="pu-check-grid">
        <div className="pu-check-main">
          <div id={screenCheck.id} tabIndex={-1} className={stepClass(screenCheck)}>
            {stepMark(screenCheck, 1)}
            <div className="pu-device-text">
              <strong><Monitor size={16} aria-hidden /> Chia sẻ toàn bộ màn hình</strong>
              {status(screenCheck, 'Đã bật', 'Đang chờ trình duyệt…')}
            </div>
            {snapshot.screen === 'on' && (
              <StreamPreview stream={controller.screenStream} version={snapshot.streamVersion} label="Xem trước màn hình đang chia sẻ" />
            )}
            {stepButton(screenCheck, snapshot.screen === 'on' ? 'Đổi màn hình' : 'Chọn màn hình', () => void controller.requestScreen())}
          </div>

          <div id={cameraCheck.id} tabIndex={-1} className={stepClass(cameraCheck)}>
            {stepMark(cameraCheck, 2)}
            <div className="pu-device-text">
              <strong><Video size={16} aria-hidden /> Camera</strong>
              {status(cameraCheck, snapshot.faceCheck === 'on' ? 'Thấy khuôn mặt' : 'Đã bật', 'Đang bật camera…')}
            </div>
            {snapshot.camera === 'on' && (
              <StreamPreview stream={controller.cameraStream} version={snapshot.streamVersion} label="Xem trước camera" mirrored />
            )}
            {stepButton(cameraCheck, snapshot.camera === 'on' ? 'Đổi camera' : 'Bật camera', () => void controller.requestCamera())}
          </div>

          <div id={micCheck.id} tabIndex={-1} className={stepClass(micCheck)}>
            {stepMark(micCheck, 3)}
            <div className="pu-device-text">
              <strong><Mic size={16} aria-hidden /> Micro</strong>
              {status(micCheck, 'Đã bật', 'Đang bật micro…')}
            </div>
            {snapshot.mic === 'on' && <MicMeter level={snapshot.micLevel} />}
            {stepButton(micCheck, snapshot.mic === 'on' ? 'Kiểm tra lại' : 'Bật micro', () => void controller.requestMic())}
          </div>

          <section className="pu-rules" aria-labelledby={`${checkId}-rules`}>
            <h2 id={`${checkId}-rules`}>Quy chế</h2>
            <ul>
              <li><Video size={15} aria-hidden />Ghi màn hình, camera, micro. Chỉ người chấm xem.</li>
              <li><LogOut size={15} aria-hidden />Rời trang, sao chép, dán đều được ghi lại.</li>
              <li><Volume2 size={15} aria-hidden />Máy nhắc bằng giọng nói khi có bất thường.</li>
              <li><Upload size={15} aria-hidden />Bài làm tự lưu trên máy này.</li>
            </ul>
          </section>

        </div>

        <div className="pu-check-side">
          <section className="pu-exam-summary" aria-label="Thông tin bài">
            <span className="pu-summary-code">{course.code} · {levelName(course.tier)}</span>
            <strong>{displayTitle(course.title)}</strong>
            <dl>
              <div><dt>Đề</dt><dd>{props.choiceCount > 0 ? `${props.choiceCount} trắc nghiệm + tự luận` : 'Tự luận'}</dd></div>
              <div>
                <dt>Đạt</dt>
                <dd>{props.choiceCount > 0 ? `Đúng ≥ ${Math.min(props.choicePassMark, props.choiceCount)}/${props.choiceCount}, tự luận đạt` : 'Tự luận đạt'}</dd>
              </div>
              <div><dt>Thời gian</dt><dd>Không giới hạn</dd></div>
              <div><dt>Lần nộp</dt><dd>{attempt}</dd></div>
              {props.retryNote && <div><dt>Chưa đạt</dt><dd>{props.retryNote}</dd></div>}
              {props.reviewer && <div><dt>Người chấm</dt><dd>{props.reviewer.name}</dd></div>}
            </dl>
          </section>

          <div className="pu-check-decide">
            <label id={commitmentCheck.id} className="pu-commit">
              <input type="checkbox" checked={props.agree} onChange={(event) => props.onAgree(event.target.checked)} />
              <span>Tôi đồng ý để hệ thống ghi màn hình, camera và micro khi làm bài, tôi tự làm bài và tuân thủ quy chế.</span>
            </label>

            <section ref={noticeRef}
              className={`pu-preflight-notice ${canStart || (supported && !next) ? 'is-complete' : ''} ${nudging && !canStart ? 'is-nudged' : ''}`}
              aria-label="Điều kiện bắt đầu làm bài">
              <div className="pu-preflight-copy" id={statusId} role="status" aria-atomic="true">
                <strong>
                  {next?.pending ? <Clock3 size={16} aria-hidden /> : supported && !next ? <CheckCircle2 size={16} aria-hidden /> : <AlertTriangle size={16} aria-hidden />}
                  {!supported ? 'Trình duyệt không hỗ trợ' : next ? `Còn ${missing.length} bước` : 'Sẵn sàng'}
                </strong>
                {supported && next?.pending && <p>Đang chờ {next.label.toLowerCase()}: xem hộp thoại của trình duyệt.</p>}
                {supported && next?.needsAttention && <p>{next.hint}</p>}
              </div>

              {supported && missing.length > 0 && (
                <ul className="pu-checklist-chips" aria-label="Các bước còn thiếu">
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

              <button
                type="button"
                className={`pu-start-btn ${canStart ? 'is-ready' : 'is-waiting'}`}
                aria-busy={starting || undefined}
                aria-describedby={statusId}
                onClick={tryStart}
              >
                <span>{starting ? 'Đang bắt đầu…' : 'Bắt đầu làm bài'}</span>
                {!starting && <ArrowRight size={16} aria-hidden="true" />}
              </button>
            </section>
            {props.startError && <div className="pu-notice warning" role="alert">{props.startError}</div>}
          </div>
        </div>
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
      <span>{alert ? FACE_ALERT_TEXT[alert] : 'Phát hiện khuôn mặt'}</span>
      <b>{text}</b>
    </div>
  );
}

const VOICE_KEY = 'dt-exam-voice';

/** Đọc to lời nhắc khi có bất thường (bật mặc định, người làm bài tắt được; lựa chọn nhớ trên máy). */
function useVoiceAlerts(snapshot: ProctorSnapshot) {
  const [supported] = useState(voiceAlertsSupported);
  const [speaker] = useState<Speaker | null>(() => (supported ? browserSpeaker() : null));
  const [alerts] = useState(() => (speaker ? new VoiceAlerts(speaker) : null));
  const [enabled, setEnabled] = useState(() => {
    try {
      return localStorage.getItem(VOICE_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const latest = useRef(snapshot);

  useEffect(() => {
    latest.current = snapshot;
    alerts?.update(snapshot, enabled);
  }, [alerts, snapshot, enabled]);

  // Nhắc lại khi bất thường còn kéo dài (không thấy mặt, đang rời trang, bài đang khóa…).
  useEffect(() => {
    if (!alerts || !enabled) return;
    const timer = setInterval(() => alerts.update(latest.current, true), 1000);
    return () => clearInterval(timer);
  }, [alerts, enabled]);

  useEffect(() => () => speaker?.cancel(), [speaker]);

  const toggle = () => {
    const next = !enabled;
    if (!next) speaker?.cancel();
    try {
      localStorage.setItem(VOICE_KEY, next ? 'on' : 'off');
    } catch {
      // ignore
    }
    setEnabled(next);
  };
  return { supported, enabled, toggle };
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
  essayError = false,
  onJumpQuestion,
  onJumpEssay,
}: {
  controller: ProctorController;
  snapshot: ProctorSnapshot;
  questions?: PulseExamQuestion[];
  answers?: Record<string, string>;
  essayDone?: boolean;
  /** Phần tự luận đang có lỗi chặn nộp bài (chép lại đề). */
  essayError?: boolean;
  onJumpQuestion?: (qId: string) => void;
  onJumpEssay?: () => void;
}) {
  const screenOff = snapshot.lockReasons.includes('SCREEN');
  const answeredCount = questions.filter((q) => answers[q.questionId]).length;
  const voice = useVoiceAlerts(snapshot);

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
      {voice.supported && (
        <div className="pu-proctor-row">
          {voice.enabled ? <Volume2 size={17} aria-hidden /> : <VolumeX size={17} aria-hidden />}
          <span>Nhắc bằng giọng nói</span>
          <button type="button" className="pu-proctor-switch" aria-pressed={voice.enabled} onClick={voice.toggle}>
            {voice.enabled ? 'Đang bật' : 'Đã tắt'}
          </button>
        </div>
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
              className={`pu-q-btn pu-q-essay ${essayError ? 'is-error' : essayDone ? 'is-done' : ''}`}
              title={`Tự luận: ${essayError ? 'Đang chép lại đề bài' : essayDone ? 'Đã viết' : 'Chưa đủ điều kiện'}`}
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
