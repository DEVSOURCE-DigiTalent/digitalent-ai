import { useState } from 'react';
import { Laptop, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useLoginHistory } from '@/hooks/use-platform';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { formatDateTime } from '@/lib/utils';
import { AccountWorkspace } from '../components/AccountWorkspace';
import { ChangePasswordCard } from '../components/ChangePasswordCard';

export function EnterpriseSecuritySettings({ compact = false }: { compact?: boolean }) {
  useUiLanguage();
  const email = useCurrentUser((state) => state.user?.email) ?? '';
  const history = useLoginHistory();
  const [expanded, setExpanded] = useState(false);
  const recentSessions = [...(history.data ?? [])]
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .slice(0, 15);
  const preview = compact && !expanded ? recentSessions.slice(0, 5) : recentSessions;

  return (
    <AccountWorkspace title="Bảo mật tài khoản" section="security">
      <div className="aw-security-grid">
        <ChangePasswordCard email={email} />

        <aside className="aw-security-note">
          <span className="aw-security-note__shield"><ShieldCheck size={40} /></span>
          <h2>{translateUi('Chủ động bảo vệ tài khoản của bạn')}</h2>
          <ul>
            <li>{translateUi('Sử dụng mật khẩu riêng cho DigiTalent.')}</li>
            <li>{translateUi('Kiểm tra lịch sử đăng nhập để nhận biết truy cập bất thường.')}</li>
            <li>{translateUi('Đăng xuất khi sử dụng máy tính dùng chung.')}</li>
          </ul>
        </aside>
      </div>

      <section className="aw-card aw-history" aria-labelledby="account-history-title">
        <div className="aw-section-title">
          <span className="aw-icon aw-icon--blue"><Laptop size={20} /></span>
          <div>
            <h2 id="owner-history-title">{translateUi('Lịch sử đăng nhập')}</h2>
            {!compact && <p>{translateUi('Các lần truy cập được hệ thống ghi nhận.')}</p>}
          </div>
          <button
            type="button"
            className="aw-icon-button"
            aria-label={translateUi('Làm mới lịch sử đăng nhập')}
            disabled={history.isFetching}
            onClick={() => void history.refetch()}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        {history.isLoading && <p role="status" className="aw-state">{translateUi('Đang tải lịch sử…')}</p>}
        {history.isError && <p role="alert" className="aw-alert aw-alert--error">{translateUi('Không tải được lịch sử đăng nhập.')}</p>}
        {!history.isLoading && !history.isError && recentSessions.length === 0 && (
          <p className="aw-state">{translateUi('Chưa có lịch sử đăng nhập.')}</p>
        )}
        {recentSessions.length > 0 && (
          <div className="aw-table-scroll" role="region" aria-labelledby="owner-history-title" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">{translateUi('Thời gian')}</th>
                  <th scope="col">{translateUi('Thiết bị')}</th>
                  <th scope="col">{translateUi('Địa chỉ IP')}</th>
                  <th scope="col">{translateUi('Kết quả')}</th>
                </tr>
              </thead>
              <tbody id="account-history-entries">
                {preview.map((item) => {
                  const DeviceIcon = /mobile|android|iphone/i.test(`${item.browser} ${item.os}`) ? Smartphone : Laptop;
                  const successful = item.status === 'SUCCESS';
                  return (
                    <tr key={item.id}>
                      <td>{formatDateTime(item.timestamp)}</td>
                      <td>
                        <span className="aw-device">
                          <DeviceIcon size={17} />
                          <span>{item.browser || translateUi('Không xác định')}{item.os && <small>{item.os}</small>}</span>
                        </span>
                      </td>
                      <td className="aw-mono">{item.ip || '—'}</td>
                      <td>
                        <span className={`aw-status ${successful ? 'aw-status--ok' : 'aw-status--bad'}`}>
                          {translateUi(successful ? 'Thành công' : 'Thất bại')}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {compact && recentSessions.length > 5 && (
          <div className="aw-history-actions">
            <span>{preview.length} / {recentSessions.length}</span>
            <button type="button" className="aw-secondary" aria-expanded={expanded} aria-controls="account-history-entries"
              onClick={() => setExpanded(!expanded)}>{translateUi(expanded ? 'Thu gọn' : 'Xem thêm')}</button>
          </div>
        )}
      </section>
    </AccountWorkspace>
  );
}
