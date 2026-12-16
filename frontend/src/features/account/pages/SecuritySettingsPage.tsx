import { useLocation } from 'react-router-dom';
import { EnterpriseSecuritySettings } from './OwnerSecuritySettings';
import { useIsPulseManager } from '@/features/pulse-manager/lib/use-is-pulse-manager';
import { Laptop, Smartphone, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useLoginHistory } from '@/hooks/use-platform';
import { useCurrentUser } from '@/hooks/use-current-user';
import { WORKSPACES } from '@/lib/roles';
import { formatDateTime } from '@/lib/utils';
import { ChangePasswordCard } from '../components/ChangePasswordCard';
import './shared-security.css';

/**
 * SHR-02 · Bảo mật & Đổi mật khẩu cho Quản trị nền tảng và Mentor: thẻ đổi mật khẩu dùng chung,
 * phiên hiện tại và lịch sử đăng nhập. Owner và Manager dùng EnterpriseSecuritySettings.
 */
/** Trình duyệt và hệ điều hành của phiên hiện tại, đọc từ userAgent (không gửi đi đâu). */
function describeCurrentDevice(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Trình duyệt khác';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'HĐH khác';
  return `${browser} trên ${os}`;
}

export function SecuritySettingsPage() {
  const { pathname } = useLocation();
  const isOwner = useCurrentUser((s) => s.user?.roles.includes('OWNER'));
  const isManager = useIsPulseManager();
  return (isOwner || isManager) && pathname.startsWith('/enterprise/')
    ? <EnterpriseSecuritySettings compact={isManager} />
    : <SharedSecuritySettings />;
}

function SharedSecuritySettings() {
  const user = useCurrentUser((s) => s.user);
  const isMentor = user?.workspace === WORKSPACES.MENTOR;
  const { data: history, isLoading: historyLoading } = useLoginHistory();

  return (
    <>
      <div className="pa-page-header">
        <div className="pa-header-eyebrow">
          <span className="pa-eyebrow-dot" />
          {isMentor ? 'KHÔNG GIAN MENTOR / AN NINH & BẢO MẬT TÀI KHOẢN' : 'QUẢN TRỊ NỀN TẢNG / AN NINH & BẢO MẬT TÀI KHOẢN'}
        </div>
        <h1 className="pa-header-title">Bảo mật</h1>
        <p className="pa-header-subtitle">
          {isMentor
            ? 'Quản lý mật khẩu truy cập cổng Mentor, giám sát các phiên hoạt động và thiết lập an toàn tài khoản.'
            : 'Đổi mật khẩu và xem các lần đăng nhập gần đây.'}
        </p>
      </div>

      <div className={`ss-grid${isMentor ? ' mw-security-grid' : ''}`}>
        <ChangePasswordCard email={user?.email ?? ''} />

        <div className="ss-side">
          <section className="ss-panel" aria-labelledby="ss-session-title">
            <div className="ss-panel-head">
              <h2 id="ss-session-title" className="ss-panel-title">
                <Laptop size={17} aria-hidden="true" />
                Phiên làm việc hiện tại
              </h2>
              <span className="ss-online">Đang trực tuyến</span>
            </div>
            <dl className="ss-device">
              <dt>Trình duyệt & HĐH</dt>
              <dd>{describeCurrentDevice()}</dd>
            </dl>
          </section>

          <section className="ss-panel ss-panel--soft" aria-labelledby="ss-2fa-title">
            <h2 id="ss-2fa-title" className="ss-panel-title">
              <ShieldAlert size={18} aria-hidden="true" />
              Xác thực hai yếu tố (2FA)
            </h2>
            <p className="ss-note">
              {isMentor
                ? 'Tài khoản Mentor nên bật xác thực qua ứng dụng Authenticator để bảo vệ dữ liệu bài làm và kết quả chấm.'
                : 'Tài khoản quản trị viên được khuyến nghị bật xác thực qua ứng dụng Authenticator để bảo vệ trước các mối đe dọa truy cập trái phép.'}
            </p>
          </section>
        </div>
      </div>

      <section className="ss-panel ss-history" aria-labelledby="ss-history-title">
        <div className="ss-panel-head">
          <h2 id="ss-history-title" className="ss-panel-title">
            <ShieldCheck size={20} aria-hidden="true" />
            Đăng nhập gần đây
          </h2>
          <span className="ss-muted">Các lần đăng nhập gần nhất</span>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th className="ss-col-time">Thời gian</th>
                <th>Địa chỉ IP</th>
                <th>Trình duyệt</th>
                <th className="ss-col-result">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {historyLoading && (
                <tr><td colSpan={4} className="ss-empty">Đang tải lịch sử đăng nhập…</td></tr>
              )}
              {history && history.length === 0 && (
                <tr><td colSpan={4} className="ss-empty">Chưa có phiên đăng nhập nào được ghi nhận.</td></tr>
              )}
              {history?.map((item) => {
                const isSuccess = item.status === 'SUCCESS';
                const DeviceIcon = (item.browser || '').toLowerCase().includes('mobile') ? Smartphone : Laptop;
                const browserName = item.browser && item.browser !== 'Không rõ' ? item.browser : 'Chrome / Windows Web Client';
                const ip = item.ip && item.ip !== '\u2014' && item.ip !== '-' ? item.ip : 'Không rõ';
                return (
                  <tr key={item.id}>
                    <td><span className="ss-mono">{formatDateTime(item.timestamp)}</span></td>
                    <td><span className="ss-mono ss-ip">{ip}</span></td>
                    <td>
                      <span className="ss-browser">
                        <DeviceIcon size={14} aria-hidden="true" />
                        {browserName}
                      </span>
                    </td>
                    <td>
                      <span className={`ss-result ${isSuccess ? 'is-ok' : 'is-bad'}`}>
                        {isSuccess ? '● Thành công' : '✕ Thất bại'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
