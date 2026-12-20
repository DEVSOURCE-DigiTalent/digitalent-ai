import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, ChevronRight, ClipboardCheck, Plus, Search, UserRoundX } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { PERMISSIONS, usePermission } from '@/hooks/use-permission';
import { usePostAssessmentCampaigns } from '@/hooks/use-post-assessments';
import type { CampaignListItem } from '@/services/post-assessment.service';
import { CampaignStatusPill, LoadError, Pill } from '../components/parts';
import {
  dueLabel,
  FLAG_LABEL,
  formatDay,
  LIMITS,
  nextMilestone,
  pageFromAddress,
  pageWindow,
  statusFromAddress,
  todayInVietnam,
  visibleStatusFilters,
} from '../lib/post-assessment';
import { listHeadline, ownAxis, scheduleOf, sharedAxis, todayOn, weekTicks, type Axis, type Schedule } from '../lib/relay';
import { RelayRoad, type RoadTone } from '../components/relay/RelayRoad';
import { useFlip } from '../components/relay/use-flip';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';

const PAGE_SIZE = 10;
const ENDED = new Set(['CLOSED', 'CANCELLED', 'ARCHIVED']);
/** "Cần xử lý" shows its first items (no head first, then the oldest due date — the server's order) and folds the rest. */
const ATTENTION_PREVIEW = 4;

/**
 * OW-48 "Đánh giá sau học": the owner's campaigns and what needs the owner now (a department without a head, a task still
 * not assigned after its due date). The header says the one thing to know first (`listHeadline`); status chips carry
 * their counts; the campaigns are rows of the relay board (`RelayBoard`), 10 per page. Filters live in the address
 * (`?status=&q=&page=`).
 */
export function CampaignListPage() {
  const { can } = usePermission();
  const canManage = can(PERMISSIONS.POST_ASSESSMENT_CAMPAIGN_MANAGE);
  const [params, setParams] = useSearchParams();
  const status = statusFromAddress(params.get('status'));
  const search = (params.get('q') ?? '').slice(0, LIMITS.name);
  const page = pageFromAddress(params.get('page'));
  const [text, setText] = useState(search);
  const [allAttention, setAllAttention] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (text.trim() === search) return;
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (text.trim()) next.set('q', text.trim()); else next.delete('q');
        next.delete('page');
        return next;
      }, { replace: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [text, search, setParams]);

  const { data, isLoading, isFetching, isError, error } = usePostAssessmentCampaigns({
    pageIndex: page, pageSize: PAGE_SIZE, search: search || undefined, status,
  });
  const campaigns = data?.campaigns;
  const totalPages = campaigns?.totalPages ?? 0;

  const setStatus = (value: string) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set('status', value); else next.delete('status');
    next.delete('page');
    return next;
  });

  const goToPage = (target: number) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (target > 1) next.set('page', String(target)); else next.delete('page');
      return next;
    });
    const top = listRef.current?.getBoundingClientRect().top;
    if (top !== undefined && top < 0) listRef.current?.scrollIntoView({ block: 'start' });
  };

  // A page past the end (the last campaign of it archived, an old link): show the last page instead.
  useEffect(() => {
    if (totalPages === 0 || page <= totalPages) return;
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (totalPages > 1) next.set('page', String(totalPages)); else next.delete('page');
      return next;
    }, { replace: true });
  }, [page, totalPages, setParams]);

  if (isLoading && !data) return <PageLoading label="Đang tải đợt đánh giá" variant="list" />;

  const attention = data?.needsAttention ?? [];
  const counts = data?.statusCounts;
  const filtered = Boolean(status || search);
  const first = campaigns ? (campaigns.pageIndex - 1) * campaigns.pageSize + 1 : 0;
  const headline = listHeadline(attention, campaigns?.items ?? []);

  return (
    <div className="po-owner pas-page" style={PULSE_TOKENS}>
      <header className="pas-head">
        <div>
          <h1>Đánh giá sau học</h1>
          {headline && <p className={`pas-head__finding${attention.length > 0 ? ' is-warn' : ''}`}>{headline}</p>}
        </div>
        {canManage && (
          <div className="pas-actions">
            <Link className="pas-btn pas-btn--primary" to={POST_ASSESSMENT_PATHS.create}><Plus size={16} aria-hidden="true" />Tạo đợt đánh giá</Link>
          </div>
        )}
      </header>

      {attention.length > 0 && (
        <section className="pas-attn" aria-labelledby="pas-attn-title">
          <h2 id="pas-attn-title">Cần xử lý<span className="sr-only"> · </span><span className="pas-attn__count">{attention.length}</span></h2>
          <ul id="pas-attn-list">
            {(allAttention ? attention : attention.slice(0, ATTENTION_PREVIEW)).map((item) => (
              <li key={`${item.taskId}-${item.reason}`}>
                <span className="pas-attn__icon" aria-hidden="true">
                  {item.reason === 'NO_MANAGER' ? <UserRoundX size={15} /> : <AlertTriangle size={15} />}
                </span>
                <span className="pas-attn__what">
                  <strong>{item.departmentName}</strong>
                  <span>{item.blockedHeadName ? `Tài khoản của ${item.blockedHeadName} bị khóa` : FLAG_LABEL[item.reason]}</span>
                </span>
                <span className="pas-attn__where">
                  {item.campaignName}
                  {item.reason === 'ASSIGN_OVERDUE' && <small>Hạn giao {formatDay(item.assignDueAt)} · {dueLabel(item.assignDueAt)}</small>}
                </span>
                <Link className="pas-btn pas-btn--ghost pas-btn--small" to={POST_ASSESSMENT_PATHS.campaign(item.campaignId)}>Xử lý</Link>
              </li>
            ))}
          </ul>
          {attention.length > ATTENTION_PREVIEW && (
            <button type="button" className="pas-attn__more" aria-expanded={allAttention} aria-controls="pas-attn-list" onClick={() => setAllAttention((v) => !v)}>
              {allAttention ? 'Thu gọn' : `Xem thêm ${attention.length - ATTENTION_PREVIEW} việc`}
            </button>
          )}
        </section>
      )}

      <div className="pas-filters" role="group" aria-label="Lọc theo trạng thái">
        {visibleStatusFilters(counts, status).map((f) => (
          <button key={f.value || 'all'} type="button" className="pas-chip" aria-pressed={status === f.value} onClick={() => setStatus(f.value)}>
            {f.label}
            {counts && <>{' '}<span className="pas-chip__count">{counts[f.count]}</span></>}
          </button>
        ))}
        <label className="pas-search">
          <span className="sr-only">Tìm đợt theo tên</span>
          <span className="pas-search__box">
            <Search size={15} aria-hidden="true" className="pas-search__icon" />
            <input className="pas-input" type="search" placeholder="Tìm theo tên đợt" maxLength={LIMITS.name} value={text} onChange={(e) => setText(e.target.value)} />
          </span>
        </label>
      </div>

      {isError ? (
        <LoadError error={error} fallback="Không tải được danh sách đợt đánh giá." />
      ) : !campaigns || campaigns.items.length === 0 ? (
        <div className="pas-empty">
          <ClipboardCheck size={34} aria-hidden="true" />
          <h2>{filtered ? 'Không có đợt phù hợp' : 'Chưa có đợt đánh giá nào'}</h2>
          <p>
            {filtered
              ? 'Thử bỏ bộ lọc hoặc đổi từ khóa.'
              : 'Chọn bộ phận và 4 mốc thời gian, trưởng phòng sẽ giao bài cho người đã học xong khóa của vị trí mình.'}
          </p>
          {!filtered && canManage && (
            <Link className="pas-btn pas-btn--primary" to={POST_ASSESSMENT_PATHS.create}><Plus size={16} aria-hidden="true" />Tạo đợt đầu tiên</Link>
          )}
        </div>
      ) : (
        <div className="pas-cards-wrap" ref={listRef} aria-busy={isFetching}>
          <RelayBoard items={campaigns.items} />

          {totalPages > 1 && (
            <nav className="pas-pager" aria-label="Phân trang">
              <span className="pas-pager__summary">{first}–{first + campaigns.items.length - 1} trong {campaigns.totalItems} đợt</span>
              <div className="pas-pager__pages">
                <button type="button" aria-label="Trang trước" disabled={page <= 1} onClick={() => goToPage(page - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
                {pageWindow(page, totalPages).map((p, i) => (p === 'gap'
                  ? <span key={`gap-${i}`} className="pas-pager__gap" aria-hidden="true">…</span>
                  : (
                    <button key={p} type="button" aria-label={`Trang ${p}`} aria-current={p === page ? 'page' : undefined} onClick={() => goToPage(p)}>
                      {p}
                    </button>
                  )))}
                <button type="button" aria-label="Trang sau" disabled={page >= totalPages} onClick={() => goToPage(page + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
              </div>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Bảng tiếp sức (plan §5.1): one row per campaign, its road on a time axis shared by the whole page, today drawn across
 * every row. Hovering a row brings its road forward; a filter slides the rows left to their new place. One campaign alone
 * takes the whole width with its dates written on the road. Narrow (container < 720 px): each road on its own days.
 */
function RelayBoard({ items }: { items: CampaignListItem[] }) {
  const listRef = useRef<HTMLUListElement>(null);
  useFlip(listRef, items.map((c) => c.id).join(','));
  const today = todayInVietnam();
  const schedules = items.map(scheduleOf);
  // the axis follows the campaigns still to come or running; one that ended before it shows its dates instead of a road
  const liveSchedules = schedules.filter((_, i) => !ENDED.has(items[i]!.status));
  const axis = sharedAxis(liveSchedules.length > 0 ? liveSchedules : schedules, today)!;
  const solo = items.length === 1;
  const todayAt = todayOn(axis, today);
  const style = { '--t': todayAt ?? -1 } as CSSProperties;

  return (
    <div className={`pas-rboard${solo ? ' pas-rboard--solo' : ''}${todayAt === null ? ' no-today' : ''}`} style={style}>
      {!solo && (
        <div className="pas-rboard__axis" aria-hidden="true">
          <span className="pas-rboard__axis-label">{items.length} đợt</span>
          <div className="pas-rboard__ticks">
            {weekTicks(axis).filter((tick) => todayAt === null || Math.abs(tick.at - todayAt) > 0.07).map((tick) => (
              <span key={tick.day} style={{ '--at': tick.at } as CSSProperties}>{tick.label}</span>
            ))}
            {todayAt !== null && <span className="pas-rboard__today">Hôm nay</span>}
          </div>
        </div>
      )}
      <ul className="pas-rrows" aria-label="Các đợt đánh giá" ref={listRef}>
        {items.map((campaign, i) => (
          <RelayRow key={campaign.id} campaign={campaign} schedule={schedules[i]!} axis={axis} today={today} solo={solo} />
        ))}
      </ul>
    </div>
  );
}

function RelayRow({ campaign, schedule, axis, today, solo }: {
  campaign: CampaignListItem; schedule: Schedule; axis: Axis; today: string; solo: boolean;
}) {
  const { tasks } = campaign;
  const active = tasks.total - tasks.skipped;
  const assigned = tasks.assigned + tasks.published;
  const running = campaign.status === 'OPEN' || campaign.status === 'CLOSED';
  const live = campaign.status === 'OPEN' || campaign.status === 'SCHEDULED';
  const milestone = nextMilestone(campaign);
  const departments = (campaign.departmentNames ?? []).join(', ');
  const navigate = useNavigate();
  const to = POST_ASSESSMENT_PATHS.campaign(campaign.id);
  const tone: RoadTone = campaign.status === 'DRAFT' ? 'draft' : live ? 'live' : 'past';
  const own = ownAxis(schedule);
  const ownToday = todayOn(own, today);
  const outside = !solo && (schedule.reviewDueDate < axis.from || schedule.startDate >= axis.to);
  const label = milestone.reached !== null ? `Đã qua ${milestone.reached}/4 mốc` : `Lịch dự kiến từ ${formatDay(schedule.startDate)} đến ${formatDay(schedule.reviewDueDate)}`;

  // The whole row opens the campaign; the name stays a real link for the keyboard, a new tab and screen readers, and
  // text can still be selected.
  const openRow = (event: MouseEvent<HTMLLIElement>) => {
    if ((event.target as HTMLElement).closest('a') || window.getSelection()?.toString()) return;
    navigate(to);
  };

  return (
    <li
      className={`pas-rrow pas-rrow--${tone}${campaign.attentionCount > 0 ? ' is-attn' : ''}`}
      data-flip={campaign.id}
      style={{ '--t-own': ownToday ?? -1 } as CSSProperties}
      onClick={openRow}
    >
      <div className="pas-rrow__info">
        <span className="pas-rrow__pills">
          <CampaignStatusPill status={campaign.status} />
          {campaign.attentionCount > 0 && <Pill tone="warn">{campaign.attentionCount} cần xử lý</Pill>}
        </span>
        <h2 className="pas-rrow__title"><Link to={to}>{campaign.name}</Link></h2>
        <p className="pas-rrow__meta" title={departments || undefined}>
          {campaign.departmentCount} bộ phận{departments && <>: {departments}</>}
        </p>
      </div>
      <div className="pas-rrow__track">
        {!outside && (
        <RelayRoad
          schedule={schedule}
          axis={solo ? undefined : axis}
          today={today}
          tone={tone}
          variant={solo ? 'full' : 'bar'}
          warnAt={campaign.attentionCount > 0 && live ? 'assignDueDate' : undefined}
          label={label}
        />
        )}
        <div className="pas-rrow__foot">
          <p className={`pas-rrow__next pas-rrow__next--${milestone.tone}`}>
            <strong>{milestone.title}</strong>{milestone.detail && <> · {milestone.detail}</>}
          </p>
          {running && active > 0 && <p className="pas-rrow__assigned">Đã giao bài <strong>{assigned}</strong>/{active}</p>}
        </div>
      </div>
    </li>
  );
}
