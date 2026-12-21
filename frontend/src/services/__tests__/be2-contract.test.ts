import { afterEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../api-client';
import { organizationService } from '../organization.service';
import { assignmentService } from '../assignment.service';
import { analyticsService } from '../analytics.service';
import { learningService } from '../learning.service';

function response<T>(data: T) {
  return { data: { success: true, message: 'OK', errors: [], data } };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('BE2 wire contracts', () => {
  it('sends organization settings inside the BE2 settings dictionary', async () => {
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue(response({ success: true }));
    await organizationService.updateSettings({
      name: 'Tên chỉ đọc', industry: 'Giáo dục', size: '50',
      timezone: 'Asia/Ho_Chi_Minh', defaultAssignmentDays: 14,
    });
    expect(put.mock.calls[0][0]).toBe('/organization/settings');
    expect(put.mock.calls[0][1]).toEqual({ settings: {
      industry: 'Giáo dục', size: '50', timezone: 'Asia/Ho_Chi_Minh', defaultAssignmentDays: '14',
    } });
  });

  it('loads Manager assignment detail through the new BE2 detail endpoint', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue(response({ id: 'assignment-2', courseTitle: 'An toàn dữ liệu', status: 'ACTIVE' }));
    const assignment = await assignmentService.getById('assignment-2');
    expect(assignment.courseTitle).toBe('An toàn dữ liệu');
    expect(assignment.status).toBe('ACTIVE');
    expect(get.mock.calls.map((call) => call[0])).toEqual(['/course-assignments/assignment-2']);
  });

  it('reads the review action status returned by BE2', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(response({ status: 'ACCEPTED' }));
    const accepted = await analyticsService.acceptReview({ employeeId: 'employee-1', courseId: 'course-1' });
    expect(post.mock.calls[0][0]).toBe('/intelligence/recommendation-reviews/accept');
    expect(accepted.data.data?.status).toBe('ACCEPTED');
  });

  it('updates internal course metadata using PUT instead of creating another course', async () => {
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue(response({ id: 'course-1', title: 'Quy trình mới' }));
    const post = vi.spyOn(apiClient, 'post');
    await learningService.updateInternalCourse('course-1', {
      title: 'Quy trình mới', description: 'Mô tả', category: 'Nội bộ', durationMinutes: 30, status: 'DRAFT',
    });
    expect(put.mock.calls[0][0]).toBe('/internal-courses/course-1');
    expect(put.mock.calls[0][1]).toMatchObject({ title: 'Quy trình mới', durationMinutes: 30 });
    expect(post).not.toHaveBeenCalled();
  });
});
