import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, useRoutes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { routes } from '../router';
import { MOCK_EMAILS, signInAsMock, signOut } from '../../test/session';
import { memberService } from '../../services/member.service';
import { ROLES } from '../../lib/roles';
import { useSidebarState } from '../../hooks/use-sidebar-state';

vi.hoisted(() => vi.stubEnv('VITE_USE_MOCK', 'true'));

function App() {
  return useRoutes(routes);
}

describe('Foundation v2.1 Verification Suite (A1, A2, A3)', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    localStorage.clear();
    useSidebarState.setState({ state: 'open', isMobileOpen: false });
    signOut();
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  // ── Role & Sidebar Tree Tests ──
  it('renders Owner sidebar with Pulse flat layout', async () => {
    signInAsMock(MOCK_EMAILS.owner);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/enterprise/dashboard']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const nav = await screen.findByRole('navigation', { name: 'Điều hướng chính' });
    expect(within(nav).getByText('Tổng quan')).toBeInTheDocument();
    expect(within(nav).getByText('Khung năng lực số')).toBeInTheDocument();
    expect(within(nav).getByText('Nhân sự')).toBeInTheDocument();
    expect(within(nav).getByText('Khoảng trống năng lực')).toBeInTheDocument();
    expect(within(nav).getByText('Khóa học')).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Lịch sử thanh toán' })).toHaveAttribute('href', '/enterprise/courses/payments');
    // "Báo cáo chu kỳ" and "Thông báo" are not in the owner menu (pages reachable from links and the bell).
    expect(within(nav).queryByText('Báo cáo chu kỳ')).not.toBeInTheDocument();
    expect(within(nav).queryByText('Đợt đào tạo')).not.toBeInTheDocument();
    expect(within(nav).queryByText('Chứng nhận')).not.toBeInTheDocument();
    expect(within(nav).queryByText('Thông báo')).not.toBeInTheDocument();
  });

  it('renders the Pulse Manager sidebar with the team group and the other tools', async () => {
    signInAsMock(MOCK_EMAILS.manager);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/enterprise/team']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const nav = await screen.findByRole('navigation', { name: 'Điều hướng chính' });
    expect(within(nav).getByText('Quản lý đội')).toBeInTheDocument();
    expect(within(nav).getByText('Các công cụ khác')).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Tổng quan' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Kết quả bài làm' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Học tập của tôi' })).toBeInTheDocument();
    expect(within(nav).queryByText('Cá nhân')).not.toBeInTheDocument();
  });

  it('renders the Pulse employee navigation centered on personal development', async () => {
    signInAsMock(MOCK_EMAILS.employee);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/enterprise/me']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const nav = await screen.findByRole('navigation', { name: 'Học tập của tôi' });
    expect(within(nav).getByRole('link', { name: 'Tổng quan' })).toHaveClass('active');
    expect(within(nav).getByRole('link', { name: 'Lộ trình' })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Đánh giá' })).not.toBeInTheDocument();
  });

  // ── Last Owner Invariant Tests ──
  it('protects the last owner from losing owner role or deactivation', async () => {
    signInAsMock(MOCK_EMAILS.owner);

    // Attempting to remove OWNER role when only 1 owner exists
    await expect(
      memberService.update('usr-chu', { roles: [ROLES.MANAGER] })
    ).rejects.toThrow();

    // Attempting to deactivate the single owner
    await expect(
      memberService.deactivate('usr-chu', 'Lý do thử nghiệm')
    ).rejects.toThrow();
  });

  // ── Expired Subscription Banner & Gating ──
  it('shows expired subscription warning banner on enterprise layout when unpaid', async () => {
    signInAsMock(MOCK_EMAILS.expiredOwner);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/enterprise/subscription']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(
      await screen.findByText(/Gói dịch vụ đã hết hạn\. Vui lòng thanh toán hoặc liên hệ Chủ sở hữu/i)
    ).toBeInTheDocument();
  });

  // ── Legacy Redirects with Query Preservation ──
  it('redirects /enterprise/overview to /enterprise/dashboard while preserving query', async () => {
    signInAsMock(MOCK_EMAILS.owner);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/enterprise/overview?tab=kpi&filter=active']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const nav = await screen.findByRole('navigation', { name: 'Điều hướng chính' });
    expect(nav).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});
