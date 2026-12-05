import type { CSSProperties, MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  Flag,
  Lock,
  PenLine,
  ShoppingCart,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import { translateUi } from '@/lib/i18n';
import { personInitials } from '@/lib/utils';
import type { PulseCourseSummary, PulseDomain, PulseOverview } from '@/services/pulse.service';
import { doneLabel, showsProgress } from '../lib/course-state';
import { levelName, pad2 } from '../lib/labels';
import { skipTestSummary, submittedPath } from '../lib/next-step';
import { domainRoad, type DomainRoad, type RoadLink, type RoadStop } from '../lib/path-road';
import { PULSE_PATHS } from '../lib/paths';
import { isBeyond, remainingRequired } from '../lib/requirement';
import { domainColors, domainIcon, domainShort } from './domain-identity';
import { LevelDots, toSentenceCase } from './roadmap';
import { useRevealOnce } from './use-reveal';
import '../pulse-path-road.css';

const domainAnchor = (categoryId: string) => `pu-domain-${categoryId}`;

/** Seconds after a domain comes into view: the road starts, each stretch takes one step, the cards follow one another. */
const ROAD_START = 0.35;
const ROAD_STEP = 0.5;
const CARD_STAGGER = 0.08;

const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth';

const domainStyle = (domain: PulseDomain, extra: Record<string, string | number> = {}) => {
  const [c1, c2] = domainColors(domain.number);
  return { '--c1': c1, '--c2': c2, ...extra } as CSSProperties;
};

/** Short state of a domain for the dock: same words as the domain's pill. */
function dockStatus(road: DomainRoad): string {
  if (road.met) return 'Đạt chuẩn';
  if (!road.required) return 'Không bắt buộc';
  if (road.stops.some((s) => !s.beyond && s.state === 'waiting')) return 'Chờ chấm';
  const learning = road.stops.find((s) => !s.beyond && (s.state === 'learning' || s.state === 'final'));
  if (learning) return learning.course.progressPercent > 0 ? `Đang học ${learning.course.progressPercent}%` : 'Đang học';
  return `Còn ${road.total - road.done} khóa`;
}

/**
 * Lối tắt tới từng lĩnh vực ở đầu Lộ trình: huy hiệu lĩnh vực (vòng = phần khóa bắt buộc đã đạt, dấu tích khi đạt chuẩn),
 * bấm để cuộn tới lĩnh vực đó.
 */
export function PathDomainDock({
  overview,
  domains,
  onShowDomains,
}: {
  overview: PulseOverview;
  domains: PulseDomain[];
  /** Opens the "Theo lĩnh vực" view when another view is shown, so the jump has somewhere to land. */
  onShowDomains?: () => void;
}) {
  const { ref, phase } = useRevealOnce<HTMLElement>(0.1);
  const nextCourseId = overview.nextSteps[0]?.courseId ?? null;
  if (domains.length < 2) return null;

  const jump = (event: MouseEvent<HTMLAnchorElement>, anchor: string) => {
    event.preventDefault();
    const scroll = () => document.getElementById(anchor)?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
    if (document.getElementById(anchor)) {
      scroll();
    } else {
      onShowDomains?.();
      window.setTimeout(scroll, 60);
    }
  };

  return (
    <nav ref={ref} className={`pu-pr-dock is-${phase}`} aria-label="Đi tới lĩnh vực">
      <ul>
        {domains.map((domain, index) => {
          const road = domainRoad(overview, domain, nextCourseId);
          const Icon = domainIcon(domain.number);
          const anchor = domainAnchor(domain.categoryId);
          const current = !road.met && road.stops.some((s) => s.next);
          return (
            <li key={domain.categoryId} style={domainStyle(domain, { '--i': index, '--share': road.share })}>
              <a
                href={`#${anchor}`}
                className={`pu-pr-dock-item${road.met ? ' is-met' : ''}${current ? ' is-current' : ''}`}
                onClick={(event) => jump(event, anchor)}
              >
                <span className="pu-pr-dock-badge" aria-hidden="true">
                  <svg viewBox="0 0 44 44">
                    <circle className="pu-pr-dock-track" cx="22" cy="22" r="19" />
                    <circle
                      className="pu-pr-dock-arc"
                      cx="22"
                      cy="22"
                      r="19"
                      pathLength={100}
                      strokeDasharray="100"
                      strokeDashoffset={100 - road.share * 100}
                      opacity={road.share > 0 ? 1 : 0}
                    />
                  </svg>
                  <span className="pu-pr-dock-chip"><Icon size={15} /></span>
                  {road.met && <Check className="pu-pr-dock-tick" size={9} strokeWidth={3.5} />}
                </span>
                <span className="pu-pr-dock-text">
                  <strong>{domainShort(domain.number, domain.name)}</strong>
                  <small>{dockStatus(road)}</small>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * "Theo lĩnh vực" (EM-02), bố cục cũ team đã chọn: dòng thời gian bên trái, mỗi lĩnh vực một thẻ trắng "Lĩnh vực 0X: …",
 * các thẻ khóa xếp một hàng nối bằng mũi tên, lĩnh vực chưa đạt có viền trái cam. Giữ từ bản mới: huy hiệu lĩnh vực có vòng
 * tiến độ làm mốc thời gian, con đường trên các khóa (tô tới khóa đã đạt, chạy vào khóa đang học, cờ "Đích" ở mức vị trí cần
 * đạt thành cúp khi đạt), nhãn "Cần … · còn N khóa", nhãn "Việc tiếp theo" và các chuyển động khi lĩnh vực hiện ra.
 */
export function PathDomainTimeline({
  overview,
  domains,
  onSelectCourse,
}: {
  overview: PulseOverview;
  domains: PulseDomain[];
  onSelectCourse: (course: PulseCourseSummary) => void;
}) {
  const nextCourseId = overview.nextSteps[0]?.courseId ?? null;
  const initials = personInitials(overview.person.fullName) || 'B';
  return (
    <div className="pu-pr" role="feed" aria-label="Dòng chảy lộ trình năng lực tuần tự">
      {domains.map((domain, index) => (
        <DomainSection
          key={domain.categoryId}
          overview={overview}
          domain={domain}
          number={pad2(index + 1)}
          nextCourseId={nextCourseId}
          initials={initials}
          onSelectCourse={onSelectCourse}
        />
      ))}
    </div>
  );
}

function DomainSection({
  overview,
  domain,
  number,
  nextCourseId,
  initials,
  onSelectCourse,
}: {
  overview: PulseOverview;
  domain: PulseDomain;
  number: string;
  nextCourseId: string | null;
  initials: string;
  onSelectCourse: (course: PulseCourseSummary) => void;
}) {
  const { ref, phase } = useRevealOnce<HTMLElement>(0.12);
  const road = domainRoad(overview, domain, nextCourseId);
  const Icon = domainIcon(domain.number);
  const needsAttention = road.required && !road.met;
  const remaining = remainingRequired(overview, domain).length;
  const learning = road.stops.some((s) => s.course.slotStatus === 'IN_PROGRESS');
  const waiting = road.stops.some((s) => s.course.slotStatus === 'PRE_REVIEW' || s.course.slotStatus === 'IN_REVIEW');
  const current = road.stops.some((s) => s.next);
  const classes = [
    'pu-pr-domain',
    `is-${phase}`,
    road.met ? 'is-met' : '',
    current ? 'is-current' : '',
    needsAttention ? 'needs-attention' : '',
  ].filter(Boolean).join(' ');

  return (
    <article
      ref={ref}
      id={domainAnchor(domain.categoryId)}
      className={classes}
      style={domainStyle(domain, { '--share': road.share })}
      aria-label={`Lĩnh vực ${number}: ${domain.name}`}
    >
      <div className="pu-pr-node" aria-hidden="true">
        <svg viewBox="0 0 64 64">
          <circle className="pu-pr-node-track" cx="32" cy="32" r="29" />
          <circle
            className="pu-pr-node-arc"
            cx="32"
            cy="32"
            r="29"
            pathLength={100}
            strokeDasharray="100"
            strokeDashoffset={100 - road.share * 100}
            opacity={road.share > 0 ? 1 : 0}
          />
        </svg>
        <span className="pu-pr-node-chip"><Icon size={21} /></span>
        {road.met && <span className="pu-pr-node-tick"><Check size={11} strokeWidth={3.5} /></span>}
      </div>

      <div className="pu-pr-card">
        <header className="pu-pr-head">
          <h2 className="pu-pr-name">Lĩnh vực {number}: {domain.name}</h2>
          {road.met ? (
            <span className="pu-pr-pill done"><Check size={12} strokeWidth={3} /> Đạt mức yêu cầu</span>
          ) : waiting ? (
            <span className="pu-pr-pill waiting"><Clock size={12} /> Chờ chấm</span>
          ) : road.required ? (
            // Same count as the matrix ("Còn N khóa bắt buộc"), with the level the position needs.
            <span className={`pu-pr-pill ${learning ? 'learning' : 'attention'}`}>
              {learning ? <span className="pu-pr-live" aria-hidden="true" /> : <Flag size={12} strokeWidth={2.4} />}
              {translateUi(`Cần ${levelName(domain.pathTop)} · còn ${remaining} khóa`)}
            </span>
          ) : (
            <span className="pu-pr-pill upcoming">Không bắt buộc</span>
          )}
        </header>

        <div className="pu-pr-flow">
          {road.stops.map((stop, index) => (
            <RoadColumn
              key={stop.course.courseId}
              stop={stop}
              index={index}
              outLink={road.stops[index + 1]?.link ?? null}
              met={road.met}
              initials={initials}
              requirementGap={needsAttention && stop.course.zone === 'PATH' && !stop.course.approved}
              onSelectCourse={onSelectCourse}
            />
          ))}
        </div>
      </div>
    </article>
  );
}

function RoadColumn({
  stop,
  index,
  outLink,
  met,
  initials,
  requirementGap,
  onSelectCourse,
}: {
  stop: RoadStop;
  index: number;
  outLink: RoadLink | null;
  met: boolean;
  initials: string;
  requirementGap: boolean;
  onSelectCourse: (course: PulseCourseSummary) => void;
}) {
  const half = ROAD_STEP / 2;
  const style = {
    '--half': `${half}s`,
    '--in-delay': `${ROAD_START + (index - 1) * ROAD_STEP + half}s`,
    '--out-delay': `${ROAD_START + index * ROAD_STEP}s`,
    '--node-delay': `${index === 0 ? ROAD_START - 0.15 : ROAD_START + index * ROAD_STEP - 0.04}s`,
    '--card-delay': `${0.12 + index * CARD_STAGGER}s`,
    '--pct': stop.course.progressPercent,
  } as CSSProperties;
  const classes = [
    'pu-pr-col',
    `is-${stop.state}`,
    stop.goal ? 'is-goal' : '',
    stop.beyond ? 'is-beyond' : '',
    stop.next ? 'is-next' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={classes} style={style}>
      <div className="pu-pr-stop" aria-hidden="true">
        <span className={`pu-pr-line pu-pr-line-in link-${stop.link ?? 'none'}`} />
        <span className="pu-pr-dot">
          {stop.next ? <span className="pu-pr-me">{initials}</span> : <StopIcon stop={stop} />}
          {stop.state === 'learning' && (
            <svg className="pu-pr-dot-ring" viewBox="0 0 40 40">
              <circle cx="20" cy="20" r="18" pathLength={100} strokeDasharray="100" strokeDashoffset={100 - Math.max(6, stop.course.progressPercent)} />
            </svg>
          )}
          {stop.goal && (
            <span className={`pu-pr-flag${met ? ' is-won' : ''}`}>
              {met ? <Trophy size={11} strokeWidth={2.5} /> : <Flag size={11} strokeWidth={2.6} />}
              <em>{met ? 'Đạt' : 'Đích'}</em>
              {met && (
                <span className="pu-pr-burst">
                  {Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--a': `${i * 45}deg` } as CSSProperties} />)}
                </span>
              )}
            </span>
          )}
        </span>
        <span className={`pu-pr-line pu-pr-line-out link-${outLink ?? 'none'}`} />
      </div>
      <div className="pu-pr-step">
        {index > 0 && (
          <span className={`pu-pr-arrow${stop.beyond ? ' beyond' : ''}`} aria-hidden="true">
            <ChevronRight size={16} strokeWidth={2.4} />
          </span>
        )}
        <RoadCourseCard
          course={stop.course}
          requirementGap={requirementGap}
          isNext={stop.next}
          onSelectCourse={onSelectCourse}
        />
      </div>
    </div>
  );
}

function StopIcon({ stop }: { stop: RoadStop }) {
  switch (stop.state) {
    case 'done':
      return <Check size={15} strokeWidth={3.2} />;
    case 'learning':
      return <span className="pu-pr-dot-core" />;
    case 'final':
      return <PenLine size={13} strokeWidth={2.6} />;
    case 'waiting':
      return <Clock size={13} strokeWidth={2.6} />;
    case 'blocked':
      return stop.course.slotStatus === 'PURCHASE_NEEDED' ? <ShoppingCart size={12} strokeWidth={2.6} /> : <Clock size={12} strokeWidth={2.6} />;
    case 'locked':
      return <Lock size={12} strokeWidth={2.6} />;
    default:
      return stop.beyond ? <Sparkles size={13} strokeWidth={2.4} /> : <span className="pu-pr-dot-open" />;
  }
}

/** Thẻ khóa kiểu cũ: cấp độ + trạng thái, tên khóa, số mô đun, thanh tiến độ, một việc để làm. Bắt buộc (nhãn "Bắt buộc" khi lĩnh vực chưa đạt mức cần đạt) hoặc học vượt. */
function RoadCourseCard({
  course,
  requirementGap,
  isNext,
  onSelectCourse,
}: {
  course: PulseCourseSummary;
  requirementGap: boolean;
  isNext: boolean;
  onSelectCourse: (course: PulseCourseSummary) => void;
}) {
  const isDone = course.approved || course.slotStatus === 'COMPLETED';
  const isInProgress = course.slotStatus === 'IN_PROGRESS';
  const isPreTest = course.slotStatus === 'PRE_ASSESSMENT' || course.canStartPreAssessment;
  const isWaiting = course.slotStatus === 'PRE_REVIEW' || course.slotStatus === 'IN_REVIEW' || course.slotStatus === 'RND_REVIEW';
  const isPurchaseNeeded = course.slotStatus === 'PURCHASE_NEEDED';
  const isLocked = course.slotStatus === 'AFTER_PRIOR_LEVEL' || course.zone === 'ABOVE_CEILING';
  const beyond = isBeyond(course);

  const stateClass = isDone
    ? 'done'
    : isInProgress
      ? 'learning'
      : isPreTest
        ? 'pretest'
        : isWaiting
          ? 'waiting'
          : isLocked || isPurchaseNeeded
            ? 'locked'
            : 'open';

  return (
    <div
      className={[
        'pu-pr-course',
        stateClass,
        beyond ? 'beyond' : '',
        requirementGap ? 'required-gap' : '',
        isNext ? 'is-next' : '',
      ].filter(Boolean).join(' ')}
    >
      {isNext && <span className="pu-pr-next-tag"><span>Việc tiếp theo</span></span>}
      <div className="pu-pr-course-top">
        <span className="pu-pr-level">
          Khóa {levelName(course.tier)} <LevelDots level={course.tier} />
        </span>
        {requirementGap && !beyond && (
          <span className="pu-pr-zone" title="Cần đạt để đủ mức tối thiểu doanh nghiệp yêu cầu">Bắt buộc</span>
        )}
        {isDone && (
          <span className="pu-pr-badge done"><Check size={10} strokeWidth={3} /> Đã đạt</span>
        )}
        {isInProgress && <span className="pu-pr-badge learning">{course.progressPercent}%</span>}
        {isWaiting && (
          <span className="pu-pr-badge waiting">{course.slotStatus === 'RND_REVIEW' ? 'Chờ duyệt' : 'Chờ chấm'}</span>
        )}
        {isPurchaseNeeded && (
          <span className="pu-pr-badge locked"><ShoppingCart size={10} /> Chưa mua</span>
        )}
        {isLocked && (
          <span className="pu-pr-badge locked"><Lock size={10} /> Chưa mở</span>
        )}
      </div>

      <button
        type="button"
        className="pu-pr-course-title"
        onClick={() => onSelectCourse(course)}
        title="Bấm để xem nhanh đề cương"
      >
        {toSentenceCase(course.title)}
      </button>

      {course.moduleCount > 0 && <p className="pu-pr-course-meta">{course.moduleCount} mô đun</p>}

      {isInProgress && showsProgress(course) && (
        <div className="pu-pr-bar" aria-hidden="true">
          <span style={{ width: `${course.progressPercent}%` }} />
        </div>
      )}

      <div className="pu-pr-actions">
        {isDone ? (
          <span className="pu-pr-done-tag"><Check size={11} strokeWidth={3} /> {doneLabel(course)}</span>
        ) : isPreTest ? (
          <Link to={PULSE_PATHS.skipTest(course.courseId)} className="pu-pr-cta primary" title={skipTestSummary()}>
            <Zap size={12} aria-hidden="true" /> Kiểm tra đầu vào <ArrowRight size={12} aria-hidden="true" />
          </Link>
        ) : isInProgress ? (
          <Link to={PULSE_PATHS.course(course.courseId)} className="pu-pr-cta primary">
            Học tiếp <ArrowRight size={12} aria-hidden="true" />
          </Link>
        ) : isWaiting ? (
          <Link to={submittedPath(course)} className="pu-pr-cta quiet">
            {course.slotStatus === 'RND_REVIEW' ? 'Xem đề cương' : 'Xem bài đã nộp'}
          </Link>
        ) : isPurchaseNeeded ? (
          <span className="pu-pr-hint">Chờ doanh nghiệp mua khóa</span>
        ) : isLocked ? (
          <span className="pu-pr-hint">Mở khi đạt {levelName(course.tier - 1)}</span>
        ) : (
          <Link to={PULSE_PATHS.course(course.courseId)} className={`pu-pr-cta ${beyond ? 'beyond' : 'outline'}`}>
            {beyond ? 'Học vượt' : 'Bắt đầu học'} <ArrowRight size={12} aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  );
}
