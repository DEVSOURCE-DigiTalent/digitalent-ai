import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { pulseService, type PulseCourseDetail, type PulseFinalStatus, type PulseSlotStatus } from '@/services/pulse.service';
import { PulseCoursePage } from '../pages/PulseCoursePage';

/** Every module passed: the server still answers nextAction FINAL after the final was sent. */
const detail = (finalStatus: PulseFinalStatus, slotStatus: PulseSlotStatus) => ({
  course: {
    courseId: 'course-1', title: 'Tìm kiếm và lưu trữ thông tin cơ bản', tier: 1, preStatus: 'NOT_NEEDED',
    finalStatus, slotStatus, approved: false, approvedVia: null, contentSwitchAt: null,
    reviewPendingSince: null, progressPercent: 100,
  },
  domain: { name: 'Khai thác dữ liệu và thông tin' },
  modules: [{ moduleId: 'm1', index: 0, title: 'Mô-đun một', passed: true, unlocked: true }],
  finalCriteria: [],
  finalAssignment: null,
  nextAction: 'FINAL',
  nextModuleId: null,
  skipTest: null,
  enterpriseContent: null,
}) as unknown as PulseCourseDetail;

function show(finalStatus: PulseFinalStatus, slotStatus: PulseSlotStatus) {
  vi.spyOn(pulseService, 'getCourse').mockResolvedValue({
    data: { success: true, message: 'OK', data: detail(finalStatus, slotStatus) },
  } as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/enterprise/me/courses/course-1']}>
        <Routes><Route path="/enterprise/me/courses/:courseId" element={<PulseCoursePage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PulseCoursePage after the final was sent', () => {
  beforeEach(() => vi.restoreAllMocks());

  it.each([
    ['PENDING', 'IN_REVIEW', /đã nộp và đang chờ chấm/],
    ['RETRY_WAIT', 'RETRY_WAIT', /Lần nộp đầu chưa đạt/],
    ['FLAGGED', 'NEEDS_SUPPORT', /sắp xếp hỗ trợ/],
    ['DEADLINE_MISSED', 'NEEDS_SUPPORT', /sắp xếp hỗ trợ/],
  ] as const)('says where a %s final stands instead of asking to take it', async (finalStatus, slot, message) => {
    show(finalStatus, slot);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText('Làm bài đánh giá cuối khóa ngay')).toBeNull();
    expect(screen.queryByText('Đã sẵn sàng làm bài đánh giá cuối khóa')).toBeNull();
    expect(screen.queryByText('Chưa mở bài đánh giá')).toBeNull();
  });

  it('still offers the final when it is ready or open again', async () => {
    show('RETRY_READY', 'FINAL_READY');

    expect(await screen.findByText('Làm bài đánh giá cuối khóa ngay')).toBeInTheDocument();
  });
});
