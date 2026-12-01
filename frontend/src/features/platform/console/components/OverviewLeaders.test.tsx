import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { PlatformOverview } from '@/services/platform-admin.service';
import { CustomerLeaders } from './OverviewLeaders';

const weeks = ['2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'];
const overview = {
  paidCourseCount: 12,
  topBuyers: [
    { organizationId: 'sm', name: 'Sao Mai', status: 'ACTIVE', employeeCount: 48, coursesPurchased: 3, revenue: 2097000,
      courseCodes: ['M1-A', 'M1-I', 'M2-I'], lastPurchaseAt: '2026-11-28T08:00:00Z' },
    { organizationId: 'bm', name: 'Bình Minh', status: 'ACTIVE', employeeCount: 120, coursesPurchased: 1, revenue: 699000,
      courseCodes: ['M3-I'], lastPurchaseAt: '2026-11-20T08:00:00Z' },
  ],
  mostActive: [
    { organizationId: 'bm', name: 'Bình Minh', status: 'ACTIVE', stage: 'PAID', employeeCount: 120, activeLearners30d: 64, completions30d: 18,
      weeklyActiveLearners: [22, 30, 35, 41, 38, 47, 52, 44] },
  ],
  activityWeeks: weeks,
  activeLearners30d: 70,
  activeOrganizations30d: 2,
} as PlatformOverview;

const renderLeaders = (data: PlatformOverview) => render(<MemoryRouter><CustomerLeaders data={data} /></MemoryRouter>);
afterEach(cleanup);

describe('PA-01 khách hàng nổi bật', () => {
  it('ranks the companies by courses bought, with which paid courses they own', () => {
    renderLeaders(overview);
    const card = screen.getByRole('region', { name: 'Mua nhiều khóa nhất' });
    const rows = within(card).getAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual(['Sao Mai', 'Bình Minh']);
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/platform/organizations/sm');
    expect(rows[0]).toHaveTextContent('3/12');
    expect(rows[0]).toHaveTextContent('2.097.000 ₫');
    expect(within(rows[0]).getByRole('img', { name: 'Đã mua: Dữ liệu Trung cấp, Dữ liệu Nâng cao, Giao tiếp Trung cấp' })).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /Xem đơn hàng/ })).toHaveAttribute('href', '/platform/commerce');
  });

  it('ranks the companies whose employees learn the most now, week by week', () => {
    renderLeaders(overview);
    const card = screen.getByRole('region', { name: 'Học sôi nổi nhất' });
    expect(card).toHaveTextContent('30 ngày qua: 70 người học ở 2 doanh nghiệp');
    const row = within(card).getByRole('listitem');
    expect(row).toHaveTextContent('53% nhân viên đang học · 18 khóa học xong');
    expect(row).toHaveTextContent('64/120người học');
    expect(within(row).getByRole('img', { name: /^Người học mỗi tuần, 8 tuần gần nhất \(12\/10: 22, .*30\/11: 44\)$/ })).toBeInTheDocument();
  });

  it('says so when nobody bought or learned yet', () => {
    renderLeaders({ ...overview, topBuyers: [], mostActive: [], activeLearners30d: 0, activeOrganizations30d: 0 });
    expect(screen.getByText('Chưa doanh nghiệp nào mua khóa có phí.')).toBeInTheDocument();
    expect(screen.getByText('Chưa có nhân viên nào học trong 30 ngày qua.')).toBeInTheDocument();
  });
});
