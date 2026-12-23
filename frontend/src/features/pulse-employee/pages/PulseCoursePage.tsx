import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  FileText,
  GraduationCap,
  HelpCircle,
  Lock,
  PlayCircle,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import { usePulseCourse } from '@/hooks/use-pulse';
import type { PulseCourseDetail, PulseFinalStatus } from '@/services/pulse.service';
import { LoadError, PageSkeleton } from '../components/ui';
import { pad2, pulseErrorMessage } from '../lib/labels';
import { PULSE_PATHS } from '../lib/paths';
import { contentSwitch, contentSwitchText } from '../lib/content-switch';
import { reviewText } from '../lib/research-review';
import '@/features/platform/pulse-catalog.css';
import '../pulse-skip-test.css';

/**
 * Chuyển đổi tiêu đề viết in hoa toàn bộ (ALL-CAPS) thành Sentence case thanh lịch
 * Khắc phục triệt để lỗi đâm dấu tiếng Việt trên các ký tự hoa lớn (Ạ, Ự, Ậ...)
 */
function toSentenceCase(str: string): string {
  if (!str) return '';
  const trimmed = str.trim();
  const isAllUpper = trimmed === trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase();
  if (!isAllUpper) return trimmed;
  const lower = trimmed.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** A final that was sent: the server still says the next step is FINAL, so the page reads where the paper stands. */
const HELP_AFTER_FINAL = { badge: 'Cần hỗ trợ', hint: 'Bài cuối khóa cần hỗ trợ', text: 'Người hướng dẫn sẽ sắp xếp hỗ trợ trước khi lộ trình tiếp tục.', link: 'Xem nhận xét' };
const FINAL_SENT: Partial<Record<PulseFinalStatus, typeof HELP_AFTER_FINAL>> = {
  PENDING: { badge: 'Chờ chấm', hint: 'Đã nộp bài cuối khóa', text: 'Bài đánh giá cuối khóa đã nộp và đang chờ chấm. Kết quả và nhận xét hiện ở đây khi chấm xong.', link: 'Xem bài đã nộp' },
  RETRY_WAIT: { badge: 'Chờ lần nộp cuối', hint: 'Chờ mở lần nộp cuối', text: 'Lần nộp đầu chưa đạt. Xem nhận xét và chờ mở lần nộp cuối.', link: 'Xem nhận xét' },
  FLAGGED: HELP_AFTER_FINAL,
  DEADLINE_MISSED: HELP_AFTER_FINAL,
};

/**
 * PulseCoursePage — Chi tiết Khóa học & Đề cương
 * Nâng cấp theo Phương án 1 (Sequential Timeline Stepper):
 * 1. Tiêu đề Canvas thanh thoát viết trực tiếp trên nền (loại bỏ Hero hộp đen cồng kềnh)
 * 2. Thẻ Tiến độ & Hành động Trọng tâm (Tiến độ % + CTA ưu tiên)
 * 3. Lộ trình Học tập Tuần tự Dọc (Timeline 01 -> 02 -> 03 -> Chặng đích: Kỳ thi Proctored)
 * 4. Chuẩn Brand Blue (#1e40af), Zero emoji, icon SVG vector chuyên nghiệp
 */
export function PulseCoursePage() {
  const { courseId } = useParams<{ courseId: string }>();
  const { data, isLoading, error, refetch } = usePulseCourse(courseId);

  if (isLoading) return <PageSkeleton blocks={[120, 240, 420]} />;
  if (error || !data) {
    return <LoadError message={pulseErrorMessage(error, 'Không tải được khóa học.')} onRetry={() => refetch()} />;
  }

  return <CourseView detail={data} />;
}

function CourseView({ detail }: { detail: PulseCourseDetail }) {
  const { course, modules } = detail;
  const passed = modules.filter((m) => m.passed).length;
  const firstOpen = modules.find((m) => !m.passed);
  const approved = course.approved;
  const switchInfo = contentSwitch(course.contentSwitchAt);
  const viaPre = course.approvedVia === 'PRE_ASSESSMENT';
  const preAssessmentPath = PULSE_PATHS.preAssessment(course.courseId);
  const formattedTitle = toSentenceCase(course.title);

  // Trạng thái hành động. A course just bought waits for the company's R&D: nothing to do until it opens.
  const inReview = Boolean(course.reviewPendingSince) && !approved;
  const canPreAssess = !inReview && (course.preStatus === 'REQUIRED' || detail.nextAction === 'PRE_ASSESSMENT');
  const isPrePending = course.preStatus === 'PENDING' || detail.nextAction === 'PRE_REVIEW';
  const finalSent = approved ? undefined : FINAL_SENT[course.finalStatus];
  const isFinalReady = !finalSent
    && (detail.nextAction === 'FINAL' || (!approved && passed === modules.length && modules.length > 0));
  // Bài kiểm tra vượt học: đạt thì mọi mô-đun tính là đã qua và bài cuối khóa mở.
  const skip = detail.skipTest;
  const skipPassed = skip?.status === 'PASSED';
  const skipOpen = skip?.status === 'AVAILABLE' || skip?.status === 'IN_PROGRESS';
  const skipPath = PULSE_PATHS.skipTest(course.courseId);

  return (
    <div className="pu-course-wrap">
      {/* ── 1. Tiêu đề Canvas Tinh gọn (Viết trực tiếp trên nền) ────────── */}
      <header className="pu-c-header-block">
        <nav className="pu-c-breadcrumb" aria-label="Điều hướng lộ trình">
          <Link to={PULSE_PATHS.path} className="pu-c-back-link">
            <ArrowLeft size={14} />
            <span>Lộ trình năng lực</span>
          </Link>
          <ChevronRight size={13} className="pu-c-bc-separator" aria-hidden />
          <span className="pu-c-bc-domain">{detail.domain.name}</span>
        </nav>

        <h1 className="pu-c-main-title">{formattedTitle}</h1>
      </header>

      {/* New content was applied while this employee was half-way: the day they move to it unless they finish first. */}
      {!approved && switchInfo && (
        <p className={`pu-notice${switchInfo.urgent ? ' warning' : ''}`} role="status">{contentSwitchText(switchInfo, course.contentSwitchKeepsProgress)}</p>
      )}

      {/* The company's R&D wrote the course itself; its practice guidance is the only thing shown apart. */}
      {detail.enterpriseContent?.practice && (
        <section className="pu-c-summary-card" aria-label="Hướng dẫn thực hành tại doanh nghiệp">
          <div className="min-w-0 space-y-2 p-4">
            <h2 className="text-base font-bold">Hướng dẫn thực hành tại doanh nghiệp</h2>
            <p className="whitespace-pre-wrap break-words text-sm">{detail.enterpriseContent.practice}</p>
          </div>
        </section>
      )}

      {/* ── 2. Thẻ Tiến độ & Hành động Trọng tâm ───────────────────────── */}
      <section className="pu-c-summary-card" aria-label="Tiến độ và bước tiếp theo">
        {/* Tiến độ học tập (trái) & Khối CTA hành động (phải) */}
        <div className="pu-c-action-col">
          <div className="pu-c-progress-box">
            <div className="pu-c-prog-head">
              <span className="pu-c-prog-label">Tiến độ học tập</span>
              <span className="pu-c-prog-count">{passed}/{modules.length} mô-đun</span>
            </div>
            <div className="pu-c-prog-bar-wrap">
              <div
                className="pu-c-prog-bar-fill"
                style={{
                  width: `${course.progressPercent}%`,
                  backgroundColor: course.progressPercent >= 100 || approved ? '#059669' : '#1e40af',
                }}
              />
            </div>
            <div className="pu-c-prog-sub">
              <span className="pu-c-prog-pct">{course.progressPercent}%</span>
              <span className="pu-c-prog-hint">
                {approved
                  ? 'Đã hoàn tất toàn bộ khóa học'
                  : finalSent
                  ? finalSent.hint
                  : isFinalReady
                  ? 'Đã sẵn sàng làm bài đánh giá cuối khóa'
                  : 'Đạt bài kiểm tra từng mô-đun để mở khóa bài đánh giá'}
              </span>
            </div>
          </div>

          {/* Contextual Action CTA */}
          <div className="pu-c-action-box">
            {approved ? (
              <div className="pu-c-action-done">
                <div className="pu-c-act-head">
                  <span className="pu-c-act-kicker">Trạng thái</span>
                  <span className="pu-c-act-badge done">
                    <Check size={11} strokeWidth={3} /> Đã hoàn thành
                  </span>
                </div>
                <p className="pu-c-action-text">
                  {viaPre
                    ? 'Khóa học được công nhận đạt chuẩn qua bài đánh giá đầu vào.'
                    : 'Khóa học đã được công nhận đạt chuẩn và đồng bộ vào hồ sơ năng lực.'}
                </p>
                <div className="pu-c-action-btns">
                  <Link
                    to={viaPre ? preAssessmentPath : PULSE_PATHS.final(course.courseId)}
                    className="pu-c-btn-secondary"
                  >
                    <span>Xem kết quả đánh giá</span>
                  </Link>
                  {modules[0] && (
                    <Link
                      to={PULSE_PATHS.module(course.courseId, modules[0].moduleId)}
                      className="pu-c-btn-outline"
                    >
                      <span>Xem lại nội dung học</span>
                    </Link>
                  )}
                </div>
              </div>
            ) : inReview ? (
              <div className="pu-c-action-waiting">
                <div className="pu-c-act-head">
                  <span className="pu-c-act-kicker">Trạng thái</span>
                  <span className="pu-c-act-badge waiting">Chờ duyệt nội dung</span>
                </div>
                <p className="pu-c-action-text">{reviewText()} Bạn xem trước được đề cương bên dưới.</p>
              </div>
            ) : canPreAssess ? (
              <div className="pu-c-action-pretest">
                <div className="pu-c-act-head">
                  <span className="pu-c-act-kicker">Bắt buộc trước khi học</span>
                  <span className="pu-c-act-badge pretest">Kiểm tra đầu vào</span>
                </div>
                <p className="pu-c-action-text">
                  {skip && skip.questionCount > 0
                    ? `Làm bài kiểm tra đầu vào: ${skip.questionCount} câu trắc nghiệm trong ${skip.timeLimitMinutes} phút, tự chấm, chỉ một lần. Đúng từ ${skip.passMark} câu (${skip.passPercent}%) thì bỏ qua phần học và mở ngay bài đánh giá cuối khóa; chưa đạt thì học tuần tự từng mô-đun.`
                    : 'Làm bài kiểm tra đầu vào trắc nghiệm (tự chấm, chỉ một lần). Đạt 80% thì bỏ qua phần học và mở ngay bài đánh giá cuối khóa; chưa đạt thì học tuần tự từng mô-đun.'}
                </p>
                <div className="pu-c-action-btns">
                  <Link to={skipPath} className="pu-c-btn-primary">
                    <Zap size={14} />
                    <span>{skip?.status === 'IN_PROGRESS' ? 'Tiếp tục bài kiểm tra đầu vào' : 'Làm bài kiểm tra đầu vào'}</span>
                    <ChevronRight size={14} />
                  </Link>
                </div>
              </div>
            ) : isPrePending ? (
              <div className="pu-c-action-waiting">
                <div className="pu-c-act-head">
                  <span className="pu-c-act-kicker">Trạng thái đánh giá</span>
                  <span className="pu-c-act-badge waiting">Chờ xác nhận</span>
                </div>
                <p className="pu-c-action-text">
                  Bài kiểm tra đầu vào đã nộp thành công và đang chờ xác nhận kết quả đánh giá kèm bản ghi giám sát.
                </p>
                <div className="pu-c-action-btns">
                  <Link to={preAssessmentPath} className="pu-c-btn-secondary">
                    <span>Xem lại bài đã nộp</span>
                  </Link>
                </div>
              </div>
            ) : finalSent ? (
              <div className="pu-c-action-waiting">
                <div className="pu-c-act-head">
                  <span className="pu-c-act-kicker">Chặng cuối</span>
                  <span className="pu-c-act-badge waiting">{finalSent.badge}</span>
                </div>
                <p className="pu-c-action-text">{finalSent.text}</p>
                <div className="pu-c-action-btns">
                  <Link to={PULSE_PATHS.final(course.courseId)} className="pu-c-btn-secondary">
                    <span>{finalSent.link}</span>
                  </Link>
                </div>
              </div>
            ) : isFinalReady ? (
              <div className="pu-c-action-final">
                <div className="pu-c-act-head">
                  <span className="pu-c-act-kicker">Chặng cuối</span>
                  <span className="pu-c-act-badge final">Sẵn sàng</span>
                </div>
                <p className="pu-c-action-text">
                  {skipPassed
                    ? 'Bạn đã đạt bài kiểm tra đầu vào nên toàn bộ mô-đun được tính là hoàn thành. Hãy thực hiện bài đánh giá cuối khóa có giám sát để hoàn tất khóa học.'
                    : 'Bạn đã hoàn thành toàn bộ bài kiểm tra của các mô-đun. Hãy thực hiện bài đánh giá cuối khóa có giám sát để hoàn tất khóa học.'}
                </p>
                <div className="pu-c-action-btns">
                  <Link to={PULSE_PATHS.final(course.courseId)} className="pu-c-btn-primary final">
                    <GraduationCap size={15} />
                    <span>Làm bài đánh giá cuối khóa ngay</span>
                    <ChevronRight size={14} />
                  </Link>
                </div>
              </div>
            ) : detail.nextModuleId ? (
              <div className="pu-c-action-study">
                <div className="pu-c-act-head">
                  <span className="pu-c-act-kicker">Mô-đun tiếp theo</span>
                  <span className="pu-c-act-badge current">Cần học</span>
                </div>
                <p className="pu-c-action-text">
                  {passed > 0
                    ? `Tiếp tục bài học Mô-đun ${pad2(firstOpen ? firstOpen.index + 1 : 1)} để hoàn thành mục tiêu học tập.`
                    : 'Bắt đầu Mô-đun 01 để xây dựng nền tảng kiến thức chuyên môn.'}
                </p>
                <div className="pu-c-action-btns">
                  <Link
                    to={PULSE_PATHS.module(course.courseId, detail.nextModuleId)}
                    className="pu-c-btn-primary"
                  >
                    <PlayCircle size={14} />
                    <span>{passed > 0 ? 'Tiếp tục học ngay' : 'Bắt đầu Mô-đun 01'}</span>
                    <ChevronRight size={14} />
                  </Link>
                  {skipOpen && (
                    <Link to={skipPath} className="pu-c-btn-secondary">
                      <Zap size={14} />
                      <span>{skip?.status === 'IN_PROGRESS' ? 'Tiếp tục kiểm tra đầu vào' : 'Kiểm tra đầu vào'}</span>
                    </Link>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* ── 3. Lộ trình Học tập Tuần tự Dọc (Sequential Stepper) ───────── */}
      <section className="pu-c-timeline-section" aria-label="Lộ trình học tập">
        {skip && (skipOpen || skipPassed || skip.status === 'EXHAUSTED') && (
          <SkipTestCard skipPath={skipPath} test={skip} />
        )}

        <div className="pu-c-timeline-flow">
          {modules.map((module) => {
            const isNext = module.moduleId === firstOpen?.moduleId;
            const preview = course.access === 'PREVIEW';
            const isPassed = module.passed;
            const isLocked = !module.viewable || (!module.unlocked && !preview && !isPassed);

            return (
              <div
                key={module.moduleId}
                className={`pu-c-timeline-step ${
                  isPassed ? 'passed' : isNext ? 'current' : isLocked ? 'locked' : 'ready'
                }`}
              >
                {/* Trục chỉ báo Node & Đường kẻ nối dọc */}
                <div className="pu-c-step-track">
                  <div className="pu-c-step-node">
                    {isPassed ? (
                      <Check size={14} strokeWidth={3} className="text-emerald-700" />
                    ) : isNext ? (
                      <span className="pu-c-node-pulse" />
                    ) : isLocked ? (
                      <Lock size={12} className="text-slate-400" />
                    ) : (
                      <span className="pu-c-node-dot" />
                    )}
                  </div>
                  <div className="pu-c-step-line" />
                </div>

                {/* Thẻ Nội dung Mô đun */}
                <article className="pu-c-step-card">
                  <div className="pu-c-card-main-info">
                    <div className="pu-c-card-kicker-row">
                      <span className="pu-c-card-kicker">Mô-đun {pad2(module.index + 1)}</span>
                      <span
                        className={`pu-c-step-status ${
                          isPassed
                            ? 'passed'
                            : isNext
                            ? 'current'
                            : isLocked
                            ? 'locked'
                            : 'ready'
                        }`}
                      >
                        {isPassed ? (
                          <>
                            <Check size={11} strokeWidth={3} />
                            <span>Đã đạt</span>
                          </>
                        ) : isNext ? (
                          <>
                            <PlayCircle size={11} />
                            <span>Đang học</span>
                          </>
                        ) : isLocked ? (
                          <>
                            <Lock size={10} />
                            <span>Theo thứ tự</span>
                          </>
                        ) : (
                          <span>Sẵn sàng</span>
                        )}
                      </span>
                    </div>

                    <h3 className="pu-c-step-title">{toSentenceCase(module.title)}</h3>

                    {module.description && (
                      <p className="pu-c-step-desc">{module.description}</p>
                    )}

                    {/* Thông số bài giảng */}
                    <div className="pu-c-step-meta">
                      <span className="pu-c-step-meta-item">
                        <FileText size={13} className="text-slate-500" />
                        <span>{module.slideCount} trang bài học</span>
                      </span>
                      {module.estimatedMinutes && (
                        <>
                          <span className="pu-c-meta-dot" />
                          <span className="pu-c-step-meta-item">
                            <Clock size={13} className="text-slate-500" />
                            <span>~{module.estimatedMinutes} phút</span>
                          </span>
                        </>
                      )}
                      {module.hasQuiz && (
                        <>
                          <span className="pu-c-meta-dot" />
                          <span className="pu-c-step-meta-item">
                            <HelpCircle size={13} className="text-slate-500" />
                            <span>
                              {module.quizBankQuestionCount != null
                                ? `Ngân hàng ${module.quizBankQuestionCount} câu · `
                                : ''}
                              Làm {module.quizQuestionCount} câu ôn tập
                            </span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Cột Hành động của Thẻ */}
                  <div className="pu-c-card-action-side">
                    {module.viewable && !isLocked ? (
                      <Link
                        to={PULSE_PATHS.module(course.courseId, module.moduleId)}
                        className={`pu-c-step-btn ${
                          isNext || (!isPassed && !isLocked) ? 'primary' : 'outline'
                        }`}
                      >
                        {preview ? (
                          <span>Xem trang mẫu →</span>
                        ) : isPassed ? (
                          <>
                            <RotateCcw size={12} />
                            <span>Xem lại bài học</span>
                          </>
                        ) : (
                          <>
                            <span>Vào học mô-đun</span>
                            <ChevronRight size={13} />
                          </>
                        )}
                      </Link>
                    ) : (
                      <div className="pu-c-step-locked-hint">
                        <Lock size={12} />
                        <span>{preview ? 'Mở khi doanh nghiệp mua khóa' : `Hoàn thành Mô-đun ${pad2(module.index)} để mở`}</span>
                      </div>
                    )}
                  </div>
                </article>
              </div>
            );
          })}

          {/* Chặng Đích: Kỳ thi cuối khóa (Final Milestone Node) */}
          <div
            className={`pu-c-timeline-step final-milestone ${
              approved ? 'passed' : isFinalReady || finalSent ? 'current' : 'pending'
            }`}
          >
            <div className="pu-c-step-track">
              <div className="pu-c-step-node milestone">
                <GraduationCap size={16} />
              </div>
            </div>

            <article className="pu-c-step-card milestone">
              <div className="pu-c-card-main-info">
                <div className="pu-c-card-kicker-row">
                  <span className="pu-c-card-kicker milestone">Chặng đích cuối khóa</span>
                  <span
                    className={`pu-c-step-status ${
                      approved ? 'passed' : isFinalReady || finalSent ? 'current' : 'locked'
                    }`}
                  >
                    {approved ? (
                      <>
                        <Check size={11} strokeWidth={3} />
                        <span>Đã công nhận năng lực</span>
                      </>
                    ) : finalSent ? (
                      <>
                        <Clock size={11} />
                        <span>{finalSent.badge}</span>
                      </>
                    ) : isFinalReady ? (
                      <>
                        <Sparkles size={11} />
                        <span>Sẵn sàng đánh giá</span>
                      </>
                    ) : (
                      <>
                        <Lock size={10} />
                        <span>
                          {skipOpen
                            ? `Mở sau khi xong ${modules.length} mô-đun hoặc đạt kiểm tra đầu vào`
                            : `Mở sau khi xong ${modules.length} mô-đun`}
                        </span>
                      </>
                    )}
                  </span>
                </div>

                <h3 className="pu-c-step-title">
                  Đánh giá năng lực cuối khóa (Proctored Final Assessment)
                </h3>
                <p className="pu-c-step-desc">
                  Bài đánh giá thực hiện trực tuyến có giám sát camera, mic và chia sẻ màn hình, chấm theo {detail.finalCriteria.length} tiêu chí thực hành:
                </p>

                <div className="pu-c-rubric-chips">
                  {detail.finalCriteria.map((c) => (
                    <span
                      key={c.number}
                      className={`pu-c-rubric-pill${c.isRequired ? ' is-required' : ''}`}
                    >
                      <strong>{c.number}.</strong>
                      <span>{c.title}</span>
                      {c.weightPercent != null && (
                        <em className="pu-c-rubric-weight">{c.weightPercent}%</em>
                      )}
                      {c.isRequired && (
                        <em className="pu-c-rubric-gate">Bắt buộc</em>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pu-c-card-action-side">
                {approved ? (
                  <Link
                    to={viaPre ? preAssessmentPath : PULSE_PATHS.final(course.courseId)}
                    className="pu-c-step-btn outline"
                  >
                    <span>Xem kết quả đánh giá</span>
                  </Link>
                ) : finalSent ? (
                  <Link to={PULSE_PATHS.final(course.courseId)} className="pu-c-step-btn outline">
                    <span>{finalSent.link}</span>
                  </Link>
                ) : isFinalReady ? (
                  <Link
                    to={PULSE_PATHS.final(course.courseId)}
                    className="pu-c-step-btn primary pulse"
                  >
                    <span>Làm bài đánh giá cuối khóa</span>
                    <ChevronRight size={13} />
                  </Link>
                ) : (
                  <div className="pu-c-step-locked-hint">
                    <Lock size={12} />
                    <span>Chưa mở bài đánh giá</span>
                  </div>
                )}
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* ── 4. Điều hướng Chân trang ──────────────────────────────────── */}
      <footer className="pu-c-footer-nav">
        <Link to={PULSE_PATHS.path} className="pu-c-footer-back">
          <ArrowLeft size={15} />
          <span>Quay lại Bản đồ Lộ trình Năng lực</span>
        </Link>
      </footer>
    </div>
  );
}

/** Tỉ lệ phần trăm (0–100) cho thanh điểm. */
function share(value: number, total: number): number {
  return total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0;
}

/** Thẻ "Kiểm tra vượt học" phía trên lộ trình mô-đun: làm bài trắc nghiệm tổng hợp để mở bài cuối khóa mà không học tuần tự. */
function SkipTestCard({ test, skipPath }: { test: NonNullable<PulseCourseDetail['skipTest']>; skipPath: string }) {
  const passed = test.status === 'PASSED';
  const inProgress = test.status === 'IN_PROGRESS';
  const exhausted = test.status === 'EXHAUSTED';
  const best = test.results.reduce<number | null>((max, r) => (max == null || r.score > max ? r.score : max), null) ?? 0;
  const failed = exhausted && !passed;
  return (
    <div className={`pu-c-skip-card${passed ? ' passed' : failed ? ' failed' : ''}`}>
      <div className="pu-c-skip-icon">
        {passed ? <Check size={20} strokeWidth={3} /> : failed ? <BookOpen size={20} /> : <Zap size={20} />}
      </div>
      <div className="pu-c-skip-body">
        <h3>
          {passed
            ? 'Đã đạt kiểm tra đầu vào'
            : failed
            ? 'Chưa đạt kiểm tra đầu vào'
            : 'Kiểm tra đầu vào — đạt để bỏ qua phần học'}
        </h3>
        <p>
          {passed
            ? 'Mọi mô-đun được tính là hoàn thành, bài đánh giá cuối khóa đã mở.'
            : failed
            ? `Học lần lượt ${test.moduleCount} mô-đun bên dưới để mở bài đánh giá cuối khóa.`
            : `${test.questionCount} câu trắc nghiệm · ${test.timeLimitMinutes} phút · đúng từ ${test.passMark} câu (${test.passPercent}%) là mở ngay bài cuối khóa. ${
                test.maxAttempts === 1 ? 'Chỉ làm 1 lần.' : `Còn ${test.attemptsLeft}/${test.maxAttempts} lượt.`
              }`}
        </p>
      </div>
      {failed && (
        <div className="pu-c-skip-score">
          <div className="pu-c-skip-score-value">
            <strong>
              {best}/{test.questionCount}
            </strong>{' '}
            câu đúng
          </div>
          <div className="pu-c-skip-score-bar" aria-hidden="true">
            <span className="fill" style={{ width: `${share(best, test.questionCount)}%` }} />
            <span className="mark" style={{ left: `${share(test.passMark, test.questionCount)}%` }} />
          </div>
          <div className="pu-c-skip-score-need">Cần {test.passMark} câu để đạt</div>
        </div>
      )}
      {!exhausted && (
        <Link to={skipPath} className={passed ? 'pu-c-btn-secondary' : 'pu-c-btn-primary'}>
          {passed ? (
            <span>Xem kết quả</span>
          ) : (
            <>
              <Zap size={14} />
              <span>{inProgress ? 'Tiếp tục làm bài' : 'Làm bài kiểm tra'}</span>
              <ChevronRight size={14} />
            </>
          )}
        </Link>
      )}
    </div>
  );
}
