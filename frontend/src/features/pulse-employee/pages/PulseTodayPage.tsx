import { Link, Navigate } from 'react-router-dom';
import {
  Clock,
  Compass,
  UserX,
  ArrowRight,
} from 'lucide-react';
import heroBgArt from '@/assets/pulse/enterprise-hero-bg.jpg';
import { MyAssessmentStrip } from '@/features/post-assessment/components/MyAssessmentStrip';
import { usePulseOverview } from '@/hooks/use-pulse';
import { useIsEnterpriseTrial } from '@/hooks/use-trial-program';
import type { PulseOverview } from '@/services/pulse.service';
import { Bar, Empty, LoadError, PageSkeleton, PuLink } from '../components/ui';
import { CourseAction } from '../components/roadmap';
import { DomainJourney } from '../components/DomainJourney';
import { showsProgress } from '../lib/course-state';
import { levelName, pulseErrorMessage } from '../lib/labels';
import { nextStepView, stepAction, stepReason, submittedPath } from '../lib/next-step';
import { PULSE_PATHS } from '../lib/paths';

/**
 * Hôm nay (EM-01)
 * - Đầu trang: lời chào và "Việc tiếp theo" (overview.nextSteps: nộp bài cuối → học tiếp → kiểm tra đầu vào → bắt đầu học),
 *   để người mới vào biết ngay phải bấm gì.
 * - Không hiển thị mã khóa học (M1-F…) cho nhân viên: chỉ tên khóa và cấp độ.
 * - Bài đang chờ chấm: mỗi tên khóa mở thẳng trang bài đã nộp (bài cuối khóa / bài đánh giá đầu vào).
 * - Hành trình tới chuẩn vị trí (DomainJourney): tổng khóa bắt buộc đã đạt, huy hiệu lĩnh vực, mỗi lĩnh vực một đường
 *   Cơ bản → mức cần đạt có hiệu ứng; mỗi đường mở đúng lĩnh vực trên Lộ trình.
 */
export function PulseTodayPage() {
  const { data, isLoading, error, refetch } = usePulseOverview();
  const trial = useIsEnterpriseTrial();

  if (isLoading) return <PageSkeleton blocks={[200, 240, 500]} />;
  if (error || !data) return <LoadError message={pulseErrorMessage(error, 'Không tải được không gian học của bạn.')} onRetry={() => refetch()} />;
  // Doanh nghiệp dùng thử chưa có khung năng lực: một trang Học thử duy nhất (Lộ trình).
  if (data.awaitingFramework || (trial && (!data.hasPosition || !data.hasTargets))) return <Navigate to={PULSE_PATHS.path} replace />;
  if (!data.hasPosition || !data.hasTargets) return <><MyAssessmentStrip /><NoPath overview={data} /></>;

  return (
    <div className="pu-home">
      {/* 1. Hero Banner tối giản với ảnh nền trừu tượng cao cấp */}
      <EnterpriseHeroBanner overview={data} />

      {/* Bài đánh giá sau học còn phải nộp (Đánh giá sau học); không có thì không hiện gì */}
      <MyAssessmentStrip enabled={!trial} />

      {/* 2. Bài đang chờ chấm: link thẳng tới bài đã nộp */}
      <ReviewQueueSection overview={data} />

      {/* 3. Hành trình tới chuẩn vị trí: một đường mỗi lĩnh vực, Cơ bản → mức vị trí cần đạt */}
      <DomainJourney overview={data} />
    </div>
  );
}

const todayDateString = () =>
  new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' }).format(new Date());

function toSentenceCase(str: string): string {
  if (!str) return '';
  const s = str.trim();
  if (s === s.toUpperCase() && s.length > 3) {
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  }
  return s;
}

/* ── 1. Enterprise Hero Banner (Ảnh nền + Text tối giản) ───────────────── */
function EnterpriseHeroBanner({ overview }: { overview: PulseOverview }) {
  const { person } = overview;
  const position = person.positionName ?? 'Chuyên viên Kế toán tài chính';
  const deptRaw = person.departmentName?.trim();
  const dept = deptRaw
    ? deptRaw.toLowerCase().startsWith('phòng')
      ? deptRaw
      : `Phòng ${deptRaw}`
    : 'Phòng ban';

  return (
    <header className="pu-enterprise-hero-wrap" data-tour="emp-today-header">
      <div
        className="pu-enterprise-hero-bg"
        style={{ backgroundImage: `url(${heroBgArt})` }}
        aria-hidden="true"
      />
      <div className="pu-enterprise-hero-overlay" aria-hidden="true" />

      <div className="pu-enterprise-hero-inner">
        <div className="pu-hero-greeting">
          <div className="pu-hero-badge-group">
            <span className="pu-hero-chip date">{todayDateString()}</span>
            <span className="pu-hero-chip dept">{dept}</span>
          </div>

          <h1 className="pu-hero-main-title">
            <span className="pu-hero-greeting-prefix">Chào,</span>
            <span className="pu-hero-name-highlight">
              {person.fullName || 'bạn'}
            </span>
          </h1>

          <p className="pu-hero-main-subtitle">
            Lộ trình phát triển năng lực số cho vị trí <strong>{position}</strong>
          </p>
        </div>

        <NextStepPanel overview={overview} />
      </div>
    </header>
  );
}

/* ── 1b. Việc tiếp theo ────────────────────────────────────────────────── */
function NextStepPanel({ overview }: { overview: PulseOverview }) {
  const view = nextStepView(overview);

  return (
    <section className="pu-next-step" aria-labelledby="pu-next-step-label" data-tour="emp-next-step">
      <p id="pu-next-step-label" className="pu-next-step__label">Việc tiếp theo</p>

      {view.kind === 'step' ? (
        <>
          <h2 className="pu-next-step__course">{toSentenceCase(view.course.title)}</h2>
          <p className="pu-next-step__meta">{`${toSentenceCase(view.course.domainName)} · ${levelName(view.course.tier)}`}</p>
          <p className="pu-next-step__why">{stepReason(view.course)}</p>
          {view.course.slotStatus === 'IN_PROGRESS' && showsProgress(view.course) && view.course.progressPercent > 0 && (
            <div className="pu-next-step__progress">
              <Bar value={view.course.progressPercent} label={`Tiến độ học ${toSentenceCase(view.course.title)}`} />
              <span>{`${view.course.progressPercent}% đã học`}</span>
            </div>
          )}
          <div className="pu-next-step__cta">
            <CourseAction course={view.course} />
          </div>
          {view.later.length > 0 && (
            <div className="pu-next-step__later">
              <span className="pu-next-step__later-label">Sau đó</span>
              <ul>
                {view.later.map((course) => {
                  const action = stepAction(course);
                  return (
                    <li key={course.courseId}>
                      <Link to={action.to}>
                        <span>{toSentenceCase(course.title)}</span>
                        <small>{action.label}</small>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      ) : view.kind === 'waiting' ? (
        <>
          <h2 className="pu-next-step__course">{`${view.count} bài đang chờ chấm`}</h2>
          <p className="pu-next-step__why">
            {overview.reviewer?.name
              ? `${overview.reviewer.name} sẽ chấm và báo kết quả cho bạn. Trong lúc chờ, bạn không cần làm gì thêm.`
              : 'Người đánh giá sẽ chấm và báo kết quả cho bạn. Trong lúc chờ, bạn không cần làm gì thêm.'}
          </p>
        </>
      ) : view.kind === 'done' ? (
        <>
          <h2 className="pu-next-step__course">Bạn đã đạt mọi mức vị trí yêu cầu</h2>
          <p className="pu-next-step__why">Muốn học thêm thì xem các khóa học vượt trên lộ trình.</p>
          <div className="pu-next-step__cta">
            <PuLink to={PULSE_PATHS.path} kind="outline" small>Xem lộ trình</PuLink>
          </div>
        </>
      ) : view.kind === 'blocked' ? (
        <>
          <h2 className="pu-next-step__course">
            {view.reason === 'purchase' ? 'Khóa tiếp theo chưa được công ty mua' : 'Khóa tiếp theo đang được công ty duyệt'}
          </h2>
          <p className="pu-next-step__why">Khóa sẽ mở ngay khi sẵn sàng; bạn sẽ nhận được thông báo.</p>
        </>
      ) : (
        <>
          <h2 className="pu-next-step__course">Xem lộ trình của bạn</h2>
          <div className="pu-next-step__cta">
            <PuLink to={PULSE_PATHS.path} kind="outline" small>Mở lộ trình</PuLink>
          </div>
        </>
      )}
    </section>
  );
}

/* ── 2. Bài đang chờ chấm ──────────────────────────────────────────────── */
function ReviewQueueSection({ overview }: { overview: PulseOverview }) {
  const waiting = overview.courses.filter((c) => c.slotStatus === 'PRE_REVIEW' || c.slotStatus === 'IN_REVIEW');

  if (waiting.length === 0) return null;

  return (
    <section className="pu-review-queue-widget" aria-label="Bài đang chờ chấm">
      <div className="pu-review-queue-info">
        <div className="pu-review-queue-icon-wrap" aria-hidden="true">
          <Clock size={18} />
        </div>
        <div className="pu-review-queue-text">
          <div className="pu-review-queue-head">
            <strong>{waiting.length} bài thi đang chờ chấm</strong>
          </div>
          <p className="pu-review-queue-desc">
            Bấm vào tên khóa để xem bài đã nộp và tiêu chí chấm.
          </p>
        </div>
      </div>

      <div className="pu-review-queue-chips">
        {waiting.map((c) => (
          <Link
            key={c.courseId}
            to={submittedPath(c)}
            className="pu-review-chip-btn"
            title={`Xem bài đã nộp: ${c.title}`}
          >
            <span className="pu-review-chip-title">{toSentenceCase(c.title)}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        ))}
      </div>
    </section>
  );
}

/* ── Empty State ──────────────────────────────────────────────────────── */
function NoPath({ overview }: { overview: PulseOverview }) {
  return (
    <Empty
      icon={overview.hasPosition ? <Compass size={24} /> : <UserX size={24} />}
      title={overview.hasPosition ? 'Vị trí của bạn chưa có lộ trình' : 'Bạn chưa được gán vị trí công việc'}
    >
      {overview.hasPosition
        ? `Chủ doanh nghiệp chưa công bố yêu cầu năng lực cho vị trí ${overview.person.positionName ?? ''}, hoặc chưa mở lĩnh vực nào cho phòng ban của bạn. Lộ trình sẽ hiện khi được thiết lập.`
        : 'Lộ trình học đi theo phòng ban và vị trí của bạn. Hãy liên hệ ban quản trị để được xếp vào đúng vị trí.'}
    </Empty>
  );
}
