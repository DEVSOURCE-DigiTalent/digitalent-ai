import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useEffect } from 'react';
import { Outlet, useLocation, Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useNotificationHub } from '@/hooks/use-notification-hub';
import type { PortalConfig } from '@/lib/portals';
import { USE_MOCK } from '@/services/mock/mock-config';
import type { SidebarConfig } from '@/lib/sidebars/types';
import { RoleSidebar } from './sidebar';
import { Topbar } from './Topbar';
import { MANAGER_SIDEBAR } from '@/lib/sidebars/manager';
import { OWNER_SIDEBAR } from '@/lib/sidebars/owner';
import { useSidebarState } from '@/hooks/use-sidebar-state';
import { useCurrentUser } from '@/hooks/use-current-user';
import { ROLES } from '@/lib/roles';
import './owner-shell.css';
import './manager-shell.css';
import './manager-account.css';
import '@/features/pulse-manager/components/manager-page-heading.css';

interface MainLayoutProps {
  portal: PortalConfig;
  sidebarConfig?: SidebarConfig;
  isUnpaid?: boolean;
  /** Nội dung đặt trong khung (mặc định: trang của route con). */
  children?: React.ReactNode;
}

function RealtimeNotifications() {
  useUiLanguage();
  useNotificationHub();
  return null;
}

export function MainLayout({ portal, sidebarConfig, isUnpaid = false, children }: MainLayoutProps) {
  useUiLanguage();
  const { isMobileOpen, setMobileOpen, toggleCollapsed, state } = useSidebarState();
  const { pathname } = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, setMobileOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isMobileOpen) setMobileOpen(false);
      if (event.ctrlKey && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileOpen, setMobileOpen, toggleCollapsed]);

  const user = useCurrentUser((s) => s.user);
  const isOwner = Boolean(user?.roles?.includes(ROLES.OWNER));
  const isPulseManager = sidebarConfig === MANAGER_SIDEBAR;
  const isPulseOwner = sidebarConfig === OWNER_SIDEBAR || (sidebarConfig == null && isOwner && portal.workspace === 'enterprise');
  const useOwnerShell = isPulseOwner || isPulseManager;
  const sidebarWidth = state === 'collapsed' ? '64px' : isOwner || isPulseManager ? '230px' : '248px';

  const unpaidBanner = isUnpaid && (
    <div
      role="status"
      className="bg-[var(--ent-warn-soft)] border-b border-[var(--ent-warn)] text-ent-warn text-xs font-medium py-1.5 px-4 flex items-center justify-center gap-2 h-[36px]"
    >
      <AlertTriangle className="size-4 shrink-0 text-ent-warn" />
      <span>Gói dịch vụ đã hết hạn. Vui lòng thanh toán hoặc liên hệ Chủ sở hữu để tiếp tục sử dụng.</span>
      {isOwner && (
        <Link
          to="/enterprise/billing"
          className="ml-2 px-2.5 py-0.5 rounded bg-ent-warn text-ent-on-primary text-xs font-semibold hover:opacity-90 transition-opacity"
        >{translateUi("Thanh toán ngay")}</Link>
      )}
    </div>
  );

  return (
    <div
      className={`enterprise-shell${useOwnerShell ? ' owner-shell' : ''}${isPulseManager ? ' manager-shell' : ''}`}
      style={{ 
        '--sidebar-w': sidebarWidth, 
        '--topbar-h': '56px',
        '--banner-h': isUnpaid ? '36px' : '0px',
        '--shell-top': 'calc(var(--topbar-h) + var(--banner-h))'
      } as React.CSSProperties}
    >
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:p-2 focus:bg-ent-card focus:text-ent-fg focus:border focus:border-ent-line focus:rounded-md">{translateUi("Bỏ qua đến nội dung")}</a>
      
      {!USE_MOCK && <RealtimeNotifications />}
      
      {isMobileOpen && (
        <div
          data-testid="sidebar-backdrop"
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      
      <RoleSidebar portal={portal} sidebarConfig={sidebarConfig} isMobileOpen={isMobileOpen} onMobileClose={() => setMobileOpen(false)} />
      
      <div className="flex flex-col min-w-0 min-h-screen md:pl-[var(--sidebar-w)]">
        <div className="sticky top-0 z-30">
          <Topbar portal={portal} sidebarConfig={sidebarConfig} autoHide={useOwnerShell} isMobileNavOpen={isMobileOpen} onOpenMobileNav={() => setMobileOpen(true)} />
          {unpaidBanner}
        </div>
        <main id="main-content" className="flex-1 bg-ent-bg text-ent-fg">
          {/* pb-24: room under the last action for the floating assistant button and guide checklist (bottom-right),
              which otherwise sit on it — on a phone even at the end of the page */}
          <div className="p-4 pb-24 md:p-6 md:pb-24">
            {useOwnerShell ? <div className="owner-route-stage" key={pathname}>{children ?? <Outlet />}</div> : children ?? <Outlet />}
          </div>
        </main>
      </div>
    </div>
  );
}
