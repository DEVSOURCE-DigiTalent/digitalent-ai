import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { CourseDetailDto } from '@/services/assignment.service';
import { OwnerCourseDetailPage } from '../pages/OwnerCourseDetailPage';

const openReview = vi.fn();
let course: CourseDetailDto;
let inCharge: 'RND' | 'OWNER' = 'RND';

vi.mock('@/hooks/use-assignments', () => ({
  useCourse: () => ({ data: course, isLoading: false }),
  useAssignments: () => ({ data: { items: [] } }),
  useCourseCatalog: () => ({ data: { items: [] } }),
  useOpenCourseReview: () => ({ mutateAsync: openReview, isPending: false }),
}));

vi.mock('@/features/enterprise-research/research-api', () => ({
  useResearchAccess: () => ({ data: { inCharge }, isPending: false }),
}));

vi.mock('@/hooks/use-competencies', () => ({
  useCompetencyCategories: () => ({ data: [] }),
}));

afterEach(() => vi.clearAllMocks());

const bought = (reviewPendingSince: string | null): CourseDetailDto => ({
  id: 'course-1', code: 'M1-I', title: 'Phân tích dữ liệu', level: 2, status: 'PUBLISHED', price: 1_490_000,
  isPurchased: true, hasLicense: true, reviewPendingSince, modules: [],
});

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/enterprise/courses/course-1']}>
        <Routes><Route path="/enterprise/courses/:id" element={<OwnerCourseDetailPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('tells the owner a bought course waits for R&D and opens it at once on request', async () => {
  inCharge = 'RND';
  course = bought('2026-12-07T08:00:00Z');
  openReview.mockResolvedValue(true);
  renderPage();

  expect(screen.getByRole('status')).toHaveTextContent('Đã mua, chờ R&D duyệt.');
  expect(screen.getByRole('status')).toHaveTextContent('Nhân viên học được sau khi R&D duyệt');
  fireEvent.click(screen.getByRole('button', { name: 'Mở ngay cho nhân viên' }));
  await waitFor(() => expect(openReview).toHaveBeenCalledWith('course-1'));
});

it('says every employee learns a bought course that does not wait', () => {
  course = bought(null);
  renderPage();

  expect(screen.getByText('Doanh nghiệp đã mua khóa học này.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Mở ngay cho nhân viên' })).toBeNull();
});

it('lets the owner of a company without R&D review the course: see and edit it, or approve the standard content', async () => {
  inCharge = 'OWNER';
  course = bought('2026-12-07T08:00:00Z');
  openReview.mockResolvedValue(true);
  renderPage();

  expect(screen.getByRole('status')).toHaveTextContent('Đã mua, chờ bạn duyệt.');
  expect(screen.getByRole('status')).toHaveTextContent('Nhân viên học được sau khi bạn duyệt');
  expect(screen.getByRole('link', { name: 'Xem và sửa nội dung' })).toHaveAttribute('href', '/enterprise/rnd/courses?course=M1-I');
  expect(screen.queryByRole('button', { name: 'Mở ngay cho nhân viên' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt, dùng bản chuẩn' }));
  await waitFor(() => expect(openReview).toHaveBeenCalledWith('course-1'));
});
