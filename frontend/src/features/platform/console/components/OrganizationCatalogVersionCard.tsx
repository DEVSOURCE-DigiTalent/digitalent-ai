import { Link } from 'react-router-dom';
import { Layers } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useOrganizationCatalogVersion } from '@/hooks/use-platform-catalog';
import { LoadError, Pill } from '../../components/pulse-ui';
import { LEVEL_NAMES, formatDate } from '../../components/pulse-format';

/**
 * "Chương trình học" of an organization, read only: the catalog version its employees learn from and, when DigiTalent
 * published a newer one, the courses it changes. The company decides (owner, or R&D when it has one) on its
 * "Cập nhật khóa học" page — apply the newest version or keep its own with a reason, shown here.
 */
export function OrganizationCatalogVersionCard({ organizationId }: { organizationId: string }) {
  useUiLanguage();
  const query = useOrganizationCatalogVersion(organizationId);
  const data = query.data;
  const newer = data != null && data.versionNo < data.latestVersionNo;
  const current = data?.versions.find((v) => v.versionNo === data.versionNo);

  return (
    <div className="pa-org-detail-card">
      <div className="pa-org-detail-card-head">
        <span className="pa-org-detail-card-title">
          <span className="pa-org-detail-icon-box" aria-hidden="true">
            <Layers size={14} />
          </span>
          {translateUi('Chương trình học')}
        </span>
        {data && (
          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <Pill tone="green">{translateUi(`Đang dùng phiên bản ${data.versionNo}`)}</Pill>
            {newer && <Pill tone="coral">{translateUi(`Có phiên bản mới ${data.latestVersionNo}`)}</Pill>}
          </span>
        )}
      </div>

      {query.isLoading && <p style={{ fontSize: 13, color: 'var(--pa-ink-3)', margin: 0 }}>{translateUi('Đang tải…')}</p>}
      {query.error && <LoadError error={query.error} />}

      {data && !data.provisioned && (
        <p style={{ fontSize: 13, color: 'var(--pa-ink-3)', margin: 0 }}>
          {translateUi('Tổ chức chưa có khóa học chuẩn. Khóa học được thêm khi tổ chức đăng ký, theo bản mới nhất.')}
        </p>
      )}

      {data && data.provisioned && (
        <div style={{ display: 'grid', gap: 10, fontSize: 13 }}>
          <p style={{ margin: 0, color: 'var(--pa-ink-2)' }}>
            {translateUi(`Nhân viên đang học theo phiên bản ${data.versionNo}`)}
            {current?.publishedAt ? translateUi(` (xuất bản ${formatDate(current.publishedAt)})`) : ''}.{' '}
            <Link to={`/platform/versions/${data.versionNo}`} style={{ color: 'var(--pa-accent, #156c70)', fontWeight: 600 }}>
              {translateUi(`Xem nội dung phiên bản ${data.versionNo}`)}
            </Link>
          </p>

          {data.kept && (
            <p role="status" style={{ margin: 0, color: 'var(--pa-ink-2)', padding: '8px 10px', borderRadius: 8, background: '#fff7ed', border: '1px solid #fed7aa' }}>
              {translateUi(`Doanh nghiệp giữ phiên bản ${data.versionNo}, chưa áp dụng phiên bản ${data.kept.versionNo}: `)}
              <strong>{data.kept.reason}</strong>
              <span style={{ color: 'var(--pa-ink-3)' }}>{` · ${[data.kept.keptBy, new Date(data.kept.keptAt).toLocaleDateString('vi-VN')].filter(Boolean).join(', ')}`}</span>
            </p>
          )}

          {newer && !data.kept && (
            <div>
              <span style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>
                {data.changes.length > 0
                  ? translateUi(`Phiên bản ${data.latestVersionNo} đổi ${data.changes.length} khóa, chờ doanh nghiệp xem và áp dụng`)
                  : translateUi(`Phiên bản ${data.latestVersionNo} không đổi khóa nào của tổ chức này.`)}
              </span>
              {data.changes.length > 0 && (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
                  {data.changes.map((c) => (
                    <li
                      key={c.courseId}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}
                    >
                      <Pill tone={c.kind === 'ADDED' ? 'green' : undefined}>{translateUi(c.kind === 'ADDED' ? 'Thêm mới' : 'Cập nhật')}</Pill>
                      <span style={{ fontWeight: 600, color: '#0f172a' }}>{c.title}</span>
                      <span style={{ color: 'var(--pa-ink-3)' }}>· {translateUi(LEVEL_NAMES[c.level] ?? '')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <p style={{ margin: 0, color: 'var(--pa-ink-3)' }}>
            {translateUi('Doanh nghiệp tự quyết bản mới ở trang Cập nhật khóa học (chủ doanh nghiệp, hoặc R&D khi công ty có R&D).')}
          </p>
        </div>
      )}
    </div>
  );
}
