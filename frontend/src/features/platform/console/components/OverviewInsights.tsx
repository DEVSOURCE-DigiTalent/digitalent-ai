import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock3 } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import type { PlatformOrganization } from '@/services/platform-admin.service';
import type { PlatformTrialItem } from '@/services/trial-program.service';
import { formatDate, formatMoney, formatNumber } from '../../components/pulse-format';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Waiting this long without anyone learning is a problem, not just slow. */
const LONG_IDLE_DAYS = 14;

/**
 * Companies that bought courses and have not started any of them, the one waiting longest first: how many courses,
 * how much, when they bought, and how many days nobody has learned since (red from {@link LONG_IDLE_DAYS} days).
 */
export function IdleBuyersCard({ organizations, total }: { organizations: PlatformOrganization[]; total: number }) {
  useUiLanguage();
  const [now] = useState(() => Date.now());
  return (
    <section className="pa-ov-panel" aria-labelledby="pa-idle-buyers">
      <div className="pa-ov-panel-head">
        <div>
          <h2 id="pa-idle-buyers" className="pa-ov-panel-title">{translateUi('Đã mua, chưa học')}</h2>
          <p className="pa-ov-panel-sub">{translateUi(total === 0 ? 'Doanh nghiệp nào mua cũng đã học' : `${formatNumber(total)} doanh nghiệp chưa học khóa nào đã mua`)}</p>
        </div>
        <span className="pa-purchase-icon is-waiting" aria-hidden="true"><Clock3 size={19} /></span>
      </div>
      {organizations.length === 0 ? <div className="pa-ov-empty-inline"><p>{translateUi('Không có doanh nghiệp trong nhóm này.')}</p></div> : (
        <ul className="pa-purchase-list">
          {organizations.map((organization) => {
            const bought = organization.firstPurchaseAt ? new Date(organization.firstPurchaseAt).getTime() : null;
            const days = bought == null ? null : Math.max(0, Math.floor((now - bought) / DAY_MS));
            return (
              <li key={organization.id}>
                <div className="pa-purchase-row-main">
                  <Link className="pa-attention-name" to={`/platform/organizations/${organization.id}`}>{organization.name}</Link>
                  <small>
                    {translateUi(`${formatNumber(organization.coursesPurchased)} khóa · ${formatMoney(organization.revenue)}`)}
                    {bought != null && ` · ${translateUi('mua')} ${formatDate(organization.firstPurchaseAt)}`}
                  </small>
                </div>
                {days != null && (
                  <span className="pa-purchase-idle" data-long={days >= LONG_IDLE_DAYS || undefined}>
                    {translateUi(days === 0 ? 'Mua hôm nay' : `${formatNumber(days)} ngày chưa học`)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {total > 0 && <div className="pa-ov-panel-foot">
        <Link to="/platform/organizations?purchasedNotStarted=true" className="pa-box-link">
          {translateUi('Xem toàn bộ doanh nghiệp chưa học')} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>}
    </section>
  );
}

function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/**
 * Hành trình dùng thử: tổ chức đăng ký thử → gửi yêu cầu chấm → có báo cáo → mua khóa.
 * "Đã mua khóa" chỉ tính tổ chức có trong danh sách dùng thử, nên tỷ lệ cuối là tỷ lệ chuyển đổi thật của luồng thử.
 */
export function TrialFunnelCard({ trials, organizations }: { trials: PlatformTrialItem[]; organizations: PlatformOrganization[] }) {
  useUiLanguage();
  const paidIds = new Set(organizations.filter((o) => o.stage === 'PAID').map((o) => o.id));
  const steps = [
    { key: 'registered', label: 'Đăng ký dùng thử', value: trials.length },
    { key: 'requested', label: 'Đã gửi yêu cầu chấm', value: trials.filter((t) => t.stage !== 'SETUP').length },
    { key: 'reported', label: 'Đã có báo cáo', value: trials.filter((t) => t.stage === 'REPORTED').length },
    { key: 'paid', label: 'Đã mua khóa', value: trials.filter((t) => paidIds.has(t.organizationId)).length },
  ];
  const first = steps[0].value;

  return (
    <section className="pa-ov-panel" aria-labelledby="pa-funnel-title">
      <div className="pa-ov-panel-head">
        <div>
          <h2 className="pa-ov-panel-title" id="pa-funnel-title">{translateUi('Hành trình dùng thử')}</h2>
        </div>
      </div>

      {first === 0 ? (
        <div className="pa-ov-empty-inline">
          <p>{translateUi('Chưa có tổ chức nào đăng ký dùng thử.')}</p>
        </div>
      ) : (
        <ol className="pa-funnel" aria-label={translateUi('Các bước của phễu dùng thử')}>
          {steps.map((step, index) => {
            const share = percent(step.value, first);
            return (
              <li key={step.key} className={`pa-funnel-row${index === steps.length - 1 ? ' is-final' : ''}`}>
                <span className="pa-funnel-label">{translateUi(step.label)}</span>
                <span className="pa-funnel-value">
                  <strong className="pa-insight-count">{formatNumber(step.value)}</strong>
                  {index > 0 && `${share}%`}
                </span>
                <span className="pa-funnel-track" aria-hidden="true">
                  <span className="pa-funnel-bar" style={{ transform: `scaleX(${share / 100})` }} />
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <div className="pa-ov-panel-foot">
        <Link to="/platform/trials" className="pa-box-link">
          <span>{translateUi('Mở đánh giá dùng thử')}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
