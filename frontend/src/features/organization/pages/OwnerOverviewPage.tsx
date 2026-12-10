import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BrainCircuit,
  Check,
  Database,
  Lightbulb,
  Lock,
  MailWarning,
  MessagesSquare,
  PenTool,
  Send,
  ShieldCheck,
  ShoppingCart,
  UserRoundX,
  X,
} from 'lucide-react';
import { useCourseProgress, useLearningActivity } from '@/hooks/use-analytics';
import { useCourseCatalog } from '@/hooks/use-assignments';
import { useOrganizationOverview } from '@/hooks/use-organization';
import { useCapabilityProgress } from '@/hooks/use-skill-gaps';
import { PageLoading } from '@/components/shared/LoadingState';
import type { CourseProgress, CourseProgressCourse, LearningActivity } from '@/services/analytics.service';
import type { CapabilityProgress } from '@/services/intelligence.service';
import { OwnerFilterSelect } from '../components/OwnerFilterSelect';
import { SendAnnouncementModal } from '../components/SendAnnouncementModal';
import { positionKey, scopeView } from '../lib/capability-progress';
import { busiestCourse, gapPipeline, IDLE_DAYS, learningRoads, type GapStage, type RoadCourse } from '../lib/course-progress';
import {
  courseWheel,
  todoItems,
  whenText,
  type TodoItem,
  type WheelCourse,
} from '../lib/owner-overview';
import './owner-overview.css';

const DOMAIN_ICONS = [Database, MessagesSquare, PenTool, ShieldCheck, Lightbulb, BrainCircuit];
const DOMAIN_SHORT = ['Dữ liệu', 'Giao tiếp', 'Sáng tạo', 'An toàn', 'Giải quyết vấn đề', 'Trí tuệ nhân tạo'];
/** The two hues of each domain on the course wheel (as on Khóa học), pastel for Cơ bản → bright for Nâng cao. */
const DOMAIN_COLORS: [string, string][] = [
  ['#5fd8cb', '#1f97c4'], ['#8fb6fb', '#4766e0'], ['#ee9cf7', '#8d5cf6'],
  ['#6fdea4', '#11a07a'], ['#fdb27a', '#e5603f'], ['#b6a6fb', '#6552e6'],
];
const LEVEL_NAMES = ['', 'Cơ bản', 'Trung cấp', 'Nâng cao'];
/** Last two words' first letters: "Nguyễn Văn An" → "VA". */
const initials = (name: string) => name.trim().split(/\s+/).slice(-2).map((word) => word[0]?.toLocaleUpperCase('vi') ?? '').join('');

/**
 * OW-01 · Tổng quan, the owner's page once the organization uses the platform for real. One picture per question:
 * how far each domain is from the required level (a tube per domain), which courses the company has (a small course
 * wheel), how people climb towards the required level course by course (a road map, one road per domain), whether
 * people learn (weeks of courses started / finished) and who just finished one — plus what to act on now.
 */
export function OwnerOverviewPage() {
  useUiLanguage();
  const [announcing, setAnnouncing] = useState(false);
  const organization = useOrganizationOverview();
  const progress = useCapabilityProgress();
  const catalog = useCourseCatalog({});
  const activity = useLearningActivity();
  const learning = useCourseProgress();

  const courses = useMemo(() => courseWheel(catalog.data?.items ?? []), [catalog.data]);
  const progressByCode = useMemo(() => new Map((learning.data?.courses ?? []).map((course) => [course.code, course])), [learning.data]);
  const todo = useMemo(() => (organization.data && progress.data
    ? todoItems({ pendingInvites: organization.data.members.pending, people: progress.data.people, courses: catalog.data ? courses : [] })
    : []), [organization.data, progress.data, catalog.data, courses]);

  if (organization.isLoading) return <PageLoading label={translateUi('Đang tải tổng quan')} />;
  if (organization.isError || !organization.data) {
    return <div className="ov-page"><p className="ov-error">{translateUi('Không thể tải thông tin tổng quan doanh nghiệp')}</p></div>;
  }

  return (
    <div className="ov-page">
      <header className="ov-header">
        <div>
          <h1>{translateUi('Tổng quan')}</h1>
          <p>{organization.data.name}</p>
        </div>
        <div className="ov-header__actions">
          <button type="button" className="ov-btn ov-btn--primary" onClick={() => setAnnouncing(true)}>
            <Send size={15} aria-hidden="true" />{translateUi('Gửi thông báo')}
          </button>
        </div>
      </header>

      {todo.length > 0 && <TodoStrip items={todo} />}

      <div className="ov-grid">
        <DomainGapCard data={progress.data} loading={progress.isLoading} failed={progress.isError} />
        <CoursesCard courses={courses} progress={progressByCode} loading={catalog.isLoading} failed={catalog.isError} />
        <GapMapCard data={progress.data} learning={learning.data}
          loading={progress.isLoading || learning.isLoading} failed={progress.isError || learning.isError} />
        <RhythmCard data={activity.data} loading={activity.isLoading} failed={activity.isError} />
        <RecentCard data={activity.data} loading={activity.isLoading} failed={activity.isError} />
      </div>

      {announcing && <SendAnnouncementModal open={announcing} onClose={() => setAnnouncing(false)} />}
    </div>
  );
}

const TODO_ICONS: Record<TodoItem['key'], typeof MailWarning> = { invites: MailWarning, positions: UserRoundX, courses: ShoppingCart };

function TodoStrip({ items }: { items: TodoItem[] }) {
  useUiLanguage();
  return (
    <section className="ov-todo" aria-label={translateUi('Cần làm')}>
      <h2>{translateUi('Cần làm')}</h2>
      <ul>
        {items.map((item) => {
          const Icon = TODO_ICONS[item.key];
          return (
            <li key={item.key}>
              <Link to={item.to}><Icon size={16} aria-hidden="true" />{translateUi(item.label)}<ArrowRight size={14} aria-hidden="true" /></Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function CardState({ loading, failed, children }: { loading: boolean; failed: boolean; children: React.ReactNode }) {
  useUiLanguage();
  if (loading) return <div className="ov-skeleton" aria-busy="true" aria-label={translateUi('Đang tải')} />;
  if (failed) return <p className="ov-muted">{translateUi('Chưa tải được dữ liệu.')}</p>;
  return <>{children}</>;
}

const STOP_NAMES = ['Chưa đạt', 'Cơ bản', 'Trung cấp', 'Nâng cao'];
/** Circumference of the "Đã đạt" ring (r = 15). */
const RING = 2 * Math.PI * 15;
const formatLevel = (level: number) => level.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

/**
 * Where the company stands per domain: one tube per domain, filled up to the average level now, the level the
 * positions require marked on it and the part still missing hatched; a tick shows where the fill was at the survey.
 * Same content as "Kết quả theo lĩnh vực" (now vs required, shortfall), drawn as tubes so each domain is read alone.
 */
function DomainGapCard({ data, loading, failed }: { data?: CapabilityProgress; loading: boolean; failed: boolean }) {
  useUiLanguage();
  const view = useMemo(() => (data ? scopeView(data) : null), [data]);
  const below = data ? data.people.filter((p) => p.assessed && p.gapsNow > 0).length : 0;
  return (
    <section className="ov-card ov-tubes" aria-label={translateUi('Khoảng trống theo lĩnh vực')}>
      <div className="ov-card__head">
        <h2>{translateUi('Khoảng trống theo lĩnh vực')}</h2>
        <Link to="/enterprise/skill-gap" className="ov-link">{translateUi('Khoảng trống năng lực')}<ArrowRight size={14} aria-hidden="true" /></Link>
      </div>
      <CardState loading={loading} failed={failed}>
        {view && view.domains.length === 0 ? (
          <div className="ov-empty">
            <strong>{translateUi('Chưa có kết quả khảo sát để so sánh')}</strong>
            <Link to="/enterprise/members" className="ov-link">{translateUi('Xem nhân sự')}<ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        ) : view && (
          <>
            <p className="ov-tubes__headline"><b>{below}</b> {translateUi(`trong ${view.assessed} người chưa đạt chuẩn`)}</p>
            <div className="ov-tubes__plot">
              <ul className="ov-tubes__axis" aria-hidden="true">
                {[3, 2, 1, 0].map((level) => <li key={level} style={{ bottom: `${(level / 3) * 100}%` }}><span>{translateUi(STOP_NAMES[level])}</span></li>)}
              </ul>
              <ol className="ov-tubes__cols">
                {view.domains.map((d) => {
                  const Icon = DOMAIN_ICONS[d.number - 1] ?? Lightbulb;
                  const short = Math.max(0, d.required - d.now);
                  const name = translateUi(DOMAIN_SHORT[d.number - 1] ?? d.name);
                  const tip = translateUi(`${DOMAIN_SHORT[d.number - 1] ?? d.name}: đã xác nhận ${formatLevel(d.now)} · cần đạt ${formatLevel(d.required)} · lúc khảo sát ${formatLevel(d.atSurvey)} · ${d.belowNow}/${d.compared} người chưa đạt`);
                  return (
                    <li key={d.number} className="ov-tube" tabIndex={0} aria-label={tip} data-tip={tip}
                      style={{ '--now': `${(d.now / 3) * 100}%`, '--req': `${(d.required / 3) * 100}%`, '--was': `${(d.atSurvey / 3) * 100}%` } as CSSProperties}>
                      <span className="ov-tube__glass" aria-hidden="true">
                        <span className="ov-tube__short" data-met={short < 0.05 || undefined}>
                          {short < 0.05 ? <><Check size={12} />{translateUi('Đạt')}</> : translateUi(`thiếu ${formatLevel(short)}`)}
                        </span>
                        <i className="ov-tube__fill" />
                        {short >= 0.05 && <i className="ov-tube__gap" />}
                        <i className="ov-tube__req" />
                        <i className="ov-tube__was" />
                      </span>
                      <span className="ov-tube__name" aria-hidden="true"
                        style={{ '--dom': DOMAIN_COLORS[d.number - 1]?.[1] } as CSSProperties}><Icon size={13} />{name}</span>
                      <span className="ov-tube__count" aria-hidden="true">{translateUi(`${d.belowNow}/${d.compared} chưa đạt`)}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
            <ul className="ov-legend ov-tubes__legend" aria-label={translateUi('Chú giải')}>
              <li><i className="ov-tubes__key-now" aria-hidden="true" />{translateUi('Đã xác nhận (trung bình)')}</li>
              <li><i className="ov-tubes__key-req" aria-hidden="true" />{translateUi('Mức cần đạt')}</li>
              <li><i className="ov-tubes__key-gap" aria-hidden="true" />{translateUi('Còn thiếu')}</li>
              <li><i className="ov-tubes__key-was" aria-hidden="true" />{translateUi('Lúc khảo sát')}</li>
            </ul>
            <div className="sr-only"><table>
              <caption>{translateUi('Khoảng trống theo lĩnh vực: mức trung bình đã xác nhận, lúc khảo sát và mức cần đạt')}</caption>
              <thead><tr><th>{translateUi('Lĩnh vực')}</th><th>{translateUi('Đã xác nhận')}</th><th>{translateUi('Lúc khảo sát')}</th><th>{translateUi('Cần đạt')}</th><th>{translateUi('Chưa đạt')}</th></tr></thead>
              <tbody>{view.domains.map((d) => (
                <tr key={d.number}><td>{translateUi(DOMAIN_SHORT[d.number - 1] ?? d.name)}</td><td>{formatLevel(d.now)}</td><td>{formatLevel(d.atSurvey)}</td><td>{formatLevel(d.required)}</td><td>{d.belowNow}/{d.compared}</td></tr>
              ))}</tbody>
            </table></div>
          </>
        )}
      </CardState>
    </section>
  );
}

/**
 * How people climb to the required level, course by course: a compact board, a row per domain × a tile per course
 * (Cơ bản → Trung cấp → Nâng cao, {@link MapTile}), a ring of the people already at their level. A tile opens who is
 * where with it; a position picker narrows the map. Same counts as "Tiến độ học để đạt chuẩn" on Khoảng trống năng lực.
 */
function GapMapCard({ data, learning, loading, failed }: {
  data?: CapabilityProgress; learning?: CourseProgress; loading: boolean; failed: boolean;
}) {
  useUiLanguage();
  const [position, setPosition] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const positions = useMemo(() => {
    const byKey = new Map<string, { name: string; people: number }>();
    for (const person of data?.people ?? []) {
      if (!person.assessed) continue;
      const key = positionKey(person.positionId);
      const entry = byKey.get(key) ?? { name: person.positionName ?? 'Chưa có vị trí', people: 0 };
      entry.people += 1;
      byKey.set(key, entry);
    }
    return [...byKey.entries()].map(([key, entry]) => ({ key, ...entry }))
      .sort((a, b) => Number(a.key === 'none') - Number(b.key === 'none') || a.name.localeCompare(b.name, 'vi'));
  }, [data]);
  const scoped = position && positions.some((p) => p.key === position) ? position : '';
  const view = useMemo(() => {
    if (!data || !learning) return null;
    const people = (scoped ? data.people.filter((p) => positionKey(p.positionId) === scoped) : data.people).filter((p) => p.assessed);
    const pipeline = gapPipeline(people, learning);
    const roads = learningRoads(people, learning, pipeline.items);
    return { pipeline, roads, busiest: busiestCourse(roads), assessed: people.length };
  }, [data, learning, scoped]);
  const selected = view && open ? view.roads.flatMap((road) => road.courses.map((course) => ({ domain: road.domain, course })))
    .find((item) => `${item.domain}-${item.course.level}` === open && item.course.need.length > 0) : undefined;
  const busiest = view?.busiest;
  const toggle = (key: string) => setOpen(open === key ? null : key);
  return (
    <section className="ov-card ov-map" aria-label={translateUi('Bản đồ khoảng trống')}>
      <div className="ov-card__head">
        <h2>{translateUi('Bản đồ khoảng trống')}</h2>
        {positions.length > 1 && (
          <OwnerFilterSelect icon="filter" label={translateUi('Vị trí')} value={scoped} menuMinWidth={240}
            onChange={(value) => { setPosition(value); setOpen(null); }}
            options={[{ value: '', label: 'Tất cả vị trí' }, ...positions.map((p) => ({ value: p.key, label: `${p.name} · ${p.people} người` }))]} />
        )}
      </div>
      <CardState loading={loading} failed={failed}>
        {view && view.assessed === 0 ? (
          <div className="ov-empty"><strong>{translateUi('Chưa có kết quả khảo sát để so sánh')}</strong></div>
        ) : view && (
          <>
            <div className="ov-map__headline">
              <p><b>{view.pipeline.learningPeople}</b> {translateUi('người đang học để đạt chuẩn')}</p>
              {view.pipeline.idlePeople > 0 && <span className="ov-pill" data-tone="warn">{translateUi(`${view.pipeline.idlePeople} người bỏ dở, hơn ${IDLE_DAYS} ngày chưa vào học`)}</span>}
              {busiest && (
                <p className="ov-map__busiest">
                  {translateUi('Khóa đông nhất')}:{' '}
                  <button type="button" onClick={() => setOpen(`${busiest.domain}-${busiest.course.level}`)}>
                    {translateUi(DOMAIN_SHORT[busiest.domain - 1])} · {translateUi(LEVEL_NAMES[busiest.course.level])}
                  </button>
                  {' · '}{translateUi(`${busiest.course.need.length} người cần học`)}
                </p>
              )}
            </div>
            <div className="ov-mb">
              <div className="ov-mb__head" aria-hidden="true">
                <span />
                {[1, 2, 3].map((level) => (
                  <span key={level} className="ov-mb__level">
                    <i className="ov-mb__bars">{[1, 2, 3].map((bar) => <b key={bar} data-on={bar <= level || undefined} />)}</i>
                    {translateUi(`Khóa ${LEVEL_NAMES[level]}`)}
                  </span>
                ))}
                <span className="ov-mb__donehead">{translateUi('Đã đạt')}</span>
              </div>
              {view.roads.map((road) => {
                const Icon = DOMAIN_ICONS[road.domain - 1] ?? Lightbulb;
                const name = translateUi(DOMAIN_SHORT[road.domain - 1]);
                return (
                  <div key={road.domain} className="ov-mb__row" role="group" aria-label={name} data-domain={road.domain}>
                    <span className="ov-mb__name"><i aria-hidden="true"><Icon size={14} /></i>{name}</span>
                    {road.courses.map((course) => (
                      <MapTile key={course.level} domain={road.domain} course={course}
                        open={open === `${road.domain}-${course.level}`} onToggle={() => toggle(`${road.domain}-${course.level}`)} />
                    ))}
                    <span className="ov-mb__done" data-zero={road.arrived === 0 || undefined}
                      title={translateUi(`${road.arrived}/${road.compared} người đã đạt mức cần đạt`)}>
                      <svg viewBox="0 0 36 36" aria-hidden="true">
                        <circle className="ov-mb__ring-bg" cx="18" cy="18" r="15" />
                        <circle className="ov-mb__ring" cx="18" cy="18" r="15"
                          style={{ strokeDasharray: `${road.compared ? (road.arrived / road.compared) * RING : 0} ${RING}` }} />
                      </svg>
                      <b>{road.arrived}</b>
                    </span>
                  </div>
                );
              })}
              <ul className="ov-mb__legend" aria-label={translateUi('Chú giải')}>
                <li><i className="ov-mb__key-mix" aria-hidden="true"><b data-stage="LEARNING" /><b data-stage="REVIEW" /><b data-stage="NOT_STARTED" /></i>{translateUi('Đang học · chờ chấm · chưa bắt đầu')}</li>
                <li>{translateUi('Bấm một khóa để xem ai đang ở đâu')}</li>
              </ul>
            </div>
            {selected && <StretchDetail domain={selected.domain} course={selected.course} onClose={() => setOpen(null)} />}
            {/* The map as a table for screen readers. */}
            <div className="sr-only"><table>
              <caption>{translateUi('Bản đồ khoảng trống: số người còn phải học từng khóa để đạt mức cần đạt')}</caption>
              <thead><tr>
                <th>{translateUi('Lĩnh vực')}</th>
                {[1, 2, 3].map((level) => <th key={level}>{translateUi(`Khóa ${LEVEL_NAMES[level]}`)}</th>)}
                <th>{translateUi('Đang học')}</th><th>{translateUi('Đã đạt')}</th>
              </tr></thead>
              <tbody>{view.roads.map((road) => (
                <tr key={road.domain}>
                  <td>{translateUi(DOMAIN_SHORT[road.domain - 1])}</td>
                  {road.courses.map((course) => <td key={course.level}>{course.need.length}{course.course && !course.course.owned ? ` (${translateUi('chưa mua')})` : ''}</td>)}
                  <td>{road.travellers.reduce((sum, list) => sum + list.length, 0)}</td>
                  <td>{road.arrived}/{road.compared}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </>
        )}
      </CardState>
    </section>
  );
}

/**
 * One course of one domain on the map: filled with the domain's two hues (pastel for Cơ bản → deeper for Nâng cao, as on
 * the course wheel), how many still have to finish it, how many learn it now, and a thin bar of where they stand; a
 * course not bought is a dashed outline with "Mua". A tile opens who is where with it.
 */
function MapTile({ domain, course, open, onToggle }: { domain: number; course: RoadCourse; open: boolean; onToggle: () => void }) {
  useUiLanguage();
  const need = course.need.length;
  const owned = course.course?.owned ?? true;
  const where = `${DOMAIN_SHORT[domain - 1]} · ${LEVEL_NAMES[course.level]}`;
  if (need === 0) return <div className="ov-mt" data-level={course.level} data-empty><span>{translateUi('Không ai cần')}</span></div>;
  const count = (stage: GapStage) => course.need.filter((item) => item.stage === stage).length;
  if (!owned) {
    return (
      <div className="ov-mt" data-level={course.level} data-locked data-selected={open || undefined}>
        <button type="button" className="ov-mt__pick" aria-expanded={open} aria-controls="ov-stretch-detail" onClick={onToggle}
          aria-label={translateUi(`${where}: ${need} người cần, chưa mua khóa`)}>
          <Lock size={13} aria-hidden="true" /><b>{need}</b><span>{translateUi('người cần')}</span>
        </button>
        {course.course && (
          <Link to={`/enterprise/courses/${course.course.courseId}`} className="ov-mt__buy" aria-label={translateUi(`Mua khóa ${where}`)}>
            {translateUi('Mua')}<ArrowRight size={12} aria-hidden="true" />
          </Link>
        )}
      </div>
    );
  }
  const learning = count('LEARNING') + count('REVIEW');
  const parts: [GapStage, number][] = [['LEARNING', count('LEARNING')], ['REVIEW', count('REVIEW')], ['NOT_STARTED', count('NOT_STARTED')]];
  return (
    <button type="button" className="ov-mt" data-level={course.level} data-selected={open || undefined} aria-expanded={open}
      aria-controls="ov-stretch-detail" aria-label={translateUi(`${where}: ${need} người cần học, ${learning} đang học`)} onClick={onToggle}>
      <span className="ov-mt__num" aria-hidden="true"><b>{need}</b>{translateUi('cần học')}</span>
      {learning > 0 && <span className="ov-mt__learn" aria-hidden="true"><i />{translateUi(`${learning} đang học`)}</span>}
      <span className="ov-mt__mix" aria-hidden="true">
        {parts.map(([stage, n]) => n > 0 && <i key={stage} data-stage={stage} style={{ flexGrow: n }} />)}
      </span>
    </button>
  );
}

const STRETCH_COLUMNS: { key: GapStage; label: string }[] = [
  { key: 'LEARNING', label: 'Đang học' },
  { key: 'REVIEW', label: 'Chờ chấm' },
  { key: 'NOT_STARTED', label: 'Chưa bắt đầu' },
];

/** Who still has to finish one course, by where they stand with it; each person a link to their gaps. */
function StretchDetail({ domain, course, onClose }: { domain: number; course: RoadCourse; onClose: () => void }) {
  useUiLanguage();
  const owned = course.course?.owned ?? true;
  const columns = owned ? STRETCH_COLUMNS : [{ key: 'NOT_BOUGHT' as GapStage, label: 'Chưa mua khóa' }];
  const name = `${translateUi(DOMAIN_SHORT[domain - 1])} · ${translateUi(LEVEL_NAMES[course.level])}`;
  return (
    <div className="ov-pdetail" id="ov-stretch-detail" role="region" aria-label={name}>
      <div className="ov-pdetail__head">
        <strong>{name}</strong>
        <span className="ov-pdetail__sub">{translateUi(`${course.need.length} người cần học`)}</span>
        {course.course && (
          <Link to={`/enterprise/courses/${course.course.courseId}`} className="ov-link">
            {translateUi(owned ? 'Mở khóa học' : 'Mua khóa này')}<ArrowRight size={14} aria-hidden="true" />
          </Link>
        )}
        <button type="button" className="ov-pdetail__close" onClick={onClose} aria-label={translateUi('Đóng')}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="ov-pdetail__cols" data-count={columns.length}>
        {columns.map((column) => {
          const people = course.need.filter((item) => item.stage === column.key)
            .sort((a, b) => b.progress - a.progress || a.person.name.localeCompare(b.person.name, 'vi'));
          return (
            <section key={column.key} data-stage={column.key} aria-label={translateUi(column.label)}>
              <h3><i data-stage={column.key} aria-hidden="true" />{translateUi(column.label)}<b>{people.length}</b></h3>
              {people.length === 0 ? <p className="ov-pdetail__none">—</p> : (
                <ul>
                  {people.map((item) => (
                    <li key={item.employeeId}>
                      <Link to={`/enterprise/skill-gap/${item.employeeId}`} className="ov-pperson">
                        <span className="ov-pperson__av" aria-hidden="true">{initials(item.person.name)}</span>
                        <span className="ov-pperson__who"><strong>{item.person.name}</strong>{item.person.positionName && <small>{item.person.positionName}</small>}</span>
                        <span className="ov-pperson__tags">
                          {item.stage === 'LEARNING' && <em>{item.progress}%</em>}
                          {item.idleDays != null && item.idleDays >= IDLE_DAYS && <em data-tone="warn">{translateUi(`${item.idleDays} ngày chưa vào`)}</em>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

const WHEEL = { size: 216, center: 108, rings: [[42, 62], [64.5, 83], [85.5, 103]] as const, gapDeg: 2.4 };

const polar = (radius: number, deg: number) => {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [WHEEL.center + radius * Math.cos(rad), WHEEL.center + radius * Math.sin(rad)];
};

function segmentPath(domain: number, level: number) {
  const [inner, outer] = WHEEL.rings[level - 1];
  const start = (domain - 1) * 60 - 30 + WHEEL.gapDeg / 2;
  const end = domain * 60 - 30 - WHEEL.gapDeg / 2;
  const [x1, y1] = polar(outer, start);
  const [x2, y2] = polar(outer, end);
  const [x3, y3] = polar(inner, end);
  const [x4, y4] = polar(inner, start);
  return `M${x1},${y1} A${outer},${outer} 0 0 1 ${x2},${y2} L${x3},${y3} A${inner},${inner} 0 0 0 ${x4},${y4} Z`;
}

/** The company's 18 courses as a small course wheel (as on Khóa học): filled = owned, dashed = still to buy. */
function CoursesCard({ courses, progress, loading, failed }: {
  courses: WheelCourse[]; progress: ReadonlyMap<string, CourseProgressCourse>; loading: boolean; failed: boolean;
}) {
  useUiLanguage();
  const navigate = useNavigate();
  const [hover, setHover] = useState<WheelCourse | null>(null);
  const owned = courses.filter((course) => course.owned).length;
  const missing = courses.length - owned;
  /** An owned course says how many of the people who must learn it are done. */
  const hubState = (course: WheelCourse) => {
    const row = progress.get(course.code);
    if (!course.owned) return 'Chưa mua';
    return row && row.required > 0 ? `${row.completed}/${row.required} người học xong` : 'Đã có';
  };
  return (
    <section className="ov-card ov-courses" aria-label={translateUi('Khóa học của công ty')}>
      <div className="ov-card__head">
        <h2>{translateUi('Khóa học của công ty')}</h2>
      </div>
      <CardState loading={loading} failed={failed}>
        <div className="ov-wheel">
          <svg viewBox={`0 0 ${WHEEL.size} ${WHEEL.size}`} role="img" aria-label={translateUi(`${owned}/${courses.length} khóa học đã có`)}>
            {courses.map((course) => {
              const [from, to] = DOMAIN_COLORS[course.domain - 1];
              const fill = course.level === 1 ? from : course.level === 3 ? to : `color-mix(in srgb, ${from} 45%, ${to})`;
              const name = `${translateUi(DOMAIN_SHORT[course.domain - 1])} · ${translateUi(LEVEL_NAMES[course.level])} · ${translateUi(hubState(course))}`;
              return (
                <path key={course.id} d={segmentPath(course.domain, course.level)} className="ov-wheel__seg"
                  data-owned={course.owned || undefined} style={course.owned ? { fill } : undefined}
                  role="link" tabIndex={0} aria-label={`${course.title}: ${name}`}
                  onMouseEnter={() => setHover(course)} onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(course)} onBlur={() => setHover(null)}
                  onClick={() => navigate(`/enterprise/courses/${course.id}`)}
                  onKeyDown={(event) => { if (event.key === 'Enter') navigate(`/enterprise/courses/${course.id}`); }} />
              );
            })}
          </svg>
          <div className="ov-wheel__hub" aria-hidden="true">
            {hover ? (
              <>
                <small>{translateUi(DOMAIN_SHORT[hover.domain - 1])}</small>
                <b>{translateUi(LEVEL_NAMES[hover.level])}</b>
                <small data-owned={hover.owned || undefined}>{translateUi(hubState(hover))}</small>
              </>
            ) : (
              <><b className="ov-wheel__count">{owned}<span>/{courses.length}</span></b><small>{translateUi('khóa đã có')}</small></>
            )}
          </div>
        </div>
        <div className="ov-courses__foot">
          <span>{translateUi(missing > 0 ? `Còn ${missing} khóa chưa mua` : 'Đã có đủ khóa học')}</span>
          <Link to="/enterprise/courses" className="ov-link">{translateUi('Xem khóa học')}<ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
      </CardState>
    </section>
  );
}

const CHART = { height: 210, left: 30, right: 8, top: 14, bottom: 30, pair: 3 };

/** The chart is drawn at the width it gets, so its text keeps its size on a phone. */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** An even top so the middle tick is a whole number too: 3 → 4, 7 → 8, 13 → 14. */
const niceMax = (value: number) => (value <= 4 ? 4 : Math.ceil(value / 2) * 2);

const barPath = (x: number, y: number, width: number, height: number) => {
  const r = Math.min(4, height / 2, width / 2);
  return `M${x},${y + height} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} Z`;
};

const weekLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Courses started and finished week by week: whether the courses bought are used. */
function RhythmCard({ data, loading, failed }: { data?: LearningActivity; loading: boolean; failed: boolean }) {
  useUiLanguage();
  const [active, setActive] = useState<number | null>(null);
  const [chartRef, width] = useWidth<HTMLDivElement>(620);
  const weeks = data?.weeks ?? [];
  const max = niceMax(Math.max(0, ...weeks.flatMap((week) => [week.started, week.completed])));
  const plotW = width - CHART.left - CHART.right;
  const plotH = CHART.height - CHART.top - CHART.bottom;
  const slot = weeks.length ? plotW / weeks.length : plotW;
  const bar = Math.max(6, Math.min(14, slot / 2 - 6));
  const y = (value: number) => CHART.top + plotH - (value / max) * plotH;
  const quiet = weeks.every((week) => week.started === 0 && week.completed === 0);
  const hovered = active == null ? null : weeks[active];

  return (
    <section className="ov-card ov-rhythm" aria-label={translateUi('Nhịp học')}>
      <div className="ov-card__head">
        <h2>{translateUi('Nhịp học')}</h2>
        <ul className="ov-legend">
          <li><i data-series="started" aria-hidden="true" />{translateUi('Bắt đầu học')}</li>
          <li><i data-series="completed" aria-hidden="true" />{translateUi('Học xong')}</li>
        </ul>
      </div>
      <CardState loading={loading} failed={failed}>
        {data && (
          <>
            <div className="ov-rhythm__stats">
              <p><b className="ov-big">{data.learners}</b><span>{translateUi('người đang học')}</span></p>
              <p><b>{data.completed}</b><span>{translateUi('khóa đã học xong')}</span></p>
              {data.completedLast30Days > 0 && <span className="ov-pill" data-tone="up">{translateUi(`+${data.completedLast30Days} trong 30 ngày`)}</span>}
            </div>
            <div className="ov-chart" ref={chartRef}>
              <svg viewBox={`0 0 ${width} ${CHART.height}`} width={width} height={CHART.height} role="img"
                aria-label={translateUi(`Số khóa bắt đầu và học xong theo tuần, ${weeks.length} tuần gần nhất`)}>
                {[0, max / 2, max].map((tick) => (
                  <g key={tick}>
                    <line x1={CHART.left} x2={width - CHART.right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? 'ov-chart__base' : 'ov-chart__grid'} />
                    <text x={CHART.left - 8} y={y(tick) + 4} textAnchor="end" className="ov-chart__tick">{tick}</text>
                  </g>
                ))}
                {weeks.map((week, index) => {
                  const cx = CHART.left + slot * index + slot / 2;
                  const left = cx - bar - CHART.pair / 2;
                  const current = index === weeks.length - 1;
                  return (
                    <g key={week.weekStart} data-active={active === index || undefined}>
                      {active === index && <rect x={cx - slot / 2 + 3} y={CHART.top} width={slot - 6} height={plotH} rx={8} className="ov-chart__hover" />}
                      {week.started > 0 && <path d={barPath(left, y(week.started), bar, y(0) - y(week.started))} className="ov-chart__bar" data-series="started" />}
                      {week.completed > 0 && <path d={barPath(cx + CHART.pair / 2, y(week.completed), bar, y(0) - y(week.completed))} className="ov-chart__bar" data-series="completed" />}
                      <text x={cx} y={CHART.height - 9} textAnchor="middle" className="ov-chart__x" data-current={current || undefined}>
                        {current ? translateUi(slot < 52 ? 'Nay' : 'Tuần này') : weekLabel(week.weekStart)}
                      </text>
                      <rect x={cx - slot / 2} y={0} width={slot} height={CHART.height} fill="transparent"
                        onMouseEnter={() => setActive(index)} onMouseLeave={() => setActive(null)} />
                    </g>
                  );
                })}
              </svg>
              {quiet && <p className="ov-chart__quiet">{translateUi(`Chưa có lượt học nào trong ${weeks.length} tuần qua`)}</p>}
              {hovered && (
                <p className="ov-chart__tip" style={{ left: Math.min(width - 70, Math.max(70, CHART.left + slot * active! + slot / 2)) }}>
                  <b>{translateUi(`Tuần ${weekLabel(hovered.weekStart)}`)}</b>
                  <span><i data-series="started" />{translateUi(`${hovered.started} bắt đầu`)}</span>
                  <span><i data-series="completed" />{translateUi(`${hovered.completed} học xong`)}</span>
                </p>
              )}
            </div>
            <table className="sr-only">
              <caption>{translateUi('Nhịp học')}</caption>
              <thead><tr><th>{translateUi('Tuần')}</th><th>{translateUi('Bắt đầu học')}</th><th>{translateUi('Học xong')}</th></tr></thead>
              <tbody>{weeks.map((week) => <tr key={week.weekStart}><td>{weekLabel(week.weekStart)}</td><td>{week.started}</td><td>{week.completed}</td></tr>)}</tbody>
            </table>
          </>
        )}
      </CardState>
    </section>
  );
}

/** The latest courses finished: who, which course, when. */
function RecentCard({ data, loading, failed }: { data?: LearningActivity; loading: boolean; failed: boolean }) {
  useUiLanguage();
  return (
    <section className="ov-card ov-recent" aria-label={translateUi('Vừa học xong')}>
      <div className="ov-card__head"><h2>{translateUi('Vừa học xong')}</h2></div>
      <CardState loading={loading} failed={failed}>
        {data && data.recent.length === 0 ? <p className="ov-muted">{translateUi('Chưa có ai học xong khóa nào.')}</p> : (
          <ul className="ov-recent__list">
            {data?.recent.map((item) => {
              const Icon = item.domainNumber ? DOMAIN_ICONS[item.domainNumber - 1] : Lightbulb;
              const colors = item.domainNumber ? DOMAIN_COLORS[item.domainNumber - 1] : ['#cbd5e1', '#64748b'];
              return (
                <li key={`${item.employeeId}-${item.completedAt}`}>
                  <Link to={`/enterprise/skill-gap/${item.employeeId}`} className="ov-recent__row"
                    style={{ '--from': colors[0], '--to': colors[1] } as CSSProperties}>
                    <span className="ov-recent__icon" aria-hidden="true"><Icon size={17} /></span>
                    <span className="ov-recent__text">
                      <strong>{item.employeeName}</strong>
                      <small>{item.courseTitle}</small>
                    </span>
                    <span className="ov-recent__meta">
                      {item.level && <em>{translateUi(LEVEL_NAMES[item.level])}</em>}
                      <time dateTime={item.completedAt}>{translateUi(whenText(item.completedAt))}</time>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardState>
    </section>
  );
}
