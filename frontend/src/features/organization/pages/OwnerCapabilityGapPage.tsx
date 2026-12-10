import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BrainCircuit, ChevronDown, Database, Lightbulb, Lock, MessagesSquare, PenTool, Search, ShieldCheck, TrendingDown, X } from 'lucide-react';
import { useCapabilityProgress } from '@/hooks/use-skill-gaps';
import { useCourseProgress } from '@/hooks/use-analytics';
import { useBehaviorOverview } from '@/hooks/use-behavior-reports';
import { PERMISSIONS, usePermission } from '@/hooks/use-permission';
import { LoadingProgress } from '@/components/shared/LoadingState';
import type { BehaviorEmployee } from '@/services/behavior-report.service';
import type { CapabilityProgress, CapabilityProgressEmployee } from '@/services/intelligence.service';
import { BehaviorBadge, BehaviorOverviewCard } from '@/features/behavior-reports/components/BehaviorOverviewCard';
import { PersonBehaviorPanel } from '@/features/behavior-reports/components/PersonBehaviorPanel';
import { OwnerFilterSelect } from '../components/OwnerFilterSelect';
import { positionKey, scopeView, type ScopeDomain, type ScopeView } from '../lib/capability-progress';
import {
  GAP_STAGES, gapLearning, gapPipeline, IDLE_DAYS, learningRoads,
  type GapLearning, type GapStage, type LearningRoad, type RoadCourse, type RoadTraveller,
} from '../lib/course-progress';
import type { CourseProgress } from '@/services/analytics.service';
import { DomainLineChart } from '@/features/trial-program/components/DomainLineChart';
import './owner-capability-progress.css';

/**
 * OW-21 · Khoảng trống năng lực, once the organization uses the platform for real. Charts first, few words: how much of
 * the required level the company (or one position) meets now versus at the survey, the shape per domain, the
 * positions side by side, and who moved most / needs help. The data is loaded once; a position is a client-side scope
 * (positions are shared by every department; each person is compared with the level of the position they hold).
 * Exam behavior sits beside the levels (canonical v3.10): a "Hành vi khi thi" strip for the scope, a badge on each
 * person with a final to look at, and a person panel that puts their level per domain next to their course finals and
 * replays one (video, timeline, AI evidence).
 */
const DOMAIN_ICONS = [Database, MessagesSquare, PenTool, ShieldCheck, Lightbulb, BrainCircuit];
const DOMAIN_SHORT = ['Dữ liệu', 'Giao tiếp', 'Sáng tạo', 'An toàn', 'Giải quyết vấn đề', 'Trí tuệ nhân tạo'];
const LEVELS = ['Chưa đạt', 'Cơ bản', 'Trung cấp', 'Nâng cao'];
const PAGE = 8;

const shortName = (number: number, name = '') => DOMAIN_SHORT[number - 1] ?? name;
const levelName = (level: number) => LEVELS[Math.max(0, Math.min(3, Math.round(level)))];
const formatLevel = (level: number) => level.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const initials = (name: string) => name.split(' ').filter(Boolean).slice(-2).map((part) => part[0]).join('').toUpperCase();
/** Domains compared with the survey where the person is below / above what they had at the survey. */
const comparedDomains = (person: CapabilityProgressEmployee) => person.domains.filter((d) => d.atSurvey != null && d.now != null);
const domainsBelow = (person: CapabilityProgressEmployee) => comparedDomains(person).filter((d) => d.now! < d.required);
const domainsImproved = (person: CapabilityProgressEmployee) => comparedDomains(person).filter((d) => d.now! > d.atSurvey!);

export function OwnerCapabilityGapPage() {
  useUiLanguage();
  const [scope, setScope] = useState('');
  const progress = useCapabilityProgress();
  const data = progress.data;
  const view = useMemo(() => (data ? scopeView(data, scope || undefined) : null), [data, scope]);
  const position = data?.positions.find((p) => positionKey(p.positionId) === scope);
  const { can } = usePermission();
  const behavior = useBehaviorOverview(can(PERMISSIONS.BEHAVIOR_REPORT_READ));
  const behaviorOf = useMemo(() => new Map((behavior.data?.employees ?? []).map((e) => [e.employeeId, e])), [behavior.data]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [openReport, setOpenReport] = useState<string | undefined>();
  const open = (employeeId: string, reportId?: string) => { setOpenReport(reportId); setOpenId(employeeId); };
  const scopedPeople = useMemo(
    () => (data ? (scope ? data.people.filter((p) => positionKey(p.positionId) === scope) : data.people) : []),
    [data, scope]);
  const scopedBehavior = useMemo(() => {
    const ids = new Set(scopedPeople.map((p) => p.employeeId));
    return (behavior.data?.employees ?? []).filter((e) => ids.has(e.employeeId));
  }, [behavior.data, scopedPeople]);
  const peopleById = useMemo(() => new Map((data?.people ?? []).map((p) => [p.employeeId, p])), [data]);
  const courses = useCourseProgress();
  // Per person, where the learning of each gap stands (the next course of the domain's path).
  const learningOf = useMemo(() => {
    const map = new Map<string, GapLearning[]>();
    if (data && courses.data) for (const person of data.people) map.set(person.employeeId, gapLearning(person, courses.data));
    return map;
  }, [data, courses.data]);
  const openPerson = openId ? data?.people.find((p) => p.employeeId === openId) : undefined;
  const openBehavior = openId ? behaviorOf.get(openId) : undefined;

  return (
    <div className="cp-page">
      <header className="cp-header">
        <div className="cp-header__title">
          <h1>{translateUi('Khoảng trống năng lực')}</h1>
          {data && view && (
            <div className="cp-meta">
              {position
                ? <button type="button" className="cp-scope" onClick={() => setScope('')} aria-label={translateUi(`Bỏ lọc ${position.name}`)}>{position.name}<X size={13} aria-hidden="true" /></button>
                : <span className="cp-scope cp-scope--all">{translateUi('Toàn công ty')}</span>}
              {data.surveyedAt && <span>{translateUi('Khảo sát')} {new Date(data.surveyedAt).toLocaleDateString('vi-VN')}</span>}
              <span>{translateUi(`${view.assessed}/${view.employees} có kết quả`)}</span>
            </div>
          )}
        </div>
        {data && (
          <OwnerFilterSelect icon="filter" label={translateUi('Vị trí')} value={scope} onChange={setScope}
            options={[{ value: '', label: 'Toàn công ty' }, ...data.positions.map((p) => ({ value: positionKey(p.positionId), label: p.name }))]} />
        )}
      </header>

      {progress.isLoading ? (
        <div className="cp-card"><LoadingProgress label={translateUi('Đang tải khoảng trống năng lực…')} /></div>
      ) : progress.isError || !data || !view ? (
        <div className="cp-card cp-error" role="alert">
          {translateUi('Không tải được khoảng trống năng lực.')}{' '}
          <button type="button" onClick={() => void progress.refetch()}>{translateUi('Thử lại')}</button>
        </div>
      ) : view.assessed === 0 ? (
        <>
          <div className="cp-card cp-empty">
            <TrendingDown size={26} aria-hidden="true" />
            <strong>{translateUi(position && view.employees === 0 ? 'Chưa có nhân viên ở vị trí này' : 'Chưa có kết quả khảo sát để so sánh')}</strong>
            {position && <button type="button" className="cp-link" onClick={() => setScope('')}>{translateUi('Xem toàn công ty')}</button>}
          </div>
          {scopedBehavior.length > 0 && <BehaviorOverviewCard employees={scopedBehavior} people={peopleById} onOpen={open} />}
        </>
      ) : (
        <>
          <div className="cp-top">
            <div className="cp-top__side">
              <MetCard view={view} />
              <PriorityCard view={view} />
            </div>
            <DomainResults domains={view.domains} />
          </div>
          {courses.data && <LearningCard key={scope} people={scopedPeople} data={courses.data} onOpen={open} />}
          {scopedBehavior.length > 0 && <BehaviorOverviewCard employees={scopedBehavior} people={peopleById} onOpen={open} />}
          <div className="cp-main">
            <DomainRadar domains={view.domains} />
            <div className="cp-main__side">
              <PositionDumbbells data={data} selected={scope} onPick={setScope} />
              <NeedsCard view={view} behaviorOf={behaviorOf} learningOf={learningOf} onOpen={open} />
            </div>
          </div>
          <AllPeople people={scopedPeople} behaviorOf={behaviorOf} learningOf={learningOf} onOpen={open} />
        </>
      )}
      {openId && (openPerson || openBehavior) && (
        <PersonBehaviorPanel
          key={`${openId}-${openReport ?? ''}`}
          person={openPerson}
          behavior={openBehavior}
          name={openPerson?.name ?? openBehavior?.reports[0]?.employeeName ?? ''}
          initialReportId={openReport}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

/** Share of the required level met, now, with the survey value as a ghost marker on the same meter. */
function MetCard({ view }: { view: ScopeView }) {
  useUiLanguage();
  const now = view.metNow ?? 0;
  const before = view.metAtSurvey ?? 0;
  const delta = now - before;
  return (
    <section className="cp-card cp-kpi cp-met" aria-label={translateUi('Mức đạt chuẩn')}
      title={translateUi('Tỷ lệ cặp nhân viên × lĩnh vực đã đạt mức cần đạt')}>
      <h2>{translateUi('Mức đạt chuẩn')}</h2>
      <div className="cp-met__value">
        <strong>{now}<small>%</small></strong>
        {delta !== 0 && <span className="cp-delta" data-tone={delta > 0 ? 'up' : 'down'}>{delta > 0 ? '▲' : '▼'} {Math.abs(delta)}</span>}
      </div>
      <div className="cp-meter" role="img" aria-label={translateUi(`Đạt chuẩn: lúc khảo sát ${before}%, đã xác nhận ${now}%`)}>
        <span className="cp-meter__fill" style={{ width: `${now}%` }} />
        <span className="cp-meter__ghost" style={{ left: `${before}%` }} />
      </div>
      <div className="cp-meter__scale"><span>{translateUi(`Lúc khảo sát ${before}%`)}</span><span>100%</span></div>
      <p className="cp-met__hint">{translateUi('Phần trăm lĩnh vực đã đạt mức cần đạt, tính trên mọi nhân viên có kết quả.')}</p>
    </section>
  );
}

/** Where training pays first: the domains where the largest share of people is still below the required level. */
function PriorityCard({ view }: { view: ScopeView }) {
  useUiLanguage();
  const rows = view.domains.filter((d) => d.belowNow > 0)
    .sort((a, b) => b.belowNow / b.compared - a.belowNow / a.compared || b.belowNow - a.belowNow || a.number - b.number)
    .slice(0, 3);
  return (
    <section className="cp-card cp-kpi cp-priority" aria-label={translateUi('Lĩnh vực cần ưu tiên')}>
      <h2>{translateUi('Lĩnh vực cần ưu tiên')}</h2>
      {rows.length === 0 ? <p className="cp-muted">{translateUi('Mọi lĩnh vực đã đạt mức cần đạt.')}</p> : (
        <ol className="cp-priority__list">
          {rows.map((d, index) => {
            const Icon = DOMAIN_ICONS[d.number - 1] ?? Database;
            return (
              <li key={d.number} data-domain={d.number}>
                <span className="cp-priority__rank" aria-hidden="true">{index + 1}</span>
                <span className="cp-priority__body">
                  <span className="cp-priority__name"><Icon size={14} aria-hidden="true" />{translateUi(shortName(d.number, d.name))}</span>
                  <span className="cp-priority__bar" aria-hidden="true"><i style={{ width: `${(d.belowNow / d.compared) * 100}%` }} /></span>
                </span>
                <span className="cp-priority__count">{translateUi(`${d.belowNow}/${d.compared} người chưa đạt`)}</span>
              </li>
            );
          })}
        </ol>
      )}
      <Link to="/enterprise/courses" className="cp-priority__link">{translateUi('Xem khóa học')}<ArrowRight size={14} aria-hidden="true" /></Link>
    </section>
  );
}

/** Axis labels of the line chart, as on the survey results page. */
const AXIS_SHORT = ['1. Dữ liệu', '2. Giao tiếp', '3. Sáng tạo', '4. An toàn', '5. Giải quyết VĐ', '6. Trí tuệ AI'];

/** The chart of the survey results page ("Kết quả theo lĩnh vực"): the Confirmed Level (average) against the required level. */
function DomainResults({ domains }: { domains: ScopeDomain[] }) {
  useUiLanguage();
  return (
    <section className="cp-card cp-results" aria-label={translateUi('Kết quả theo lĩnh vực')}>
      <h2>{translateUi('Kết quả theo lĩnh vực')}</h2>
      <DomainLineChart points={domains.map((d) => ({
        number: d.number,
        name: d.name,
        short: AXIS_SHORT[d.number - 1] ?? `${d.number}. ${shortName(d.number, d.name)}`,
        current: d.now,
        target: d.required,
      }))} currentLabel="Đã xác nhận" tone="ocean" />
    </section>
  );
}

const GAP_STAGE_LABEL: Record<GapStage, string> = {
  LEARNING: 'Đang học', REVIEW: 'Chờ chấm', NOT_STARTED: 'Chưa bắt đầu', NOT_BOUGHT: 'Chưa mua khóa',
};
const LEARN_PAGE = 8;
const NO_POSITION = 'Chưa có vị trí';

/**
 * Whether learning brings people up to the required level. In people first — who is below it in a domain, who of them
 * is learning, who stopped — then every course they still have to finish ({@link CourseBoard}: domain × level, the
 * faces of the people learning, a bar of where they stand), then who they are by stage (tabs). A course on the board
 * narrows the list to it; a position picker narrows the card.
 */
function LearningCard({ people, data, onOpen }: { people: CapabilityProgressEmployee[]; data: CourseProgress; onOpen: (employeeId: string) => void }) {
  useUiLanguage();
  const [position, setPosition] = useState('');
  const assessed = useMemo(() => people.filter((p) => p.assessed), [people]);
  const all = useMemo(() => gapPipeline(assessed, data), [assessed, data]);
  // The positions of the people with a course left, by name, people without one last.
  const positions = useMemo(() => {
    const byKey = new Map<string, { name: string; ids: Set<string> }>();
    for (const item of all.items) {
      const key = positionKey(item.person.positionId);
      const entry = byKey.get(key) ?? { name: item.person.positionName ?? NO_POSITION, ids: new Set<string>() };
      entry.ids.add(item.employeeId);
      byKey.set(key, entry);
    }
    return [...byKey.entries()].map(([key, entry]) => ({ key, name: entry.name, people: entry.ids.size }))
      .sort((a, b) => Number(a.key === 'none') - Number(b.key === 'none') || a.name.localeCompare(b.name, 'vi'));
  }, [all]);
  const scoped = position && positions.some((p) => p.key === position) ? position : '';
  const scopedPeople = useMemo(() => (scoped ? assessed.filter((p) => positionKey(p.positionId) === scoped) : assessed), [scoped, assessed]);
  const pipeline = useMemo(() => (scoped ? gapPipeline(scopedPeople, data) : all), [scoped, scopedPeople, data, all]);
  const roads = useMemo(() => learningRoads(scopedPeople, data, pipeline.items), [scopedPeople, data, pipeline]);
  const [picked, setPicked] = useState<GapStage | null>(null);
  const [shown, setShown] = useState(LEARN_PAGE);
  const [pickedCell, setPickedCell] = useState<BoardCellKey | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  if (all.total === 0) return null;
  const inCell = (item: { domain: number; course: { level: number } }, key: BoardCellKey) => item.domain === key.domain && item.course.level === key.level;
  // A course picked on the board narrows the list to it while someone still has it to finish.
  const cell = pickedCell && pipeline.items.some((item) => inCell(item, pickedCell)) ? pickedCell : null;
  const scopeItems = cell ? pipeline.items.filter((item) => inCell(item, cell)) : pipeline.items;
  const countOf = (key: GapStage) => scopeItems.filter((item) => item.stage === key).length;
  const firstStage = GAP_STAGES.find((key) => countOf(key) > 0) ?? 'LEARNING';
  const stage = picked && countOf(picked) > 0 ? picked : firstStage;

  const toBuy = [...new Set(pipeline.items.filter((item) => item.stage === 'NOT_BOUGHT').map((item) => item.course.code))];
  const cellCourse = cell ? roads[cell.domain - 1]?.courses[cell.level - 1]?.course : undefined;
  const items = scopeItems.filter((item) => item.stage === stage).sort((a, b) =>
    (b.idleDays ?? 0) - (a.idleDays ?? 0) || a.progress - b.progress || a.person.name.localeCompare(b.person.name, 'vi')
    || a.domain - b.domain || a.course.level - b.course.level);
  const collapse = () => {
    setShown(LEARN_PAGE);
    listRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };

  return (
    <section className="cp-card cp-learn" aria-label={translateUi('Tiến độ học để đạt chuẩn')}>
      <header className="cp-card__head">
        <h2>{translateUi('Tiến độ học để đạt chuẩn')}</h2>
        <div className="cp-learn__actions">
          {positions.length > 1 && (
            <OwnerFilterSelect icon="filter" label={translateUi('Vị trí')} value={scoped} menuMinWidth={240}
              onChange={(value) => { setPosition(value); setPicked(null); setPickedCell(null); setShown(LEARN_PAGE); }}
              options={[{ value: '', label: 'Tất cả vị trí' }, ...positions.map((p) => ({ value: p.key, label: `${p.name} · ${p.people} người` }))]} />
          )}
          {toBuy.length > 0 && (
            <Link to={`/enterprise/courses?selected=${toBuy.join(',')}`} className="cp-link">
              {translateUi(`Mua ${toBuy.length} khóa còn thiếu`)}<ArrowRight size={14} aria-hidden="true" />
            </Link>
          )}
        </div>
      </header>
      <p className="cp-learn__headline">
        <span><b>{pipeline.people}</b> {translateUi('người chưa đạt chuẩn')}</span>
        <span className="cp-learn__started"><b>{pipeline.learningPeople}</b> {translateUi('người đang học')}</span>
        {pipeline.idlePeople > 0 && <span className="cp-pill" data-tone="warn">{translateUi(`${pipeline.idlePeople} người bỏ dở, hơn ${IDLE_DAYS} ngày chưa vào học`)}</span>}
      </p>
      <CourseBoard roads={roads} cell={cell} onCell={(next) => { setPickedCell(next); setShown(LEARN_PAGE); }} onOpen={onOpen} />
      <div ref={listRef} className="cp-learn__listwrap">
        <div className="cp-learn__listhead">
          <div className="cp-tabs" role="group" aria-label={translateUi('Xem theo tiến độ')}>
            {GAP_STAGES.filter((key) => countOf(key) > 0).map((key) => (
              <button key={key} type="button" data-stage={key} aria-pressed={stage === key}
                onClick={() => { setPicked(key); setShown(LEARN_PAGE); }}>
                <i aria-hidden="true" />{translateUi(GAP_STAGE_LABEL[key])}<b>{countOf(key)}</b>
              </button>
            ))}
          </div>
          {cell && (
            <button type="button" className="cp-scope" onClick={() => setPickedCell(null)} aria-label={translateUi(`Bỏ lọc ${shortName(cell.domain)} · ${ROAD_LEVELS[cell.level]}`)}>
              {translateUi(`${shortName(cell.domain)} · ${ROAD_LEVELS[cell.level]}`)}<X size={13} aria-hidden="true" />
            </button>
          )}
          {cellCourse && !cellCourse.owned && (
            <Link to={`/enterprise/courses/${cellCourse.courseId}`} className="cp-link">{translateUi('Mua khóa này')}<ArrowRight size={14} aria-hidden="true" /></Link>
          )}
        </div>
        <ul className="cp-learn__list" aria-label={translateUi(GAP_STAGE_LABEL[stage])}>
          {items.slice(0, shown).map((item) => {
            const Icon = DOMAIN_ICONS[item.domain - 1] ?? Database;
            const idle = item.idleDays != null && item.idleDays >= IDLE_DAYS;
            return (
              <li key={`${item.employeeId}-${item.course.code}`}>
                <button type="button" className="cp-learn__row" onClick={() => onOpen(item.employeeId)}>
                  <span className="cp-avatar" aria-hidden="true">{initials(item.person.name)}</span>
                  <span className="cp-learn__who">
                    <strong>{item.person.name}</strong>
                    {cell
                      ? <small className="cp-learn__pos">{item.person.positionName ?? translateUi(NO_POSITION)}</small>
                      : <small data-domain={item.domain}><Icon size={12} aria-hidden="true" />{translateUi(shortName(item.domain))} · {translateUi(LEVELS[item.course.level])}</small>}
                  </span>
                  {item.stage === 'LEARNING' ? (
                    <span className="cp-learn__meter" role="img" aria-label={translateUi(`Đã qua ${item.progress}% mô-đun`)}>
                      <span className="cp-learn__track"><i style={{ width: `${item.progress}%` }} /></span><b>{item.progress}%</b>
                    </span>
                  ) : <span className="cp-learn__meter" aria-hidden="true" />}
                  {idle && <span className="cp-pill" data-tone="warn">{translateUi(`${item.idleDays} ngày chưa vào`)}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        {(items.length > shown || shown > LEARN_PAGE) && (
          <div className="cp-learn__more">
            {items.length > shown && (
              <button type="button" className="cp-more" onClick={() => setShown(shown + LEARN_PAGE)}>
                {translateUi(`Xem thêm · còn ${items.length - shown}`)}
              </button>
            )}
            {shown > LEARN_PAGE && (
              <button type="button" className="cp-more cp-more--less" onClick={collapse}>{translateUi('Thu gọn')}</button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

const ROAD_LEVELS = ['', 'Cơ bản', 'Trung cấp', 'Nâng cao'];
/** Avatars closer than this (% of a course) go to another lane; three lanes, the rest is "+N". */
const LANE_GAP = 11;
const LANES = 3;
type BoardCellKey = { domain: number; level: number };
/** Circumference of the "Đã đạt" ring (r = 15). */
const RING = 2 * Math.PI * 15;

/**
 * The courses still to finish as one board: a row per domain, a column per course level (Cơ bản → Trung cấp →
 * Nâng cao, one-hue ramp from light to dark + signal bars, so the level reads at a glance). A course the company has
 * says how many still have to finish it, shows the faces of the people learning it at the share of modules passed
 * (orange = the final waits, hollow dashed = stalled) and a thin bar of where those people stand (learning / waiting /
 * not started); a course not bought is a quiet dashed card with how many need it and "Mua". A course's number narrows
 * the list below to it; ✓ = people at their level.
 */
function CourseBoard({ roads, cell, onCell, onOpen }: {
  roads: LearningRoad[]; cell: BoardCellKey | null;
  onCell: (cell: BoardCellKey | null) => void; onOpen: (employeeId: string) => void;
}) {
  useUiLanguage();
  return (
    <div className="cp-board">
      <div className="cp-board__head" aria-hidden="true">
        <span />
        {[1, 2, 3].map((level) => (
          <span key={level} className="cp-board__level" data-level={level}>
            <i className="cp-board__bars">{[1, 2, 3].map((bar) => <b key={bar} data-on={bar <= level || undefined} />)}</i>
            {translateUi(`Khóa ${ROAD_LEVELS[level]}`)}
          </span>
        ))}
        <span className="cp-board__donehead">{translateUi('Đã đạt')}</span>
      </div>
      {roads.map((road) => {
        const Icon = DOMAIN_ICONS[road.domain - 1] ?? Database;
        const name = translateUi(shortName(road.domain));
        return (
          <div key={road.domain} className="cp-board__row" role="group" aria-label={name} data-domain={road.domain}>
            <span className="cp-board__name"><i aria-hidden="true"><Icon size={15} /></i>{name}</span>
            {road.courses.map((course, index) => (
              <BoardCell key={course.level} domain={road.domain} course={course} travellers={road.travellers[index]}
                selected={cell?.domain === road.domain && cell.level === course.level} onCell={onCell} onOpen={onOpen} />
            ))}
            <span className="cp-board__done" data-zero={road.arrived === 0 || undefined}
              title={translateUi(`${road.arrived}/${road.compared} người đã đạt mức cần đạt`)}>
              {/* a ring of the share already at their level, the number in the middle */}
              <svg viewBox="0 0 36 36" aria-hidden="true">
                <circle className="cp-board__ring-bg" cx="18" cy="18" r="15" />
                <circle className="cp-board__ring" cx="18" cy="18" r="15"
                  style={{ strokeDasharray: `${road.compared ? (road.arrived / road.compared) * RING : 0} ${RING}` }} />
              </svg>
              <b>{road.arrived}</b>
            </span>
          </div>
        );
      })}
      <ul className="cp-board__legend" aria-label={translateUi('Chú giải')}>
        <li><i className="cp-board__key-mix" aria-hidden="true"><b data-stage="LEARNING" /><b data-stage="REVIEW" /><b data-stage="NOT_STARTED" /></i>{translateUi('Đang học · chờ chấm · chưa bắt đầu')}</li>
        <li><i className="cp-board__key-face" aria-hidden="true">AB</i>{translateUi('Người đang học, theo % đã học')}</li>
        <li><i className="cp-board__key-face" data-idle aria-hidden="true">AB</i>{translateUi(`Bỏ dở hơn ${IDLE_DAYS} ngày`)}</li>
      </ul>
    </div>
  );
}

/** One course of one domain. */
function BoardCell({ domain, course, travellers, selected, onCell, onOpen }: {
  domain: number; course: RoadCourse; travellers: RoadTraveller[]; selected: boolean;
  onCell: (cell: BoardCellKey | null) => void; onOpen: (employeeId: string) => void;
}) {
  useUiLanguage();
  const owned = course.course?.owned ?? true;
  const need = course.need.length;
  const level = ROAD_LEVELS[course.level];
  const where = `${shortName(domain)} · ${level}`;
  const pick = () => onCell(selected ? null : { domain, level: course.level });
  if (need === 0) {
    return <div className="cp-board__cell" data-level={course.level} data-empty><span className="cp-board__none">{translateUi('Không ai cần')}</span></div>;
  }
  if (!owned) {
    return (
      <div className="cp-board__cell" data-level={course.level} data-locked data-selected={selected || undefined}>
        <button type="button" className="cp-board__pick" aria-pressed={selected} onClick={pick}
          aria-label={translateUi(`${where}: ${need} người cần, chưa mua khóa`)}>
          <Lock size={14} aria-hidden="true" /><b>{need}</b><span>{translateUi('người cần')}</span>
        </button>
        {course.course && (
          <Link to={`/enterprise/courses/${course.course.courseId}`} className="cp-board__buy" aria-label={translateUi(`Mua khóa ${where}`)}>
            {translateUi('Mua')}<ArrowRight size={13} aria-hidden="true" />
          </Link>
        )}
      </div>
    );
  }
  const count = (stage: GapStage) => course.need.filter((item) => item.stage === stage).length;
  const parts: [GapStage, number][] = [['LEARNING', count('LEARNING')], ['REVIEW', count('REVIEW')], ['NOT_STARTED', count('NOT_STARTED')]];
  const lastX = Array.from({ length: LANES }, () => -100);
  const placed: { traveller: RoadTraveller; x: number; lane: number }[] = [];
  let hidden = 0;
  for (const traveller of [...travellers].sort((a, b) => a.progress - b.progress)) {
    const x = Math.max(0, Math.min(100, traveller.progress));
    const lane = lastX.findIndex((last) => x - last >= LANE_GAP);
    if (lane < 0) { hidden += 1; continue; }
    lastX[lane] = x;
    placed.push({ traveller, x, lane });
  }
  const summary = parts.filter(([, n]) => n > 0).map(([stage, n]) => `${n} ${GAP_STAGE_LABEL[stage].toLocaleLowerCase('vi')}`).join(', ');
  return (
    <div className="cp-board__cell" data-level={course.level} data-selected={selected || undefined}>
      <button type="button" className="cp-board__pick" aria-pressed={selected} onClick={pick}
        aria-label={translateUi(`${where}: ${need} người cần học (${summary})`)}>
        <b>{need}</b><span>{translateUi('cần học')}</span>
      </button>
      <span className="cp-board__lane">
        <span className="cp-board__track" aria-hidden="true" />
        {placed.map(({ traveller, x, lane }) => {
          const idle = traveller.stage === 'LEARNING' && traveller.idleDays != null && traveller.idleDays >= IDLE_DAYS;
          const label = translateUi(`${traveller.name} · ${shortName(domain)} ${level}: ${traveller.stage === 'REVIEW'
            ? 'chờ chấm bài cuối khóa' : `đã học ${traveller.progress}%`}${idle ? `, ${traveller.idleDays} ngày chưa vào` : ''}`);
          return (
            <button key={traveller.employeeId} type="button" className="cp-road__face" data-stage={traveller.stage} data-idle={idle || undefined}
              data-lane={lane} style={{ left: `${x}%` }} aria-label={label} data-tip={label} onClick={() => onOpen(traveller.employeeId)}>
              {initials(traveller.name)}
            </button>
          );
        })}
        {hidden > 0 && <span className="cp-road__more" title={translateUi(`Còn ${hidden} người nữa đang học khóa này`)}>+{hidden}</span>}
      </span>
      <span className="cp-board__mix" aria-hidden="true" title={translateUi(summary)}>
        {parts.map(([stage, n]) => n > 0 && <i key={stage} data-stage={stage} style={{ flexGrow: n }} />)}
      </span>
    </div>
  );
}

const RADAR_SIZE = 340;
const RADAR_CENTER = RADAR_SIZE / 2;
const RADAR_RADIUS = 124;

function radarPoint(level: number, index: number, count: number, radius = RADAR_RADIUS): [number, number] {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / count;
  const r = (radius * Math.max(0, Math.min(3, level))) / 3;
  return [RADAR_CENTER + r * Math.cos(angle), RADAR_CENTER + r * Math.sin(angle)];
}
const radarPolygon = (values: number[]) => values.map((v, i) => radarPoint(v, i, values.length).map((n) => n.toFixed(1)).join(',')).join(' ');

/** The company's (or position's) shape over the domains: required (dashed violet), at the survey (light), now (dark). */
function DomainRadar({ domains }: { domains: ScopeDomain[] }) {
  useUiLanguage();
  const [active, setActive] = useState<number | null>(null);
  const count = domains.length;
  const focus = active == null ? null : domains[active];
  return (
    <section className="cp-card cp-radar" aria-label={translateUi('Năng lực theo lĩnh vực')}>
      <header className="cp-card__head">
        <h2>{translateUi('Năng lực theo lĩnh vực')}</h2>
        <ul className="cp-legend" aria-label={translateUi('Chú giải')}>
          <li><i className="cp-swatch cp-swatch--req" aria-hidden="true" />{translateUi('Cần đạt')}</li>
          <li><i className="cp-swatch cp-swatch--before" aria-hidden="true" />{translateUi('Lúc khảo sát')}</li>
          <li><i className="cp-swatch cp-swatch--now" aria-hidden="true" />{translateUi('Đã xác nhận')}</li>
        </ul>
      </header>
      {count < 3 ? (
        <ul className="cp-radar__fallback">
          {domains.map((d) => (
            <li key={d.number}>{translateUi(shortName(d.number, d.name))}: {translateUi(levelName(d.atSurvey))} → {translateUi(levelName(d.now))} / {translateUi(levelName(d.required))}</li>
          ))}
        </ul>
      ) : (
        <div className="cp-radar__stage">
          <svg viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`} role="img"
            aria-label={translateUi('Biểu đồ mạng nhện: mức trung bình mỗi lĩnh vực lúc khảo sát, đã xác nhận và mức cần đạt')}>
            <defs>
              <radialGradient id="cp-radar-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#eef4ff" stopOpacity="0.9" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </radialGradient>
            </defs>
            {/* Level rings, outer first: Nâng cao / Trung cấp / Cơ bản (thin light lines, a very light glow inside). */}
            {[3, 2, 1].map((level) => (
              <polygon key={level} className="cp-radar__ring" data-level={level} points={radarPolygon(domains.map(() => level))} />
            ))}
            {domains.map((_, i) => {
              const [x, y] = radarPoint(3, i, count);
              return <line key={i} className="cp-radar__axis" x1={RADAR_CENTER} y1={RADAR_CENTER} x2={x} y2={y} />;
            })}
            <polygon className="cp-radar__shape cp-radar__shape--req" points={radarPolygon(domains.map((d) => d.required))} />
            <polygon className="cp-radar__shape cp-radar__shape--before" points={radarPolygon(domains.map((d) => d.atSurvey))} />
            <polygon className="cp-radar__shape cp-radar__shape--now" points={radarPolygon(domains.map((d) => d.now))} />
            {domains.map((d, i) => {
              const [x, y] = radarPoint(d.now, i, count);
              return <circle key={d.number} className="cp-radar__dot" data-active={active === i || undefined} cx={x} cy={y} r={active === i ? 6 : 4} />;
            })}
          </svg>
          {domains.map((d, i) => {
            const [x, y] = radarPoint(3, i, count, RADAR_RADIUS + 30);
            const Icon = DOMAIN_ICONS[d.number - 1] ?? Database;
            return (
              <button key={d.number} type="button" className="cp-radar__label" data-domain={d.number} data-active={active === i || undefined}
                style={{ left: `${(x / RADAR_SIZE) * 100}%`, top: `${(y / RADAR_SIZE) * 100}%` }}
                onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                aria-label={translateUi(`${d.name}: lúc khảo sát ${formatLevel(d.atSurvey)}, đã xác nhận ${formatLevel(d.now)}, cần đạt ${formatLevel(d.required)}`)}>
                <Icon size={14} aria-hidden="true" />{translateUi(shortName(d.number, d.name))}
                {d.belowNow > 0 && <em>{d.belowNow}</em>}
              </button>
            );
          })}
          {focus && (
            <div className="cp-radar__tip" role="status">
              <strong>{translateUi(focus.name)}</strong>
              <span>{translateUi('Lúc khảo sát')}: {translateUi(levelName(focus.atSurvey))} ({formatLevel(focus.atSurvey)})</span>
              <span>{translateUi('Đã xác nhận')}: {translateUi(levelName(focus.now))} ({formatLevel(focus.now)})</span>
              <span>{translateUi('Cần đạt')}: {translateUi(levelName(focus.required))}</span>
              {focus.belowNow > 0 && <span className="cp-radar__tip-warn">{translateUi(`${focus.belowNow} người còn thiếu`)}</span>}
            </div>
          )}
          {/* A table view of the radar for screen readers (a table ignores the 1px width, so the wrapper hides it). */}
          <div className="sr-only"><table>
            <caption>{translateUi('Năng lực theo lĩnh vực')}</caption>
            <thead><tr><th>{translateUi('Lĩnh vực')}</th><th>{translateUi('Lúc khảo sát')}</th><th>{translateUi('Đã xác nhận')}</th><th>{translateUi('Cần đạt')}</th></tr></thead>
            <tbody>{domains.map((d) => <tr key={d.number}><td>{d.name}</td><td>{formatLevel(d.atSurvey)}</td><td>{formatLevel(d.now)}</td><td>{formatLevel(d.required)}</td></tr>)}</tbody>
          </table></div>
        </div>
      )}
      {count >= 3 && (
        // Which ring is which level, under the plot so no label sits on the shapes.
        <ul className="cp-radar__rings" aria-label={translateUi('Các vòng của biểu đồ')}>
          {[1, 2, 3].map((level) => (
            <li key={level} data-level={level}><RingKey level={level} />{translateUi(`Vòng ${level === 3 ? 'ngoài' : level === 2 ? 'giữa' : 'trong'}: ${LEVELS[level]}`)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Mini radar: three nested hexagons, the ring of `level` drawn in its colour. */
function RingKey({ level }: { level: number }) {
  const hex = (r: number) => Array.from({ length: 6 }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.PI / 3) * i;
    return `${(12 + r * Math.cos(angle)).toFixed(1)},${(12 + r * Math.sin(angle)).toFixed(1)}`;
  }).join(' ');
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      {[3, 2, 1].map((ring) => (
        <polygon key={ring} points={hex(ring * 3.6)} data-on={ring === level || undefined} />
      ))}
    </svg>
  );
}

/** Positions, weakest first: share of the required level met at the survey (ring) → now (dot). Click = scope. */
function PositionDumbbells({ data, selected, onPick }: { data: CapabilityProgress; selected: string; onPick: (key: string) => void }) {
  useUiLanguage();
  const rows = useMemo(() => data.positions
    .map((p) => ({ ...p, key: positionKey(p.positionId), view: scopeView(data, positionKey(p.positionId), 0) }))
    .sort((a, b) => (a.view.metNow ?? 101) - (b.view.metNow ?? 101) || a.name.localeCompare(b.name, 'vi')), [data]);
  return (
    <section className="cp-card cp-depts" aria-label={translateUi('Vị trí')}>
      <header className="cp-card__head">
        <h2>{translateUi('Vị trí')}</h2>
        <span className="cp-axis-note">{translateUi('% đạt chuẩn')}</span>
      </header>
      <ul className="cp-depts__list">
        {rows.map((row) => {
          const before = row.view.metAtSurvey;
          const now = row.view.metNow;
          const delta = now != null && before != null ? now - before : 0;
          return (
            <li key={row.key}>
              <button type="button" className="cp-dept" aria-pressed={selected === row.key}
                onClick={() => onPick(selected === row.key ? '' : row.key)}
                aria-label={translateUi(row.employees === 0 ? `${row.name}: chưa có người` : now == null ? `${row.name}: chưa có kết quả` : `${row.name}: đạt chuẩn ${before}% lúc khảo sát, ${now}% đã xác nhận`)}>
                <span className="cp-dept__name">{row.name}</span>
                <span className="cp-dept__cells" aria-hidden="true">
                  {data.domains.map((domain) => {
                    const cell = row.view.domains.find((d) => d.number === domain.number);
                    const met = cell ? (cell.compared - cell.belowNow) / cell.compared : null;
                    return (
                      <i key={domain.number} data-none={met == null || undefined} style={{ '--met': met ?? 0 } as React.CSSProperties}
                        title={`${shortName(domain.number, domain.name)}: ${met == null ? 'chưa có kết quả' : `${Math.round(met * 100)}% đạt`}`} />
                    );
                  })}
                </span>
                <span className="cp-dept__track" aria-hidden="true">
                  {now != null && before != null && (
                    <>
                      <span className="cp-dept__span" style={{ left: `${Math.min(before, now)}%`, width: `${Math.abs(now - before)}%` }} />
                      <span className="cp-dept__before" style={{ left: `${before}%` }} />
                      <span className="cp-dept__now" style={{ left: `${now}%` }} />
                    </>
                  )}
                </span>
                <span className="cp-dept__value">
                  {now == null ? <small>{translateUi(row.employees === 0 ? 'Chưa có người' : 'Chưa có')}</small> : <>{now}%{delta > 0 && <em>▲{delta}</em>}</>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <ul className="cp-legend cp-depts__legend" aria-label={translateUi('Chú giải')}>
        <li><i className="cp-dot cp-dot--before" aria-hidden="true" />{translateUi('Lúc khảo sát')}</li>
        <li><i className="cp-dot cp-dot--now" aria-hidden="true" />{translateUi('Đã xác nhận')}</li>
        <li><i className="cp-cells-key" aria-hidden="true" />{translateUi('6 lĩnh vực · đậm = đạt nhiều')}</li>
      </ul>
    </section>
  );
}

const topGap = (person: CapabilityProgressEmployee) => domainsBelow(person)
  .sort((a, b) => (b.required - b.now!) - (a.required - a.now!))[0];

type PeopleProps = {
  behaviorOf: ReadonlyMap<string, BehaviorEmployee>;
  learningOf: ReadonlyMap<string, GapLearning[]>;
  onOpen: (employeeId: string) => void;
};

/** Where the learning of one gap stands, in a few words: "Đang học Trung cấp · 60%", "Chưa mua Nâng cao". */
function learnText(gap: GapLearning) {
  const level = LEVELS[gap.course.level];
  if (gap.stage === 'LEARNING') {
    const idle = gap.idleDays != null && gap.idleDays >= IDLE_DAYS ? ` · ${gap.idleDays} ngày chưa vào` : '';
    return `Đang học ${level} · ${gap.progress}%${idle}`;
  }
  if (gap.stage === 'REVIEW') return `Chờ chấm ${level}`;
  return gap.stage === 'NOT_BOUGHT' ? `Chưa mua khóa ${level}` : `Chưa học ${level}`;
}

function LearnTag({ gap }: { gap?: GapLearning }) {
  useUiLanguage();
  if (!gap) return null;
  const idle = gap.stage === 'LEARNING' && gap.idleDays != null && gap.idleDays >= IDLE_DAYS;
  return <span className="cp-learn-tag" data-stage={gap.stage} data-idle={idle || undefined}>{translateUi(learnText(gap))}</span>;
}

/** Who still lacks most, beside the positions: name, position, the most urgent domain and how many domains are below. */
function NeedsCard({ view, behaviorOf, learningOf, onOpen }: { view: ScopeView } & PeopleProps) {
  useUiLanguage();
  const shortOf = (person: CapabilityProgressEmployee) => `${domainsBelow(person).length}/${comparedDomains(person).length}`;
  // When everyone listed lacks the same share, say it once above the list instead of the same pill on every row.
  const shared = view.needs.length > 1 && view.needs.every((person) => shortOf(person) === shortOf(view.needs[0])) ? shortOf(view.needs[0]) : null;
  return (
    <section className="cp-card cp-hl cp-needs" data-tone="need" aria-label={translateUi('Cần hỗ trợ')}>
      <div className="cp-needs__head">
        <h2>{translateUi('Cần hỗ trợ')}</h2>
        {shared && <small>{translateUi(`${view.needs.length} người · đều chưa đạt ${shared} lĩnh vực`)}</small>}
      </div>
      {view.needs.length === 0 ? <p className="cp-muted">{translateUi('Mọi người đã đạt mức cần đạt.')}</p> : (
        <ul>{view.needs.map((person) => {
          const gap = topGap(person);
          return (
            <li key={person.employeeId}>
              <button type="button" className="cp-hl__row" onClick={() => onOpen(person.employeeId)}>
                <span className="cp-avatar" data-tone="need" aria-hidden="true">{initials(person.name)}</span>
                <span className="cp-hl__who">
                  <strong>{person.name}<small>{person.positionName ?? person.departmentName}</small></strong>
                  {gap && <span className="cp-hl__note" data-domain={gap.number}>{translateUi(shortName(gap.number, gap.name))}: {translateUi(LEVELS[gap.now!])} → {translateUi(`cần ${LEVELS[gap.required]}`)}</span>}
                  {gap && <LearnTag gap={learningOf.get(person.employeeId)?.find((item) => item.domain === gap.number)} />}
                </span>
                <span className="cp-hl__tags">
                  {!shared && <span className="cp-pill" data-tone="need">{translateUi(`Chưa đạt ${shortOf(person)} lĩnh vực`)}</span>}
                  <BehaviorBadge employee={behaviorOf.get(person.employeeId)} />
                </span>
              </button>
            </li>
          );
        })}</ul>
      )}
    </section>
  );
}

/** Everyone, behind one button: the owner looks at the charts first. */
function AllPeople({ people, behaviorOf, learningOf, onOpen }: { people: CapabilityProgressEmployee[] } & PeopleProps) {
  useUiLanguage();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const visible = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi');
    return query ? people.filter((person) => person.name.toLocaleLowerCase('vi').includes(query)) : people;
  }, [people, search]);
  return (
    <section className="cp-card cp-people" aria-label={translateUi('Tất cả nhân viên')}>
      <button type="button" className="cp-people__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {translateUi(`Tất cả nhân viên (${people.length})`)}<ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <>
          <label className="cp-search">
            <Search size={15} aria-hidden="true" />
            <input value={search} onChange={(event) => { setSearch(event.target.value); setShown(PAGE); }}
              aria-label={translateUi('Tìm nhân viên')} placeholder={translateUi('Tìm nhân viên')} />
          </label>
          <ul>
            {visible.slice(0, shown).map((person) => {
              const gaps = domainsBelow(person);
              const improved = domainsImproved(person).length;
              return (
                <li key={person.employeeId}>
                  <button type="button" className="cp-person" onClick={() => onOpen(person.employeeId)}>
                    <span className="cp-avatar" aria-hidden="true">{initials(person.name)}</span>
                    <span className="cp-person__who">
                      <strong>{person.name}</strong>
                      <small>{[...new Set([person.positionName, person.departmentName].filter(Boolean))].join(' · ')}</small>
                    </span>
                    <span className="cp-person__gaps">
                      {!person.assessed ? <span className="cp-chip" data-state="none">{translateUi('Chưa có kết quả khảo sát')}</span>
                        : gaps.length === 0 ? <span className="cp-chip" data-state="met">{translateUi('Đã đạt đủ')}</span>
                        : gaps.map((d) => {
                          const learn = learningOf.get(person.employeeId)?.find((item) => item.domain === d.number);
                          return (
                            <span key={d.categoryId} className="cp-chip" data-domain={d.number}>
                              {translateUi(shortName(d.number, d.name))}: {translateUi(LEVELS[d.now!])} → {translateUi(`cần ${LEVELS[d.required]}`)}
                              {learn && <small className="cp-chip__learn" data-stage={learn.stage}>{translateUi(learnText(learn))}</small>}
                            </span>
                          );
                        })}
                    </span>
                    <span className="cp-person__tags">
                      {improved > 0 && <span className="cp-pill" data-tone="up">{translateUi(`Lên mức ở ${improved} lĩnh vực`)}</span>}
                      <BehaviorBadge employee={behaviorOf.get(person.employeeId)} />
                    </span>
                    <ArrowRight className="cp-person__go" size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
          {visible.length === 0 && <p className="cp-muted">{translateUi('Không có nhân viên phù hợp.')}</p>}
          {visible.length > shown && (
            <button type="button" className="cp-more" onClick={() => setShown(shown + PAGE)}>
              {translateUi(`Xem thêm ${Math.min(PAGE, visible.length - shown)} người`)}
            </button>
          )}
        </>
      )}
    </section>
  );
}
