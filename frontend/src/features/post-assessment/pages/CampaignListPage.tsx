import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, ChevronRight, ClipboardCheck, Plus, Search } from 'lucide-react';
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
  visibleStatusFilters,
} from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';

const PAGE_SIZE = 10;
/** "Cần xử lý" shows its first items (no head first, then the oldest due date — the server's order) and folds the rest. */
const ATTENTION_PREVIEW = 4;

/**
 * OW-48 "Đánh giá sau học": the owner's campaigns and what needs the owner now (a department without a head, a task still
 * not assigned after its due date). Status chips carry their counts; one card per campaign (status, what needs handling,
 * its departments, the 4 dates with the next one, departments that handed the paper out), a whole card opens the
 * campaign, 10 per page. Filters live in the address (`?status=&q=&page=`).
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

  return (
    <div className="po-owner pas-page" style={PULSE_TOKENS}>
      <header className="pas-head">
        <div>
          <h1>Đánh giá sau học</h1>
          <p>Xem nhân viên áp dụng được gì vào công việc sau khi học xong khóa. Mỗi đợt giao cho trưởng phòng một nhiệm vụ đánh giá người của bộ phận mình.</p>
        </div>
        {canManage && (
          <div className="pas-actions">
            <Link className="pas-btn pas-btn--primary" to={POST_ASSESSMENT_PATHS.create}><Plus size={16} aria-hidden="true" />Tạo đợt đánh giá</Link>
          </div>
        )}
      </header>

      {attention.length > 0 && (
        <section className="pas-attn" aria-labelledby="pas-attn-title">
          <h2 id="pas-attn-title">Cần xử lý · {attention.length}</h2>
          <ul id="pas-attn-list">
            {(allAttention ? attention : attention.slice(0, ATTENTION_PREVIEW)).map((item) => (
              <li key={`${item.taskId}-${item.reason}`}>
                <AlertTriangle size={15} aria-hidden="true" color="currentColor" />
                <strong>{item.departmentName}</strong>
                <span>{item.blockedHeadName ? `Tài khoản của ${item.blockedHeadName} bị khóa` : FLAG_LABEL[item.reason]}</span>
                <span className="pas-muted">
                  {item.campaignName}{item.reason === 'ASSIGN_OVERDUE' ? ` · hạn giao ${formatDay(item.assignDueAt)} (${dueLabel(item.assignDueAt)})` : ''}
                </span>
                {/* the campaign page scrolls to the department's row and makes it blink */}
                <Link className="pas-link" to={`${POST_ASSESSMENT_PATHS.campaign(item.campaignId)}#task-${item.taskId}`}>Xử lý</Link>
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
          <span style={{ position: 'relative', display: 'block' }}>
            <Search size={15} aria-hidden="true" style={{ position: 'absolute', left: 11, top: 12, opacity: .55 }} />
            <input className="pas-input" style={{ paddingLeft: 32 }} type="search" placeholder="Tìm theo tên đợt" maxLength={LIMITS.name} value={text} onChange={(e) => setText(e.target.value)} />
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
              : 'Một đợt gồm các bộ phận tham gia và 4 mốc thời gian. Khi mở đợt, trưởng phòng giao bài cho người đã học xong khóa của vị trí mình rồi kết luận Đạt / Chưa đạt kèm nhận xét.'}
          </p>
          {!filtered && canManage && (
            <Link className="pas-btn pas-btn--primary" to={POST_ASSESSMENT_PATHS.create}><Plus size={16} aria-hidden="true" />Tạo đợt đầu tiên</Link>
          )}
        </div>
      ) : (
        <div className="pas-cards-wrap" ref={listRef} aria-busy={isFetching}>
          <ul className="pas-ccards" aria-label="Các đợt đánh giá">
            {campaigns.items.map((campaign) => <CampaignCard key={campaign.id} campaign={campaign} />)}
          </ul>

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

const TRACK = ['Bắt đầu', 'Giao bài', 'Nộp bài', 'Chấm'];

function CampaignCard({ campaign }: { campaign: CampaignListItem }) {
  const { tasks } = campaign;
  const active = tasks.total - tasks.skipped;
  const assigned = tasks.assigned + tasks.published;
  const share = active > 0 ? Math.round((assigned / active) * 100) : 0;
  const running = campaign.status === 'OPEN' || campaign.status === 'CLOSED';
  const live = campaign.status === 'OPEN' || campaign.status === 'SCHEDULED';
  const milestone = nextMilestone(campaign);
  const reached = milestone.reached;
  const departments = campaign.departmentNames.join(', ');
  const navigate = useNavigate();
  const to = POST_ASSESSMENT_PATHS.campaign(campaign.id);
  const tone = campaign.attentionCount > 0 ? ' pas-ccard--attn'
    : campaign.status === 'DRAFT' ? ' pas-ccard--draft'
      : live ? '' : ' pas-ccard--past';

  // The whole card opens the campaign; the name stays a real link for the keyboard, a new tab and screen readers, and
  // text can still be selected.
  const openCard = (event: MouseEvent<HTMLLIElement>) => {
    if ((event.target as HTMLElement).closest('a') || window.getSelection()?.toString()) return;
    navigate(to);
  };

  return (
    <li className={`pas-ccard${tone}`} onClick={openCard}>
      <div className="pas-ccard__top">
        <span className="pas-ccard__pills">
          <CampaignStatusPill status={campaign.status} />
          {campaign.attentionCount > 0 && <Pill tone="warn">{campaign.attentionCount} cần xử lý</Pill>}
        </span>
        <ChevronRight className="pas-ccard__go" size={18} aria-hidden="true" />
      </div>
      <div>
        <h2 className="pas-ccard__title"><Link to={to}>{campaign.name}</Link></h2>
        <p className="pas-ccard__meta">{campaign.departmentCount > 0 ? `${campaign.departmentCount} bộ phận` : 'Chưa chọn bộ phận'}</p>
        {departments && <p className="pas-ccard__depts" title={departments}>{departments}</p>}
      </div>
      <div className="pas-ccard__bottom">
        <div className="pas-ccard__when">
          {reached !== null && (
            <ol className="pas-ctrack" aria-label={`Đã qua ${reached}/4 mốc`}>
              {TRACK.map((label, i) => (
                <li
                  key={label}
                  className={i < reached ? 'is-done' : i === reached && live ? `is-next${milestone.tone === 'warn' ? ' is-warn' : ''}` : undefined}
                >
                  {label}
                </li>
              ))}
            </ol>
          )}
          <p className={`pas-ccard__next pas-ccard__next--${milestone.tone}`}>
            <strong>{milestone.title}</strong>{milestone.detail && <> · {milestone.detail}</>}
          </p>
        </div>
        {running && active > 0 && (
          <div className="pas-ccard__foot">
            <span>Đã giao bài <strong>{assigned}</strong>/{active}</span>
            <span className="pas-meter" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
          </div>
        )}
      </div>
    </li>
  );
}
