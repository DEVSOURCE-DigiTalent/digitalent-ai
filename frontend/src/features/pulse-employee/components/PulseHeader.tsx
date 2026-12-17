import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Bug,
  BriefcaseBusiness,
  CircleHelp,
  Clock,
  Compass,
  FileText,
  LogOut,
  MessageSquare,
  Search,
  Target,
  UserRound,
  X,
} from 'lucide-react';
import pulseMark from '@/assets/pulse/pulse-mark.svg';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useLogout } from '@/hooks/use-auth';
import { useNotifications } from '@/hooks/use-platform';
import { useOnboardingStore } from '@/features/onboarding-tutorial';
import { ROLES, normalizeRoles } from '@/lib/roles';
import { isEnterpriseTrial } from '@/lib/navigation';
import { useMyTrialAssessment } from '@/hooks/use-trial-program';
import { usePulseOverview } from '@/hooks/use-pulse';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { initials } from '../lib/labels';
import { PULSE_PATHS } from '../lib/paths';
import { useSurveyOver } from '@/hooks/use-survey-over';
import { trialGateOf, type TrialGateState } from '../lib/trial-gate';

type NavItem = { to: string; label: string; end?: boolean; match: string[]; screenId: string };

/**
 * Mục điều hướng chính của nhân viên trên thanh đầu trang. Chỉ hiện khi menu bên bị ẩn (≤ 1024 px), nên phải có đủ ba
 * trang chính; Góp ý / Báo lỗi / Hoạt động nằm trong menu tài khoản.
 */
const NAV: NavItem[] = [
  { to: PULSE_PATHS.today, label: 'Tổng quan', end: true, match: [PULSE_PATHS.today], screenId: 'EM-01' },
  { to: PULSE_PATHS.path, label: 'Lộ trình', match: [PULSE_PATHS.path, '/enterprise/me/courses'], screenId: 'EM-02' },
  { to: PULSE_PATHS.assessments, label: 'Bài đánh giá', match: [PULSE_PATHS.assessments], screenId: 'EM-17' },
  { to: PULSE_PATHS.outcomes, label: 'Chứng nhận', match: [PULSE_PATHS.outcomes], screenId: 'EM-08' },
];

function getPageTitle(pathname: string): string {
  if (pathname === PULSE_PATHS.today) return 'Tổng quan học tập';
  if (pathname === PULSE_PATHS.path) return 'Lộ trình năng lực';
  if (pathname.startsWith('/enterprise/me/courses')) return 'Chi tiết khóa học';
  if (pathname === PULSE_PATHS.trialTest) return 'Báo cáo năng lực đầu vào';
  if (pathname === PULSE_PATHS.assessments) return 'Bài đánh giá';
  if (pathname === PULSE_PATHS.outcomes) return 'Chứng nhận số';
  if (pathname.startsWith('/enterprise/me/outcomes/')) return 'Chi tiết chứng nhận';
  if (pathname === PULSE_PATHS.activity) return 'Hoạt động';
  if (pathname === PULSE_PATHS.profile) return 'Hồ sơ cá nhân';
  if (pathname === PULSE_PATHS.feedbacks) return 'Góp ý của tôi';
  if (pathname === PULSE_PATHS.bugReports) return 'Báo lỗi của tôi';
  return 'Cổng đào tạo DigiTalent AI';
}

type QuickSearchItem = { title: string; category: string; path: string; icon: typeof Compass };

const QUICK_SEARCH_PAGES: QuickSearchItem[] = [
  { title: 'Tổng quan học tập', category: 'Điều hướng', path: PULSE_PATHS.today, icon: Compass },
  { title: 'Lộ trình năng lực', category: 'Điều hướng', path: PULSE_PATHS.path, icon: BookOpen },
  { title: 'Bài đánh giá', category: 'Điều hướng', path: PULSE_PATHS.assessments, icon: BookOpen },
  { title: 'Chứng nhận số', category: 'Hồ sơ', path: PULSE_PATHS.outcomes, icon: Award },
  { title: 'Hồ sơ cá nhân', category: 'Hồ sơ', path: PULSE_PATHS.profile, icon: UserRound },
];

const LEVEL_LABELS = ['', 'Cơ bản', 'Trung cấp', 'Nâng cao'];

/** Doanh nghiệp dùng thử: trang Học thử (sáu khóa Cơ bản), bài đánh giá tổng hợp ("Kết quả test" khi đã công bố) và bài đã nộp. */
const TRIAL_NAV: NavItem[] = [
  { to: PULSE_PATHS.path, label: 'Học thử', match: [PULSE_PATHS.path, '/enterprise/me/courses'], screenId: 'EM-02' },
  { to: PULSE_PATHS.trialTest, label: 'Bài đánh giá', match: [PULSE_PATHS.trialTest], screenId: 'EM-T1' },
];

export interface PulseHeaderProps {
  gate?: TrialGateState | null;
  isGateActive?: boolean;
}

export function PulseHeader({ gate, isGateActive }: PulseHeaderProps = {}) {
  useUiLanguage();
  const user = useCurrentUser((s) => s.user);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const logout = useLogout();
  const { data: unread } = useNotifications({ unreadOnly: true });
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const roles = normalizeRoles(user?.roles ?? []);
  // A trial company that bought a course: the survey is over, the header is the regular one.
  const surveyOver = useSurveyOver();
  const trial = Boolean(user && isEnterpriseTrial(user)) && !surveyOver;
  const { data: myTrialData } = useMyTrialAssessment(trial);
  const myTrial = trial ? myTrialData : undefined;
  const { data: overview } = usePulseOverview();
  const hasRoadmap = Boolean(overview?.hasPosition && overview.hasTargets && !overview.awaitingFramework);
  // The courses the employee can open from the roadmap (by title and level, never the course code).
  const quickSearchItems: QuickSearchItem[] = [
    ...QUICK_SEARCH_PAGES,
    ...(overview?.courses ?? [])
      .filter((course) => course.zone === 'PATH' || course.zone === 'OPTIONAL')
      .map((course) => ({
        title: course.title,
        category: `Khóa học · ${LEVEL_LABELS[course.tier] ?? ''}`,
        path: PULSE_PATHS.course(course.courseId),
        icon: BookOpen,
      })),
  ];

  const activeGate = gate !== undefined ? gate : trialGateOf(myTrial, undefined, roles.includes(ROLES.OWNER));
  const isGated = isGateActive !== undefined ? isGateActive : Boolean(trial && activeGate);

  // Tài khoản mới vào làm bài đánh giá và chưa có công bố khung năng lực từ doanh nghiệp:
  // Hiển thị thanh dùng thử (Học thử / Bài đánh giá / Thực hành).
  // Khi đã có lộ trình từ doanh nghiệp (đã setup khung năng lực):
  // Hiển thị thanh điều hướng chính thức: Hôm nay / Lộ trình / Thực hành.
  const isPreRoadmapTrial = trial && !hasRoadmap;
  const nav = isPreRoadmapTrial
    ? TRIAL_NAV.map((item) => (item.screenId === 'EM-T1' && myTrial?.status === 'REVIEWED' ? { ...item, label: 'Kết quả khảo sát' } : item))
    : NAV;
  const owner = roles.includes(ROLES.OWNER);
  const manager = !owner && roles.includes(ROLES.MANAGER);
  const activityPath = manager ? '/enterprise/notifications' : PULSE_PATHS.activity;
  const managementLabel = translateUi('Về không gian quản lý');
  const roleLabel = owner ? 'Chủ doanh nghiệp' : manager ? 'Quản lý' : 'Nhân viên';

  useEffect(() => {
    setOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  // Phím tắt Ctrl+K mở tìm kiếm
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape' && searchOpen) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [searchOpen]);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    } else {
      setSearchQuery('');
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  // Trang làm bài nằm dưới /courses (Lộ trình) hoặc /trial-test (Bài đánh giá): so khớp tiền tố là đủ.
  const isActive = (match: string[], end?: boolean) =>
    match.some((prefix) => (end ? pathname === prefix : pathname === prefix || pathname.startsWith(`${prefix}/`)));

  const signOut = () =>
    logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) });

  const pageTitle = getPageTitle(pathname);

  const filteredSearch = searchQuery.trim()
    ? quickSearchItems.filter((item) =>
        item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.category.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : quickSearchItems;

  return (
    <>
      <header className="pu-header">
        <div className="pu-header-left">
          {/* Brand logo - nếu đang bị gate thì chỉ link tới trang bài test */}
          <Link
            to={isGated ? PULSE_PATHS.trialTest : isPreRoadmapTrial ? PULSE_PATHS.path : PULSE_PATHS.today}
            className="pu-brand"
            aria-label="DigiTalent AI — Bàn làm việc"
          >
            <img src={pulseMark} alt="" />
            <span>DigiTalent <em>AI</em></span>
          </Link>

          <span className="pu-header-divider" aria-hidden="true" />

          {/* Tiêu đề trang hoặc Huy hiệu trạng thái Gate */}
          <div className="pu-header-context" aria-label="Không gian làm việc hiện tại">
            {isGated ? (
              <span className={`pu-header-badge-gated ${activeGate === 'waiting' ? 'waiting' : 'todo'}`}>
                {activeGate === 'waiting' ? (
                  <>
                    <Clock size={14} /> <span>Đang xử lý kết quả khảo thí</span>
                  </>
                ) : (
                  <>
                    <Target size={14} /> <span>Đánh giá năng lực đầu vào (Bắt buộc)</span>
                  </>
                )}
              </span>
            ) : (
              <span className="pu-header-title">{pageTitle}</span>
            )}
          </div>
        </div>

        {/* Navigation - Ẩn hoàn toàn khi đang ở Gate mode */}
        {!isGated && (
          <nav className="pu-nav" aria-label="Học tập của tôi">
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                data-tour={item.screenId}
                className={isActive(item.match, item.end) ? 'active' : ''}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        )}

        <div className="pu-header-actions">
          {manager && !isGated && (
            <Link to="/enterprise/team" className="pu-icon-btn" aria-label={managementLabel} title={managementLabel}>
              <BriefcaseBusiness size={18} />
            </Link>
          )}
          {/* Nút tìm kiếm nhanh - ẩn khi bị gate */}
          {!isGated && (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="pu-icon-btn pu-header-search-btn"
              aria-label="Tìm kiếm nhanh khóa học và bài đánh giá (Ctrl+K)"
              title="Tìm kiếm nhanh (Ctrl+K)"
            >
              <Search size={18} />
            </button>
          )}

          {/* Nút hướng dẫn ("?" như cổng chủ doanh nghiệp; tia sáng là của trợ lý AI) - ẩn khi bị gate */}
          {!trial && !isGated && (
            <button
              type="button"
              onClick={() => useOnboardingStore.getState().startTour('EMPLOYEE')}
              className="pu-icon-btn pu-header-tour-btn"
              data-tour="help"
              aria-label="Hướng dẫn"
              title="Hướng dẫn"
            >
              <CircleHelp size={18} />
            </button>
          )}

          {/* Nút thông báo hoạt động - ẩn khi bị gate */}
          {!isGated && (
            <Link
              to={activityPath}
              className="pu-icon-btn pu-header-bell-btn"
              aria-label={unread?.length ? `Hoạt động, ${unread.length} chưa đọc` : 'Hoạt động'}
              title="Nhật ký hoạt động"
            >
              <Bell size={18} />
              {Boolean(unread?.length) && <span className="pu-dot" />}
            </Link>
          )}

          {/* Menu tài khoản người dùng */}
          <div className="pu-menu" ref={menuRef}>
            <button
              type="button"
              className={`pu-profile-chip${pathname === PULSE_PATHS.profile ? ' active' : ''}`}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              <span className="pu-avatar" aria-hidden>{initials(user?.fullName)}</span>
              <div>
                <b>{user?.fullName ?? 'Nhân viên'}</b>
                <small>{roleLabel}</small>
              </div>
            </button>
            {open && (
              <div className="pu-menu-panel" role="menu">
                {isGated ? (
                  <>
                    <div style={{ padding: '8px 12px', fontSize: 12, color: 'var(--pu-muted)' }}>
                      {activeGate === 'waiting'
                        ? 'Bài thi đã nộp. Đang chờ doanh nghiệp công bố kết quả.'
                        : 'Vui lòng hoàn thành bài đánh giá năng lực đầu vào.'}
                    </div>
                    <hr />
                    <button role="menuitem" type="button" onClick={signOut} disabled={logout.isPending}>
                      <LogOut size={16} /> Đăng xuất
                    </button>
                  </>
                ) : (
                  <>
                    <Link role="menuitem" to={PULSE_PATHS.profile}><UserRound size={16} /> Hồ sơ cá nhân</Link>
                    <Link role="menuitem" to={PULSE_PATHS.outcomes}><Award size={16} /> Chứng nhận số</Link>
                    {(manager || myTrial?.status !== 'NOT_STARTED' || overview?.placementTest?.hasTaken) && (
                      <Link role="menuitem" to={PULSE_PATHS.trialTest}><FileText size={16} /> {manager ? 'Kết quả khảo sát đầu vào' : 'Kết quả đánh giá đầu vào'}</Link>
                    )}
                    {!manager && <Link role="menuitem" to={activityPath}><Bell size={16} /> Nhật ký hoạt động</Link>}
                    {!manager && <Link role="menuitem" to={PULSE_PATHS.feedbacks}><MessageSquare size={16} /> Góp ý</Link>}
                    {!manager && <Link role="menuitem" to={PULSE_PATHS.bugReports}><Bug size={16} /> Báo lỗi</Link>}
                    {owner && (
                      <Link role="menuitem" to="/enterprise/dashboard"><BriefcaseBusiness size={16} /> {managementLabel}</Link>
                    )}
                    <hr />
                    <button role="menuitem" type="button" onClick={signOut} disabled={logout.isPending}>
                      <LogOut size={16} /> Đăng xuất
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Hộp thoại tra cứu nhanh (Quick Search Modal) */}
      {searchOpen && (
        <div className="pu-search-modal-backdrop" onClick={() => setSearchOpen(false)}>
          <div className="pu-search-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Tìm kiếm nhanh">
            <div className="pu-search-input-wrap">
              <Search size={18} className="pu-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                className="pu-search-input"
                placeholder="Tìm khóa học, bài đánh giá, chức danh... (hoặc nhấn Esc để thoát)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button
                type="button"
                className="pu-search-close-btn"
                onClick={() => setSearchOpen(false)}
                aria-label="Đóng tìm kiếm"
              >
                <X size={16} />
              </button>
            </div>

            <div className="pu-search-results">
              {filteredSearch.length === 0 ? (
                <div className="pu-search-empty">Không tìm thấy kết quả phù hợp với từ khóa.</div>
              ) : (
                filteredSearch.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.path}
                      type="button"
                      className="pu-search-item"
                      onClick={() => {
                        navigate(item.path);
                        setSearchOpen(false);
                      }}
                    >
                      <span className="pu-search-item-icon">
                        <Icon size={16} />
                      </span>
                      <div className="pu-search-item-info">
                        <strong>{item.title}</strong>
                        <small>{item.category}</small>
                      </div>
                      <span className="pu-search-item-arrow">
                        <ArrowRight size={14} />
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="pu-search-footer">
              <span>Mẹo: Nhấn <code>Ctrl+K</code> để mở nhanh tìm kiếm bất kỳ lúc nào</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
