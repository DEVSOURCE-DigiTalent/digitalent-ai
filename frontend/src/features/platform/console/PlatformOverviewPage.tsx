import { useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Building2,
  CreditCard,
  FileEdit,
  FlaskConical,
  RefreshCw,
} from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import {
  usePlatformCommerce,
  usePlatformCourses,
  usePlatformOpenTicketCount,
  usePlatformOrganizations,
  usePlatformOverview,
} from '@/hooks/use-platform-admin';
import { usePlatformTrials } from '@/hooks/use-trial-program';
import type { PlatformOverview } from '@/services/platform-admin.service';
import { Footer, LoadError, Pill } from '../components/pulse-ui';
import { CompanyAvatar } from '../components/CompanyAvatar';
import {
  ORG_STATUS,
  STAGE_LABELS,
  auditActionLabel,
  auditReason,
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  SALES_PAUSE_ENABLED,
} from '../components/pulse-format';
import { PlatformOverviewSkeleton } from './components/OverviewSkeleton';
import { RevenueColumnCard } from './components/OverviewCharts';
import { IdleBuyersCard, TrialFunnelCard } from './components/OverviewInsights';
import { CustomerLeaders } from './components/OverviewLeaders';
import { monthChange, overviewActions, type OverviewAction } from './lib/overview-actions';
import { useVersionNames } from './lib/use-version-names';

type FeedTab = 'orgs' | 'audit';

/**
 * PA-01 · Tổng quan nền tảng, in the order an admin reads it: what needs acting on now (a strip, only when there is
 * something), four numbers with their trend (revenue this month, paying customers, people learning, trials running),
 * the customers (who buys, who learns, who bought and does not learn and for how long), revenue beside the trial
 * journey, and what happened lately.
 */
export function PlatformOverviewPage() {
  useUiLanguage();
  const nameOf = useVersionNames();
  const overview = usePlatformOverview();
  const commerce = usePlatformCommerce({ pageIndex: 1, pageSize: 100 });
  const coursesQuery = usePlatformCourses();
  const trialsQuery = usePlatformTrials();
  const orgsQuery = usePlatformOrganizations({ pageIndex: 1, pageSize: 100 });
  const { data: openFeedbacks = 0 } = usePlatformOpenTicketCount('FEEDBACK');
  const { data: openBugs = 0 } = usePlatformOpenTicketCount('BUG');

  const [feedTab, setFeedTab] = useState<FeedTab>('orgs');
  const [now] = useState(() => Date.now());

  const data = overview.data;
  const trialItems = trialsQuery.data ?? [];
  const organizations = orgsQuery.data?.items ?? [];
  const orders = commerce.data?.orders?.items ?? [];
  const courseList = coursesQuery.data ?? commerce.data?.courses ?? [];
  // /platform/courses còn trả khóa của phiên bản cũ (vẫn có lượt mua); dải phiên bản chỉ đếm phiên bản đang dùng.
  const currentCourseCount = data?.currentVersionNo
    ? courseList.filter((c) => c.versionNo === data.currentVersionNo).length || data.courseCount
    : data?.courseCount ?? 0;
  const actions = data
    ? overviewActions({ data, trials: trialItems, organizations, openFeedbacks, openBugs, now, salesPause: SALES_PAUSE_ENABLED })
    : [];

  const isRefreshing =
    !overview.isLoading &&
    (overview.isFetching || commerce.isFetching || trialsQuery.isFetching || orgsQuery.isFetching);

  const handleRefresh = () => {
    void overview.refetch();
    void commerce.refetch();
    void coursesQuery.refetch();
    void trialsQuery.refetch();
    void orgsQuery.refetch();
  };

  const handleFeedKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') {
      return;
    }
    event.preventDefault();
    setFeedTab((prev) => (prev === 'orgs' ? 'audit' : 'orgs'));
  };

  return (
    <>
      <header className="pa-ov-header">
        <div>
          <h1 aria-label={translateUi('Toàn cảnh nền tảng hôm nay.')}>Tổng quan</h1>
          <p className="pa-ov-subtitle">
            Doanh thu, khách hàng, người học và việc cần xử lý tính đến hôm nay.
          </p>
        </div>

        <div className="pa-ov-actions">
          <button
            type="button"
            className="btn btn-outline btn-small inline-flex items-center gap-1.5"
            onClick={handleRefresh}
            disabled={overview.isLoading || isRefreshing}
            title="Làm mới dữ liệu từ máy chủ"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{translateUi('Làm mới')}</span>
          </button>
        </div>
      </header>

      {overview.isLoading && <PlatformOverviewSkeleton />}
      {overview.error && <LoadError error={overview.error} />}

      {data && (
        <div className={`pa-ov-stage${isRefreshing ? ' is-refreshing' : ''}`}>
          {/* Catalog version in use and the draft */}
          <div className="pa-ov-version-bar" role="region" aria-label="Trạng thái phiên bản khóa học">
            <div className="pa-ov-version-item">
              <span className="pa-status-dot is-live" aria-hidden="true" />
              <span className="pa-ov-version-label">Đang dùng</span>
              <strong className="pa-ov-version-val">
                {data.currentVersionNo ? `Phiên bản ${data.currentVersionNo}` : 'Chưa có'}
              </strong>
              <span className="pa-ov-version-meta">
                {currentCourseCount} khóa học · {data.domainCount} lĩnh vực · Công bố {formatDate(data.currentVersionPublishedAt)}
              </span>
            </div>

            <div className="pa-ov-version-divider" aria-hidden="true" />

            <div className="pa-ov-version-item">
              {data.draftVersionNo ? (
                <>
                  <span className="pa-status-dot is-info" aria-hidden="true" />
                  <span className="pa-ov-version-label">Bản nháp</span>
                  <strong className="pa-ov-version-val">{`Phiên bản ${nameOf(data.draftVersionNo)}`}</strong>
                  <span className="pa-ov-version-meta">
                    {translateUi(`${data.draftNewCourseCount} khóa mới, ${data.draftEditedCourseCount} khóa đã sửa`)}
                  </span>
                  <Link to={`/platform/versions/${data.draftVersionNo}`} className="pa-ov-version-link">
                    <FileEdit size={13} aria-hidden="true" />
                    <span>Xem bản nháp</span>
                  </Link>
                </>
              ) : (
                <span className="pa-ov-version-meta">Không có bản nháp khóa học đang mở.</span>
              )}
            </div>
          </div>

          <ActionStrip actions={actions} />

          <KpiCards data={data} />

          {/* Khách hàng: who buys, who learns, who bought and does not learn */}
          <CustomerLeaders
            data={data}
            extra={(
              <IdleBuyersCard
                organizations={data.organizationsWithNoPurchasedCourseStarted ?? []}
                total={data.organizationsWithNoPurchasedCourseStartedCount ?? 0}
              />
            )}
          />

          {/* Revenue by month / by course beside the trial funnel */}
          <div className="pa-ov-charts-grid">
            <RevenueColumnCard
              orders={orders}
              courses={courseList}
              totalRevenue={data.revenue}
              purchaseCount={data.purchaseCount}
              isSubLoading={commerce.isLoading && coursesQuery.isLoading}
            />
            <TrialFunnelCard trials={trialItems} organizations={organizations} />
          </div>

          {/* What happened lately */}
          <div className="pa-ov-ops-grid is-single">
            <section className="pa-ov-panel" aria-label="Gần đây">
              <div className="pa-ov-panel-head">
                <div>
                  <h2 className="pa-ov-panel-title">Gần đây</h2>
                  <p className="pa-ov-panel-sub">
                    {feedTab === 'orgs'
                      ? 'Đăng ký mới gần đây'
                      : 'Thao tác gần đây'}
                  </p>
                </div>

                <div
                  className="pa-ov-tablist"
                  role="tablist"
                  aria-label="Loại hoạt động gần đây"
                  onKeyDown={handleFeedKeyDown}
                >
                  <button
                    type="button"
                    role="tab"
                    id="pa-feed-tab-orgs"
                    aria-selected={feedTab === 'orgs'}
                    tabIndex={feedTab === 'orgs' ? 0 : -1}
                    className="pa-ov-tab"
                    onClick={() => setFeedTab('orgs')}
                  >
                    {translateUi('Tổ chức mới')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    id="pa-feed-tab-audit"
                    aria-selected={feedTab === 'audit'}
                    tabIndex={feedTab === 'audit' ? 0 : -1}
                    className="pa-ov-tab"
                    onClick={() => setFeedTab('audit')}
                  >
                    {translateUi('Nhật ký')}
                  </button>
                </div>
              </div>

              {feedTab === 'orgs' ? (
                <div role="tabpanel" aria-labelledby="pa-feed-tab-orgs">
                  {data.recentOrganizations.length === 0 ? (
                    <div className="pa-ov-empty-inline">
                      <p>Chưa có tổ chức nào đăng ký. Tổ chức mới sẽ hiện ở đây sau khi họ đăng ký dùng thử.</p>
                    </div>
                  ) : (
                    <div className="pa-ov-feed-list">
                      {data.recentOrganizations.slice(0, 5).map((org) => (
                        <div key={org.id} className="pa-recent-org-item">
                          <div className="pa-recent-org-left">
                            <CompanyAvatar name={org.name} size={32} />
                            <div style={{ minWidth: 0 }}>
                              <Link to={`/platform/organizations/${org.id}`} className="pa-recent-org-link">
                                {org.name}
                              </Link>
                              <div className="pa-recent-org-meta">
                                {org.ownerEmail ?? 'Chưa gán chủ doanh nghiệp'} · {formatNumber(org.employeeCount ?? 0)} nhân viên ·{' '}
                                {formatDate(org.createdAt)}
                              </div>
                            </div>
                          </div>

                          <div>
                            {org.status === 'SUSPENDED' ? (
                              <Pill tone={ORG_STATUS.SUSPENDED.tone}>{translateUi(ORG_STATUS.SUSPENDED.label)}</Pill>
                            ) : (
                              <Pill tone={STAGE_LABELS[org.stage]?.tone}>
                                {translateUi(STAGE_LABELS[org.stage]?.label) ?? translateUi('Đang hoạt động')}
                              </Pill>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="pa-ov-panel-foot">
                    <Link to="/platform/organizations" className="pa-box-link">
                      <span>Xem tất cả</span>
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              ) : (
                <div role="tabpanel" aria-labelledby="pa-feed-tab-audit">
                  {data.recentActivity.length === 0 ? (
                    <div className="pa-ov-empty-inline">
                      <p>Chưa có thao tác quản trị nào được ghi nhận. Nhật ký sẽ hiển thị khi có thay đổi mới.</p>
                    </div>
                  ) : (
                    <div className="pa-timeline-feed">
                      {data.recentActivity.slice(0, 5).map((entry) => (
                        <div key={entry.id} className="pa-timeline-entry">
                          <div className="pa-timeline-dot" aria-hidden="true" />
                          <div className="pa-timeline-main">{auditActionLabel(entry.action)}</div>
                          <div className="pa-timeline-meta">
                            {entry.entityLabel && (
                              <span>
                                Đối tượng: <strong>{entry.entityLabel}</strong>
                              </span>
                            )}
                            {auditReason(entry.newValues) && (
                              <span>
                                Lý do: <em>{auditReason(entry.newValues)}</em>
                              </span>
                            )}
                            <span>· {formatDateTime(entry.createdAt)}</span>
                            {entry.actorEmail && <span>· {entry.actorEmail}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="pa-ov-panel-foot">
                    <Link to="/platform/audit-log" className="pa-box-link">
                      <span>Mở nhật ký đầy đủ</span>
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      <Footer />
    </>
  );
}

/** Cần xử lý: one link per thing to act on, most urgent first; nothing at all when there is nothing to do. */
function ActionStrip({ actions }: { actions: OverviewAction[] }) {
  useUiLanguage();
  if (actions.length === 0) return null;
  return (
    <section className="pa-act" aria-labelledby="pa-act-title">
      <h2 id="pa-act-title" className="pa-act-title">{translateUi('Cần xử lý')}<b>{actions.length}</b></h2>
      <ul className="pa-act-list">
        {actions.map((action) => {
          const body = (
            <>
              <i aria-hidden="true" />
              {action.count != null && <b>{formatNumber(action.count)}</b>}
              <span>{translateUi(action.label)}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </>
          );
          return (
            <li key={action.key}>
              <Link to={action.to} className="pa-act-chip" data-severity={action.severity}>{body}</Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Four numbers with their trend: revenue this month, paying customers, people learning, trials running. */
function KpiCards({ data }: { data: PlatformOverview }) {
  useUiLanguage();
  const thisMonth = data.revenueThisMonth ?? 0;
  const lastMonth = data.revenueLastMonth ?? 0;
  const change = monthChange(thisMonth, lastMonth);
  const newPaid = data.newPaidOrganizationsThisMonth ?? 0;
  const weekly = data.weeklyActiveLearners ?? [];
  const trialOrganizations = data.trialOrganizationCount;
  const trialPeople = data.trialUserCount;

  return (
    <div className="pa-ov-kpi-grid">
      <Link to="/platform/commerce" className="pa-ov-kpi-card is-tone-orange">
        <div className="pa-ov-kpi-top">
          <span className="pa-ov-kpi-label">{translateUi('Doanh thu tháng này')}</span>
          <span className="pa-kpi-icon is-orange" aria-hidden="true"><CreditCard size={16} /></span>
        </div>
        <div className="pa-ov-kpi-val-row">
          <span className="pa-ov-kpi-val is-money">{formatMoney(thisMonth)}</span>
          {change != null && (
            <span className="pa-kpi-trend" data-dir={change >= 0 ? 'up' : 'down'}>
              {change >= 0 ? '▲' : '▼'} {Math.abs(change)}%
            </span>
          )}
        </div>
        <div className="pa-ov-kpi-sub">
          {translateUi(change != null ? `Tháng trước ${formatMoney(lastMonth)}` : 'Tháng trước chưa có doanh thu')}
          {' · '}{translateUi(`Tổng ${formatMoney(data.revenue)}`)}
        </div>
      </Link>

      <Link to="/platform/organizations" className="pa-ov-kpi-card is-tone-sky">
        <div className="pa-ov-kpi-top">
          <span className="pa-ov-kpi-label">{translateUi('Khách trả tiền')}</span>
          <span className="pa-kpi-icon is-sky" aria-hidden="true"><Building2 size={16} /></span>
        </div>
        <div className="pa-ov-kpi-val-row">
          <span className="pa-ov-kpi-val">{formatNumber(data.paidOrganizationCount)}</span>
          {newPaid > 0 && <span className="pa-ov-delta-pill"><span>{translateUi(`+${formatNumber(newPaid)} mới tháng này`)}</span></span>}
        </div>
        <div className="pa-ov-kpi-sub">
          {translateUi(`trên ${formatNumber(data.organizationCount)} tổ chức · ${formatNumber(data.purchasesThisMonth ?? 0)} lượt mua tháng này`)}
        </div>
      </Link>

      <div className="pa-ov-kpi-card is-tone-green">
        <div className="pa-ov-kpi-top">
          <span className="pa-ov-kpi-label">{translateUi('Người học hoạt động')}</span>
          <span className="pa-kpi-icon is-jade" aria-hidden="true"><Activity size={16} /></span>
        </div>
        <div className="pa-ov-kpi-val-row">
          <span className="pa-ov-kpi-val">{formatNumber(data.activeLearners30d ?? 0)}</span>
          <Sparkline weeks={weekly} />
        </div>
        <div className="pa-ov-kpi-sub">
          {translateUi(`30 ngày qua · ở ${formatNumber(data.activeOrganizations30d ?? 0)} doanh nghiệp`)}
        </div>
      </div>

      <Link to="/platform/trials" className="pa-ov-kpi-card is-tone-amber">
        <div className="pa-ov-kpi-top">
          <span className="pa-ov-kpi-label">{translateUi('Dùng thử đang chạy')}</span>
          <span className="pa-kpi-icon is-amber" aria-hidden="true"><FlaskConical size={16} /></span>
        </div>
        <div className="pa-ov-kpi-val-row">
          <span className="pa-ov-kpi-val">{formatNumber(trialOrganizations + trialPeople)}</span>
          {data.trialEndingSoonCount > 0 && (
            <span className="pa-kpi-trend" data-dir="warn">{translateUi(`${formatNumber(data.trialEndingSoonCount)} cá nhân sắp hết hạn`)}</span>
          )}
        </div>
        <div className="pa-ov-kpi-sub">
          {translateUi(trialPeople > 0
            ? `${formatNumber(trialOrganizations)} doanh nghiệp · ${formatNumber(trialPeople)} cá nhân`
            : `${formatNumber(trialOrganizations)} doanh nghiệp`)}
        </div>
      </Link>
    </div>
  );
}

/** People learning week by week (8 weeks, this week last and darker), on one scale. */
function Sparkline({ weeks }: { weeks: number[] }) {
  if (weeks.length === 0) return null;
  const max = Math.max(1, ...weeks);
  return (
    <span className="pa-spark" role="img" aria-label={translateUi(`Người học theo tuần, 8 tuần: ${weeks.join(', ')}`)}>
      {weeks.map((value, index) => (
        <i key={index} data-current={index === weeks.length - 1 || undefined} style={{ height: `${Math.max(8, (value / max) * 100)}%` }} />
      ))}
    </span>
  );
}
