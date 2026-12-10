import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, ClipboardCheck, Plus, Search } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { PERMISSIONS, usePermission } from '@/hooks/use-permission';
import { usePostAssessmentCampaigns } from '@/hooks/use-post-assessments';
import type { CampaignListItem, CampaignStatus } from '@/services/post-assessment.service';
import { CampaignStatusPill, Pill, Timeline } from '../components/parts';
import { dueLabel, FLAG_LABEL, formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import '../post-assessment.css';

const FILTERS: { value: CampaignStatus | ''; label: string }[] = [
  { value: '', label: 'Tất cả' },
  { value: 'OPEN', label: 'Đang chạy' },
  { value: 'SCHEDULED', label: 'Chờ mở' },
  { value: 'DRAFT', label: 'Bản nháp' },
  { value: 'CANCELLED', label: 'Đã hủy' },
  { value: 'ARCHIVED', label: 'Đã lưu trữ' },
];

const PAGE_SIZE = 10;

/**
 * OW-48 "Đánh giá sau học": the owner's campaigns and what needs the owner now (a department without a head, a task still
 * not assigned after its due date). Filters live in the address (`?status=&q=&page=`).
 */
export function CampaignListPage() {
  const { can } = usePermission();
  const canManage = can(PERMISSIONS.POST_ASSESSMENT_CAMPAIGN_MANAGE);
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as CampaignStatus | '';
  const search = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [text, setText] = useState(search);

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

  const { data, isLoading, isError } = usePostAssessmentCampaigns({ pageIndex: page, pageSize: PAGE_SIZE, search: search || undefined, status });

  const setFilter = (value: string, key: 'status' | 'page') => setParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value); else next.delete(key);
    if (key === 'status') next.delete('page');
    return next;
  });

  if (isLoading && !data) return <PageLoading label="Đang tải đợt đánh giá" variant="list" />;

  const campaigns = data?.campaigns;
  const attention = data?.needsAttention ?? [];
  const filtered = Boolean(status || search);

  return (
    <div className="pas-page">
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
          <ul>
            {attention.map((item) => (
              <li key={`${item.taskId}-${item.reason}`}>
                <AlertTriangle size={15} aria-hidden="true" color="currentColor" />
                <strong>{item.departmentName}</strong>
                <span>{FLAG_LABEL[item.reason]}</span>
                <span className="pas-muted">
                  {item.campaignName}{item.reason === 'ASSIGN_OVERDUE' ? ` · hạn giao ${formatDay(item.assignDueAt)} (${dueLabel(item.assignDueAt)})` : ''}
                </span>
                <Link className="pas-link" to={POST_ASSESSMENT_PATHS.campaign(item.campaignId)}>Xử lý</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="pas-filters" role="group" aria-label="Lọc theo trạng thái">
        {FILTERS.map((f) => (
          <button key={f.value || 'all'} type="button" className="pas-chip" aria-pressed={status === f.value} onClick={() => setFilter(f.value, 'status')}>
            {f.label}
          </button>
        ))}
        <label className="pas-search">
          <span className="sr-only">Tìm đợt theo tên</span>
          <span style={{ position: 'relative', display: 'block' }}>
            <Search size={15} aria-hidden="true" style={{ position: 'absolute', left: 11, top: 12, opacity: .55 }} />
            <input className="pas-input" style={{ paddingLeft: 32 }} type="search" placeholder="Tìm theo tên đợt" value={text} onChange={(e) => setText(e.target.value)} />
          </span>
        </label>
      </div>

      {isError ? (
        <p role="alert" className="pas-problems" style={{ listStyle: 'none', paddingLeft: 14 }}>Không tải được danh sách đợt đánh giá.</p>
      ) : !campaigns || campaigns.items.length === 0 ? (
        <div className="pas-empty">
          <ClipboardCheck size={34} aria-hidden="true" />
          <h2>{filtered ? 'Không có đợt phù hợp' : 'Chưa có đợt đánh giá nào'}</h2>
          <p>
            {filtered
              ? 'Thử bỏ bộ lọc hoặc đổi từ khóa.'
              : 'Một đợt gồm các khóa đã học, các bộ phận tham gia, tiêu chí cần đạt và 4 mốc thời gian. Khi mở đợt, trưởng phòng nhận nhiệm vụ đánh giá người của mình.'}
          </p>
          {!filtered && canManage && (
            <Link className="pas-btn pas-btn--primary" to={POST_ASSESSMENT_PATHS.create}><Plus size={16} aria-hidden="true" />Tạo đợt đầu tiên</Link>
          )}
        </div>
      ) : (
        <>
          <ul className="pas-list" aria-label="Các đợt đánh giá">
            {campaigns.items.map((campaign) => <CampaignRow key={campaign.id} campaign={campaign} />)}
          </ul>
          {campaigns.totalPages > 1 && (
            <nav className="pas-pager" aria-label="Phân trang">
              <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={page <= 1} onClick={() => setFilter(String(page - 1), 'page')}>Trước</button>
              <span>Trang {page}/{campaigns.totalPages}</span>
              <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={page >= campaigns.totalPages} onClick={() => setFilter(String(page + 1), 'page')}>Sau</button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

function CampaignRow({ campaign }: { campaign: CampaignListItem }) {
  const { tasks } = campaign;
  const active = tasks.total - tasks.skipped;
  const assigned = tasks.assigned + tasks.published;
  const share = active > 0 ? Math.round((assigned / active) * 100) : 0;
  const meta = [
    campaign.domainNames.join(', '),
    `${campaign.courseCount} khóa`,
    `${campaign.departmentCount} bộ phận`,
    `${campaign.criteriaCount} tiêu chí`,
  ].filter(Boolean);

  return (
    <li className="pas-row">
      <div className="pas-row__main">
        <Link className="pas-row__name" to={POST_ASSESSMENT_PATHS.campaign(campaign.id)}>{campaign.name}</Link>
        <div className="pas-row__meta">
          <CampaignStatusPill status={campaign.status} />
          {campaign.attentionCount > 0 && <Pill tone="warn">{campaign.attentionCount} cần xử lý</Pill>}
          <span>{meta.join(' · ')}</span>
        </div>
      </div>
      <Timeline startsAt={campaign.startsAt} assignDueAt={campaign.assignDueAt} submitDueAt={campaign.submitDueAt} reviewDueAt={campaign.reviewDueAt} />
      <div className="pas-row__progress">
        {campaign.status === 'DRAFT' ? (
          <span>Chưa mở</span>
        ) : (
          <>
            <span><strong>{assigned}/{active}</strong> nhiệm vụ đã giao bài</span>
            <span className="pas-meter" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
          </>
        )}
        <Link className="pas-link" to={POST_ASSESSMENT_PATHS.campaign(campaign.id)} aria-label={`Mở ${campaign.name}`}>
          Xem <ArrowRight size={13} aria-hidden="true" style={{ verticalAlign: '-2px' }} />
        </Link>
      </div>
    </li>
  );
}
