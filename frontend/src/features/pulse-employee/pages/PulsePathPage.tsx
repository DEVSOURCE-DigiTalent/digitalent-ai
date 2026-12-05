import { useCurrentUser } from '@/hooks/use-current-user';
import { ROLES } from '@/lib/roles';
import { useEffect, useState, type ReactNode } from 'react';
import { translateUi } from '@/lib/i18n';
import { useLocation } from 'react-router-dom';
import {
  Award,
  Compass,
  Flag,
  GitBranch,
  LayoutGrid,
  Target,
  UserX,
} from 'lucide-react';
import { usePulseOverview } from '@/hooks/use-pulse';
import { useIsEnterpriseTrial } from '@/hooks/use-trial-program';
import type { PulseCourseSummary, PulseOverview } from '@/services/pulse.service';
import { RoadmapPlan } from '../components/roadmap';
import { Empty, LoadError, PageSkeleton } from '../components/ui';
import { pulseErrorMessage } from '../lib/labels';
import { departmentTitle, meetsRequirement, roadmapDomains } from '../lib/requirement';
import { QuickSyllabusDrawer } from '../components/QuickSyllabusDrawer';
import { PathDomainDock, PathDomainTimeline } from '../components/PathRoadmap';
import { useRevealOnce } from '../components/use-reveal';
import { TrialLearning } from '../components/TrialLearning';
import heroBgArt from '@/assets/pulse/enterprise-hero-bg.jpg';
import '../path-hero.css';

/**
 * Lộ trình năng lực (EM-02)
 * 1. Tiêu đề: lộ trình cho vị trí nào, ở phòng ban / công ty nào.
 * 2. Hai cách xem: [Theo lĩnh vực] và [Bảng ma trận].
 * 3. Theo lĩnh vực (components/PathRoadmap): bố cục thẻ cũ — mỗi lĩnh vực một thẻ "Lĩnh vực 0X: …" với mọi khóa doanh nghiệp
 *    đã có (bắt buộc tới mức vị trí cần đạt, cao hơn là học vượt) xếp một hàng nối bằng mũi tên; trên các khóa là con đường
 *    màu của lĩnh vực với cờ đích ở mức cần đạt; khóa của việc tiếp theo (overview.nextSteps[0]) được đánh dấu "Việc tiếp
 *    theo". Đầu trang có lối tắt tới từng lĩnh vực.
 * 4. Quick Syllabus Drawer: xem đề cương 1-click.
 * Mở từ thẻ lĩnh vực ở Tổng quan (#pu-domain-{id}): cuộn tới đúng lĩnh vực.
 */
export function PulsePathPage() {
  const { data, isLoading, error, refetch } = usePulseOverview();
  const trial = useIsEnterpriseTrial();
  const { hash } = useLocation();
  const [selectedCourse, setSelectedCourse] = useState<PulseCourseSummary | null>(null);
  const [viewMode, setViewMode] = useState<'mindmap' | 'matrix'>('mindmap');
  const loaded = Boolean(data);

  // After the layout's scroll-to-top on a new page: the timer runs once both effects are done.
  useEffect(() => {
    if (!loaded || !hash.startsWith('#pu-domain-')) return;
    const timer = window.setTimeout(() => {
      document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: 'start' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loaded, hash]);

  if (isLoading) return <PageSkeleton blocks={[100, 240, 400]} />;
  if (error || !data) return <LoadError message={translateUi(pulseErrorMessage(error, 'Không tải được lộ trình của bạn.'))} onRetry={() => refetch()} />;
  if (data.awaitingFramework || (trial && (!data.hasPosition || !data.hasTargets))) return <TrialLearning overview={data} />;
  if (!data.hasPosition || !data.hasTargets) return <NoPath overview={data} />;

  const domains = roadmapDomains(data);

  return (
    <div className="pu-path-container">
      {/* 1. Tiêu đề: chức danh & đơn vị công tác, lối tắt tới từng lĩnh vực */}
      <PathHeaderSection overview={data} dock={<PathDomainDock overview={data} domains={domains} onShowDomains={() => setViewMode('mindmap')} />} />

      {/* 3. Thanh điều hướng góc nhìn & Chú giải */}
      <div className="pu-path-controls-bar">
        <div className="pu-view-switcher" role="tablist" aria-label="Chế độ hiển thị lộ trình">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'mindmap'}
            className={`pu-view-tab ${viewMode === 'mindmap' ? 'active' : ''}`}
            onClick={() => setViewMode('mindmap')}
          >
            <GitBranch size={14} />
            <span>Theo lĩnh vực</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'matrix'}
            className={`pu-view-tab ${viewMode === 'matrix' ? 'active' : ''}`}
            onClick={() => setViewMode('matrix')}
          >
            <LayoutGrid size={14} />
            <span>Bảng ma trận</span>
          </button>
        </div>

        {viewMode === 'mindmap' && (
          <div className="pu-view-legend pu-pr-legend" aria-hidden="true">
            <span><i className="pu-pr-key done" />Đã đạt</span>
            <span><i className="pu-pr-key active" />Đang học</span>
            <span><Flag size={12} strokeWidth={2.6} className="pu-pr-key-flag" />Đích: mức vị trí cần đạt</span>
          </div>
        )}
      </div>

      {/* 4. Nội dung lộ trình theo góc nhìn đã chọn */}
      {viewMode === 'mindmap' ? (
        <PathDomainTimeline overview={data} domains={domains} onSelectCourse={setSelectedCourse} />
      ) : (
        <section className="pu-matrix-section" aria-labelledby="pu-matrix-heading">
          <header className="pu-matrix-head">
            <div>
              <h2 id="pu-matrix-heading" className="pu-matrix-title">
                Bảng ma trận lộ trình năng lực số · {data.person.positionName ?? 'Vị trí'}
              </h2>
              <p className="pu-matrix-sub">
                Mỗi lĩnh vực: khóa bắt buộc tới mức tối thiểu doanh nghiệp yêu cầu.
              </p>
            </div>
          </header>
          <RoadmapPlan
            overview={data}
            variant="regular"
            caption={`Bản vẽ lộ trình ${data.person.positionName}: tên khóa theo lĩnh vực và cấp độ`}
            onSelectCourse={setSelectedCourse}
          />
        </section>
      )}

      {/* 5. Slide-over Drawer xem nhanh đề cương */}
      <QuickSyllabusDrawer
        course={selectedCourse}
        overview={data}
        open={Boolean(selectedCourse)}
        onClose={() => setSelectedCourse(null)}
      />
    </div>
  );
}

/* ── 1. Page Header: Title Block ───── */
function PathHeaderSection({ overview, dock }: { overview: PulseOverview; dock: ReactNode }) {
  const manager = useCurrentUser((state) => Boolean(state.user?.roles.includes(ROLES.MANAGER)));
  const { ref, phase } = useRevealOnce<HTMLElement>(0.05);
  const { person } = overview;
  const position = person.positionName ?? 'của bạn';
  const orgSub = [departmentTitle(person.departmentName), person.organizationName].filter(Boolean).join(' · ');
  if (!manager) {
    return (
      <header ref={ref} className={`pu-path-header-group pu-pr-hero is-${phase}`}>
        <span className="pu-pr-blob b1" aria-hidden="true" />
        <span className="pu-pr-blob b2" aria-hidden="true" />
        <span className="pu-pr-blob b3" aria-hidden="true" />
        <div className="pu-pr-hero-top">
          <div className="pu-path-title-block">
            <div className="pu-path-badge-pill">
              <Award size={13} />
              <span>Lộ trình năng lực của bạn</span>
            </div>
            <h1 className="pu-path-main-title">Vị trí {position}</h1>
            {orgSub && <p className="pu-path-sub-title">{orgSub}</p>}
          </div>
          <HeroRoad animate={phase !== 'static'} />
        </div>
        {dock}
      </header>
    );
  }

  const total = overview.stats.pathCourses;
  const completed = overview.stats.approvedPathCourses;
  const percent = total > 0 ? Math.min(100, Math.round(completed / total * 100)) : 0;
  const requiredDomains = overview.domains.filter((domain) => domain.pathTop > 0);
  const metDomains = requiredDomains.filter(meetsRequirement).length;

  return (
    <>
      <header className="pu-path-header-group pu-path-hero">
        <div className="pu-path-hero__backdrop" style={{ backgroundImage: `url(${heroBgArt})` }} aria-hidden="true" />
        <div className="pu-path-title-block">
          <div className="pu-path-badge-pill">
            <Award size={13} />
            <span>Lộ trình năng lực của bạn</span>
          </div>
          <h1 className="pu-path-main-title">Vị trí {position}</h1>
          {orgSub && <p className="pu-path-sub-title">{orgSub}</p>}
        </div>
        <div className="pu-path-hero__progress">
          <div
            className="pu-path-hero__ring"
            role="progressbar"
            aria-label="Tiến độ hoàn thành khóa học trong lộ trình"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{ background: `conic-gradient(#a6d6ff ${percent}%, #ffffff26 0)` }}
          >
            <span>{percent}<small>%</small></span>
          </div>
          <div className="pu-path-hero__summary">
            <p>Tiến độ lộ trình</p>
            <strong>{completed}<span> / {total} khóa hoàn thành</span></strong>
            <div><Target size={14} aria-hidden="true" />{metDomains}/{requiredDomains.length} lĩnh vực đạt mức yêu cầu</div>
          </div>
        </div>
      </header>
      {dock}
    </>
  );
}

/** Con đường trang trí ở góc tiêu đề: một chấm đi dọc đường tới cờ đích (không hiện khi giảm chuyển động / màn hẹp). */
function HeroRoad({ animate }: { animate: boolean }) {
  const path = 'M8 92 C 58 92 52 40 104 44 S 160 86 206 58 S 238 18 262 20';
  return (
    <svg className="pu-pr-hero-road" viewBox="0 0 280 110" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="pu-pr-hero-grad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#5fd8cb" />
          <stop offset=".5" stopColor="#4766e0" />
          <stop offset="1" stopColor="#8d5cf6" />
        </linearGradient>
      </defs>
      <path className="pu-pr-hero-road-base" d={path} />
      <path className="pu-pr-hero-road-line" d={path} stroke="url(#pu-pr-hero-grad)" pathLength={100} />
      <circle className="pu-pr-hero-stop" cx="104" cy="44" r="5" />
      <circle className="pu-pr-hero-stop" cx="206" cy="58" r="5" />
      <g className="pu-pr-hero-flag" transform="translate(262 20)">
        <path d="M0 0 V-22" />
        <path className="pu-pr-hero-pennant" d="M0 -22 L16 -16 L0 -10 Z" />
        <circle r="4" />
      </g>
      {animate && (
        <circle className="pu-pr-hero-walker" r="6">
          <animateMotion dur="5.5s" repeatCount="indefinite" path={path} keyPoints="0;1;1" keyTimes="0;.8;1" calcMode="linear" />
        </circle>
      )}
    </svg>
  );
}

/* ── 4. Empty State ────────────────────────────────────────────────────── */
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
