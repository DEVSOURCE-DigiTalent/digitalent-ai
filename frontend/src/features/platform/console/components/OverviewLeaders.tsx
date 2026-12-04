import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import type { PlatformActiveOrganization, PlatformOverview, PlatformTopBuyer } from '@/services/platform-admin.service';
import { CompanyAvatar } from '../../components/CompanyAvatar';
import { formatDate, formatMoney, formatNumber } from '../../components/pulse-format';

const DOMAIN_SHORT = ['Dữ liệu', 'Giao tiếp', 'Sáng tạo', 'An toàn', 'Giải quyết vấn đề', 'Trí tuệ nhân tạo'];
const PAID_LEVELS = [{ suffix: 'I', name: 'Trung cấp' }, { suffix: 'A', name: 'Nâng cao' }];
const DEFAULT_PAID_COURSES = 12;

/** "dd/MM" of a yyyy-MM-dd week start. */
const weekLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * The customers that stand out: the companies that bought the most courses (with which of the 12 paid courses they
 * own) and the ones whose employees learn the most now (people learning in the last 30 days, week by week); `extra`
 * is a third column (the companies that bought and do not learn).
 */
export function CustomerLeaders({ data, extra }: { data: PlatformOverview; extra?: ReactNode }) {
  return (
    <div className="pa-leaders" data-columns={extra ? 3 : 2}>
      <TopBuyersCard buyers={data.topBuyers ?? []} paidCourses={data.paidCourseCount || DEFAULT_PAID_COURSES} />
      <MostActiveCard
        organizations={data.mostActive ?? []}
        weeks={data.activityWeeks ?? []}
        learners={data.activeLearners30d ?? 0}
        companies={data.activeOrganizations30d ?? 0}
      />
      {extra}
    </div>
  );
}

function TopBuyersCard({ buyers, paidCourses }: { buyers: PlatformTopBuyer[]; paidCourses: number }) {
  useUiLanguage();
  return (
    <section className="pa-ov-panel" aria-labelledby="pa-buyers-title">
      <div className="pa-ov-panel-head">
        <div>
          <h2 className="pa-ov-panel-title" id="pa-buyers-title">{translateUi('Mua nhiều khóa nhất')}</h2>
          <p className="pa-ov-panel-sub">{translateUi('Mỗi cặp ô là một lĩnh vực: Trung cấp, Nâng cao')}</p>
        </div>
      </div>

      {buyers.length === 0 ? (
        <div className="pa-ov-empty-inline"><p>{translateUi('Chưa doanh nghiệp nào mua khóa có phí.')}</p></div>
      ) : (
        <ol className="pa-leader-list">
          {buyers.map((buyer, index) => (
            <li key={buyer.organizationId} className="pa-leader-row">
              <span className="pa-leader-rank" aria-hidden="true">{index + 1}</span>
              <CompanyAvatar name={buyer.name} size={34} />
              <div className="pa-leader-main">
                <Link to={`/platform/organizations/${buyer.organizationId}`} className="pa-leader-name">{buyer.name}</Link>
                <div className="pa-leader-meta">
                  {translateUi(`${formatNumber(buyer.employeeCount)} nhân viên · mua gần nhất ${formatDate(buyer.lastPurchaseAt)}`)}
                </div>
                <CourseStrip codes={buyer.courseCodes} />
              </div>
              <div className="pa-leader-figure">
                <strong>{buyer.coursesPurchased}<small>/{paidCourses}</small></strong>
                <span>{formatMoney(buyer.revenue)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="pa-ov-panel-foot">
        <Link to="/platform/commerce" className="pa-box-link">
          <span>{translateUi('Xem đơn hàng')}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

/** The 12 paid courses as 6 pairs of cells (one pair per domain: Trung cấp, Nâng cao), filled when bought. */
function CourseStrip({ codes }: { codes: string[] }) {
  useUiLanguage();
  const owned = new Set(codes);
  const names = DOMAIN_SHORT.flatMap((domain, index) => PAID_LEVELS
    .filter((level) => owned.has(`M${index + 1}-${level.suffix}`))
    .map((level) => `${translateUi(domain)} ${translateUi(level.name)}`));
  return (
    <span className="pa-course-strip" role="img" aria-label={`${translateUi('Đã mua')}: ${names.join(', ')}`}>
      {DOMAIN_SHORT.map((domain, index) => (
        <span key={domain} className="pa-course-strip__pair">
          {PAID_LEVELS.map((level) => {
            const on = owned.has(`M${index + 1}-${level.suffix}`);
            return (
              <i key={level.suffix} data-on={on || undefined}
                title={`${translateUi(domain)} · ${translateUi(level.name)}: ${translateUi(on ? 'đã mua' : 'chưa mua')}`} />
            );
          })}
        </span>
      ))}
    </span>
  );
}

function MostActiveCard({ organizations, weeks, learners, companies }: {
  organizations: PlatformActiveOrganization[]; weeks: string[]; learners: number; companies: number;
}) {
  useUiLanguage();
  // One scale for every row, so the bars compare across companies.
  const max = Math.max(1, ...organizations.flatMap((organization) => organization.weeklyActiveLearners));
  return (
    <section className="pa-ov-panel" aria-labelledby="pa-active-title">
      <div className="pa-ov-panel-head">
        <div>
          <h2 className="pa-ov-panel-title" id="pa-active-title">{translateUi('Học sôi nổi nhất')}</h2>
          <p className="pa-ov-panel-sub">
            {learners > 0
              ? translateUi(`30 ngày qua: ${formatNumber(learners)} người học ở ${formatNumber(companies)} doanh nghiệp`)
              : translateUi('30 ngày qua')}
          </p>
        </div>
      </div>

      {organizations.length === 0 ? (
        <div className="pa-ov-empty-inline"><p>{translateUi('Chưa có nhân viên nào học trong 30 ngày qua.')}</p></div>
      ) : (
        <ol className="pa-leader-list">
          {organizations.map((organization, index) => {
            const share = organization.employeeCount > 0 ? Math.round((organization.activeLearners30d / organization.employeeCount) * 100) : 0;
            return (
              <li key={organization.organizationId} className="pa-leader-row is-active">
                <span className="pa-leader-rank" aria-hidden="true">{index + 1}</span>
                <CompanyAvatar name={organization.name} size={34} />
                <div className="pa-leader-main">
                  <Link to={`/platform/organizations/${organization.organizationId}`} className="pa-leader-name">{organization.name}</Link>
                  <div className="pa-leader-meta">
                    {translateUi(`${share}% nhân viên đang học`)}
                    {organization.completions30d > 0 && translateUi(` · ${formatNumber(organization.completions30d)} khóa học xong`)}
                  </div>
                </div>
                <WeekBars values={organization.weeklyActiveLearners} weeks={weeks} max={max} />
                <div className="pa-leader-figure">
                  <strong>{formatNumber(organization.activeLearners30d)}<small>/{formatNumber(organization.employeeCount)}</small></strong>
                  <span>{translateUi('người học')}</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <div className="pa-ov-panel-foot">
        <Link to="/platform/organizations" className="pa-box-link">
          <span>{translateUi('Xem tất cả tổ chức')}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

const BARS = { width: 7, gap: 3, height: 30 };

/** People learning each week (8 weeks, this week last), on the scale shared by every row. */
function WeekBars({ values, weeks, max }: { values: number[]; weeks: string[]; max: number }) {
  useUiLanguage();
  const width = values.length * (BARS.width + BARS.gap) - BARS.gap;
  const label = values.map((value, index) => `${weeks[index] ? weekLabel(weeks[index]) : index + 1}: ${value}`).join(', ');
  return (
    <svg className="pa-week-bars" viewBox={`0 0 ${width} ${BARS.height}`} width={width} height={BARS.height} role="img"
      aria-label={translateUi(`Người học mỗi tuần, 8 tuần gần nhất (${label})`)}>
      {values.map((value, index) => {
        const height = value === 0 ? 2 : Math.max(4, Math.round((value / max) * BARS.height));
        const current = index === values.length - 1;
        return (
          <rect key={index} x={index * (BARS.width + BARS.gap)} y={BARS.height - height} width={BARS.width} height={height} rx={2}
            data-zero={value === 0 || undefined} data-current={current || undefined}>
            <title>{translateUi(`${current ? 'Tuần này' : `Tuần ${weeks[index] ? weekLabel(weeks[index]) : ''}`}: ${value} người học`)}</title>
          </rect>
        );
      })}
    </svg>
  );
}
