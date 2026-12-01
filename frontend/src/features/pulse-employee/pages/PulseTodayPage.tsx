import { useId, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Clock,
  Compass,
  UserX,
  ArrowRight,
  TrendingUp,
  X,
} from 'lucide-react';
import heroBgArt from '@/assets/pulse/enterprise-hero-bg.jpg';
import { usePulseOverview } from '@/hooks/use-pulse';
import { useIsEnterpriseTrial } from '@/hooks/use-trial-program';
import type { PulseCourseSummary, PulseDomain, PulseOverview } from '@/services/pulse.service';
import { Empty, LoadError, PageSkeleton, PuLink } from '../components/ui';
import { levelName, pulseErrorMessage } from '../lib/labels';
import { PULSE_PATHS } from '../lib/paths';

/**
 * Hôm nay (EM-01) - Actionable Enterprise Dashboard
 * - Hero Banner: Ảnh nền trừu tượng công nghệ, thông điệp ngắn gọn, trực quan.
 * - Không hiển thị mã khóa học (M1-F…) cho nhân viên: chỉ tên khóa và cấp độ.
 * - Bài đang chờ chấm: mỗi tên khóa mở thẳng trang bài đã nộp (bài cuối khóa / bài đánh giá đầu vào).
 * - Competency Radar Chart + 6 Lĩnh vực: Biểu đồ Radar 6 góc đối chiếu trực quan năng lực vị trí.
 */
export function PulseTodayPage() {
  const { data, isLoading, error, refetch } = usePulseOverview();
  const trial = useIsEnterpriseTrial();

  if (isLoading) return <PageSkeleton blocks={[200, 240, 500]} />;
  if (error || !data) return <LoadError message={pulseErrorMessage(error, 'Không tải được không gian học của bạn.')} onRetry={() => refetch()} />;
  // Doanh nghiệp dùng thử chưa có khung năng lực: một trang Học thử duy nhất (Lộ trình).
  if (data.awaitingFramework || (trial && (!data.hasPosition || !data.hasTargets))) return <Navigate to={PULSE_PATHS.path} replace />;
  if (!data.hasPosition || !data.hasTargets) return <NoPath overview={data} />;

  return (
    <div className="pu-home">
      {/* 1. Hero Banner tối giản với ảnh nền trừu tượng cao cấp */}
      <EnterpriseHeroBanner overview={data} />

      {/* 2. Bài đang chờ chấm: link thẳng tới bài đã nộp */}
      <ReviewQueueSection overview={data} />

      {/* 3. Phân mục Tiến độ: Biểu đồ Radar 6 góc & Lưới 6 lĩnh vực */}
      <DomainRadarSection overview={data} />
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

function cleanDomainCode(code: string): string {
  if (!code) return '';
  return code.replace(/^TT02_D(\d+)$/, 'Lĩnh vực 0$1').replace(/^TT02_/, '');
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
        <div className="pu-hero-badge-group">
          <span className="pu-hero-chip date">{todayDateString()}</span>
          <span className="pu-hero-chip dept">{dept}</span>
        </div>

        <h1 className="pu-hero-main-title">
          <span className="pu-hero-greeting-prefix">Chào,</span>
          <span className="pu-hero-name-highlight">
            {person.fullName || 'bạn'}
          </span>
          <span className="pu-hero-growth-badge" title="Lộ trình phát triển năng lực số" aria-hidden="true">
            <TrendingUp size={16} strokeWidth={2.4} />
          </span>
        </h1>

        <p className="pu-hero-main-subtitle">
          Lộ trình phát triển năng lực số cho vị trí <strong>{position}</strong>
        </p>
      </div>
    </header>
  );
}

/* ── 2. Bài đang chờ chấm ──────────────────────────────────────────────── */
/** Trang bài đã nộp: bài cuối khóa (IN_REVIEW) hoặc bài đánh giá đầu vào cũ (PRE_REVIEW). */
const submittedExamPath = (course: PulseCourseSummary) =>
  course.slotStatus === 'PRE_REVIEW' ? PULSE_PATHS.preAssessment(course.courseId) : PULSE_PATHS.final(course.courseId);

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
            to={submittedExamPath(c)}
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

/* ── 3. Biểu đồ Radar 6 góc & Tiến độ Lĩnh vực ────────────────────────── */
function DomainRadarSection({ overview }: { overview: PulseOverview }) {
  const domains = overview.domains.filter((d) => d.pathTop > 0);

  return (
    <section className="pu-domain-overview-section" data-tour="emp-roadmap-matrix" aria-labelledby="pu-domain-overview-title">
      <div className="pu-domain-overview-head">
        <div>
          <h2 id="pu-domain-overview-title" className="pu-domain-overview-title">
            Tiến độ theo lĩnh vực năng lực
          </h2>
          <p className="pu-domain-overview-desc">
            Đối chiếu trực quan mức năng lực số tích lũy so với chuẩn vị trí công việc.
          </p>
        </div>
        <PuLink to={PULSE_PATHS.path} kind="outline" small>
          Xem bản đồ lộ trình chi tiết <ArrowRight size={13} style={{ display: 'inline', marginLeft: 4 }} />
        </PuLink>
      </div>

      <div className="pu-domain-radar-split">
        {/* Cột trái: Biểu đồ Radar 6 góc */}
        <div className="pu-radar-panel">
          <div className="pu-radar-card">
            <div className="pu-radar-head">
              <span className="pu-radar-badge">Năng lực số của bạn</span>
            </div>
            <CompetencyRadar domains={domains} />
            <ul className="pu-radar-levels" aria-label="Cấp độ từ vòng trong ra vòng ngoài">
              {RADAR_LEVELS.map((level) => (
                <li key={level} data-level={level} className="pu-radar-tier">
                  {levelName(level)}
                </li>
              ))}
            </ul>
            <div className="pu-radar-legend">
              <div className="pu-legend-item">
                <span className="pu-legend-color actual" />
                <span>Năng lực đã đạt</span>
              </div>
              <div className="pu-legend-item">
                <span className="pu-legend-color target" />
                <span>Chuẩn vị trí yêu cầu</span>
              </div>
            </div>
          </div>
        </div>

        {/* Cột phải: Lưới 6 thẻ lĩnh vực thu gọn */}
        <div className="pu-domain-cards-compact-grid">
          {domains.map((domain) => {
            const domainCourses = overview.courses.filter(
              (c) => c.categoryId === domain.categoryId && c.zone === 'PATH'
            );
            const completedCount = domainCourses.filter((c) => c.slotStatus === 'COMPLETED').length;
            const waitingCount = domainCourses.filter((c) => c.slotStatus === 'PRE_REVIEW' || c.slotStatus === 'IN_REVIEW').length;
            const inProgressCount = domainCourses.filter((c) => c.slotStatus === 'IN_PROGRESS' || c.slotStatus === 'FINAL_READY').length;
            const totalCourses = domainCourses.length;
            const pct = totalCourses > 0 ? Math.round((completedCount / totalCourses) * 100) : 0;

            const isFullyCompleted = completedCount === totalCourses && totalCourses > 0;
            const isLearning = inProgressCount > 0 || waitingCount > 0;

            const statusClass = isFullyCompleted
              ? 'completed'
              : isLearning
              ? 'learning'
              : 'not-started';

            const statusText = isFullyCompleted
              ? 'Đã đạt'
              : waitingCount > 0
              ? 'Chờ duyệt'
              : isLearning
              ? 'Đang học'
              : 'Chưa bắt đầu';

            return (
              <article key={domain.categoryId} className="pu-domain-compact-card">
                <div className="pu-domain-compact-head">
                  <div className="pu-domain-compact-info">
                    <span className="pu-domain-compact-code">{cleanDomainCode(domain.code)}</span>
                    <h3 className="pu-domain-compact-title">{domain.name}</h3>
                  </div>
                  <span className={`pu-domain-status-badge ${statusClass}`}>{statusText}</span>
                </div>

                <div className="pu-domain-compact-prog">
                  <div className="pu-domain-compact-meta">
                    <strong>{completedCount}/{totalCourses} khóa đạt</strong>
                    <span>{pct}%</span>
                  </div>
                  <div className="pu-hero-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{ height: 5 }}>
                    <div className="pu-hero-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ── SVG Radar Chart Component (Crisp, zero-dependency, WCAG AA) ──────── */
const SHORT_DOMAIN_LABELS: Record<string, string> = {
  'TT02_D1': 'Dữ liệu',
  'TT02_D2': 'Giao tiếp',
  'TT02_D3': 'Nội dung',
  'TT02_D4': 'An toàn',
  'TT02_D5': 'Kỹ thuật',
  'TT02_D6': 'AI & Số',
};

const RADAR_COLORS: Record<string, string> = {
  TT02_D1: '#1d4ed8', TT02_D2: '#0e7490', TT02_D3: '#7e22ce',
  TT02_D4: '#047857', TT02_D5: '#a16207', TT02_D6: '#be185d',
};

const RADAR_LEVELS = [1, 2, 3] as const;

function CompetencyRadar({ domains }: { domains: PulseDomain[] }) {
  const chartId = useId();
  const gradientId = `${chartId}-fill`;
  const detailId = `${chartId}-detail`;
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const width = 328;
  const height = 268;
  const cx = width / 2;
  const cy = height / 2;
  const maxR = 97;
  const numAxes = 6;
  const maxLevel = 3;

  const dataPoints = domains.slice(0, numAxes).map((domain) => ({
    code: domain.code,
    name: domain.name,
    label: SHORT_DOMAIN_LABELS[domain.code] ?? cleanDomainCode(domain.code),
    actual: Math.max(0, Math.min(maxLevel, domain.verified)),
    target: Math.max(0, Math.min(maxLevel, domain.pathTop)),
    color: RADAR_COLORS[domain.code] ?? '#475569',
  }));
  const selectedIndex = dataPoints.findIndex((point) => point.code === selectedCode);
  const selectedDomain = dataPoints[selectedIndex];

  // Tọa độ các điểm theo góc và bán kính
  const getCoordinates = (index: number, level: number) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / numAxes;
    const r = (level / maxLevel) * maxR;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    return { x, y, angle };
  };

  const gridRings = [...RADAR_LEVELS].reverse().map((level) => ({
    level,
    points: Array.from({ length: numAxes }, (_, axis) => getCoordinates(axis, level))
      .map(({ x, y }) => `${x},${y}`)
      .join(' '),
  }));

  const targetPoints = dataPoints
    .map((d, i) => {
      const { x, y } = getCoordinates(i, d.target);
      return `${x},${y}`;
    })
    .join(' ');

  const actualPoints = dataPoints
    .map((d, i) => {
      const { x, y } = getCoordinates(i, d.actual);
      return `${x},${y}`;
    })
    .join(' ');

  const selectedTarget = selectedDomain && getCoordinates(selectedIndex, selectedDomain.target);

  return (
    <div className="pu-radar-interactive">
      <div className="pu-radar-svg-wrap">
        <svg viewBox={`0 0 ${width} ${height}`} className="pu-radar-svg" role="img" aria-label="Biểu đồ năng lực số theo từng lĩnh vực"
          aria-describedby={`${chartId}-description`}>
          <desc id={`${chartId}-description`}>
            {RADAR_LEVELS.map(levelName).join(', ')}.
            {' '}{dataPoints.map((d) => `${d.name}: ${levelName(d.actual)}, chuẩn ${levelName(d.target)}`).join('. ')}
          </desc>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#38bdf8" stopOpacity={0.29} />
              <stop offset="1" stopColor="#8b5cf6" stopOpacity={0.27} />
            </linearGradient>
          </defs>
          {gridRings.map(({ level, points }) => (
            <polygon key={level} className="pu-radar-ring" data-level={level} points={points} />
          ))}

          {/* Các trục nan hoa từ tâm ra 6 đỉnh */}
          {Array.from({ length: numAxes }).map((_, i) => {
            const { x, y } = getCoordinates(i, maxLevel);
            return (
              <line
                key={i}
                x1={cx}
                y1={cy}
                x2={x}
                y2={y}
                stroke={dataPoints[i]?.color ?? '#dce5f7'}
                className={`pu-radar-axis ${i === selectedIndex ? 'is-selected' : ''}`}
                strokeDasharray="2 2"
              />
            );
          })}

          <g className="pu-radar-series">
            <polygon points={targetPoints} fill="none" stroke="#53627a" strokeWidth="1.55" strokeDasharray="5 3"
              strokeLinejoin="round" />
            <polygon points={actualPoints} fill={`url(#${gradientId})`} stroke="#4f46c0" strokeWidth="2.3"
              strokeLinejoin="round" />
            {dataPoints.some((point) => point.actual === 0) && (
              <circle cx={cx} cy={cy} r="3.5" fill="#7c8ba5" stroke="#fff" strokeWidth="1.25" />
            )}
            {selectedTarget && (
              <circle className="pu-radar-target-marker" cx={selectedTarget.x} cy={selectedTarget.y}
                r="7.5" fill="#fff" fillOpacity=".82" stroke={selectedDomain.color} strokeWidth="1.5" strokeDasharray="2 2" />
            )}
            {dataPoints.map((d, i) => {
              if (d.actual === 0) return null;
              const { x, y } = getCoordinates(i, d.actual);
              return (
                <circle key={d.code} cx={x} cy={y} r="4.6" fill={d.color} stroke="#fff" strokeWidth="1.6">
                  <title>{d.name} · Đã đạt {levelName(d.actual)} · Chuẩn {levelName(d.target)}</title>
                </circle>
              );
            })}
          </g>
        </svg>
        {dataPoints.map((d, i) => {
          const { x, y, angle } = getCoordinates(i, maxLevel * (1 + 15 / maxR));
          const horizontal = Math.cos(angle);
          const align = Math.abs(horizontal) < .2 ? 'center' : horizontal > 0 ? 'start' : 'end';
          const isSelected = d.code === selectedCode;
          return (
            <button
              key={d.code}
              id={`${chartId}-axis-${i}`}
              type="button"
              className="pu-radar-axis-button"
              data-align={align}
              aria-label={d.name}
              aria-expanded={isSelected}
              aria-controls={detailId}
              style={{ left: `${x / width * 100}%`, top: `${y / height * 100}%`, color: d.color }}
              onClick={() => setSelectedCode(isSelected ? null : d.code)}
            >
              {d.label}
            </button>
          );
        })}
      </div>
      <div id={detailId} className="pu-radar-domain-detail" role="region" hidden={!selectedDomain}
        aria-labelledby={`${detailId}-title`}>
        {selectedDomain && (
          <>
            <div className="pu-radar-detail-head">
              <strong id={`${detailId}-title`} style={{ color: selectedDomain.color }}>{selectedDomain.name}</strong>
              <button type="button" className="pu-radar-detail-close" aria-label="Đóng chi tiết lĩnh vực"
                onClick={() => {
                  setSelectedCode(null);
                  document.getElementById(`${chartId}-axis-${selectedIndex}`)?.focus();
                }}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <dl className="pu-radar-detail-levels">
              <div><dt>Mức hiện tại</dt><dd>{levelName(selectedDomain.actual)}</dd></div>
              <div><dt>Mức cần đạt</dt><dd>{levelName(selectedDomain.target)}</dd></div>
            </dl>
          </>
        )}
      </div>
    </div>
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
