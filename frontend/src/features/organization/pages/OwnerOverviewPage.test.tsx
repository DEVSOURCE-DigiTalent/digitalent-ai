import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { CourseProgress, CourseProgressCourse, LearningActivity } from '@/services/analytics.service';
import type { CourseListItem } from '@/services/assignment.service';
import type { CapabilityProgress, CapabilityProgressEmployee, CapabilityProgressEmployeeDomain } from '@/services/intelligence.service';
import { courseWheel, todoItems, whenText } from '../lib/owner-overview';
import { OwnerOverviewPage } from './OwnerOverviewPage';

const d = (number: number, required: number, now: number | null, atSurvey = now): CapabilityProgressEmployeeDomain =>
  ({ categoryId: `c${number}`, number, name: `Lĩnh vực ${number}`, required, atSurvey, now });
const person = (id: string, name: string, positionId: string | null, positionName: string | null, extra: Partial<CapabilityProgressEmployee>): CapabilityProgressEmployee => ({
  employeeId: id, name, departmentName: 'Kế toán', positionName, departmentId: 'kt', positionId,
  assessed: true, gapsAtSurvey: 0, gapsNow: 0, levelsGained: 0, domains: [], ...extra,
});

// An meets everything (went up once), Bình is 2 levels short in data (now Basic, needs Advanced), Chi has no survey and no position.
const progress = {
  surveyedAt: '2026-11-03T10:00:00Z', employees: 3, assessed: 2,
  totals: { gapsAtSurvey: 3, gapsNow: 2, peopleBelowAtSurvey: 2, peopleBelowNow: 1, peopleMet: 1 },
  domains: [{ categoryId: 'c1', number: 1, name: 'Lĩnh vực 1', required: null, atSurvey: null, now: null, assessed: 2, belowAtSurvey: 2, belowNow: 1 }],
  positions: [],
  people: [
    person('an', 'Trần Minh An', 'acc', 'Kế toán viên', { gapsAtSurvey: 1, levelsGained: 1, domains: [d(1, 2, 2, 1)] }),
    person('binh', 'Lê Bình', 'acc', 'Kế toán viên', { gapsAtSurvey: 2, gapsNow: 2, domains: [d(1, 3, 1)] }),
    person('chi', 'Lê Chi', null, null, { assessed: false, domains: [d(1, 2, null)] }),
  ],
} as CapabilityProgress;

const course = (code: string, domain: number, level: number, extra: Partial<CourseListItem> = {}) =>
  ({ id: `id-${code}`, code, title: `Khóa ${code}`, categoryName: `${domain}. Lĩnh vực`, level, ...extra }) as CourseListItem;
// domain 1: Basic (free), Intermediate bought, Advanced not bought; domain 2: Basic only
const catalog = { items: [course('M1-F', 1, 1), course('M1-I', 1, 2, { isPurchased: true }), course('M1-A', 1, 3, { price: 699000 }), course('M2-F', 2, 1)], totalItems: 4 };

const activity: LearningActivity = {
  employees: 3, learners: 2, inProgress: 3, completed: 5, completedLast30Days: 2,
  weeks: [{ weekStart: '2026-11-09', started: 2, completed: 1 }, { weekStart: '2026-11-16', started: 1, completed: 0 }],
  recent: [{ employeeId: 'an', employeeName: 'Trần Minh An', courseTitle: 'Chiến lược tìm kiếm', domainNumber: 1, level: 2, completedAt: new Date().toISOString() }],
};

vi.mock('@/hooks/use-organization', () => ({
  useOrganizationOverview: () => ({ data: { name: 'Công ty Sao Mai', members: { active: 3, pending: 2, inactive: 0 } }, isLoading: false, isError: false }),
}));
const useCapabilityProgress = vi.fn(() => ({ data: progress, isLoading: false, isError: false }));
vi.mock('@/hooks/use-skill-gaps', () => ({ useCapabilityProgress: () => useCapabilityProgress() }));
vi.mock('@/hooks/use-assignments', () => ({ useCourseCatalog: () => ({ data: catalog, isLoading: false, isError: false }) }));
// An and Bình (accountants) passed data Basic and learn Intermediate (60% / 20%, Bình has not opened it for 20 days);
// Advanced is not bought; nobody's position requires communication Basic.
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const progressCourse = (code: string, domainNumber: number, level: number, extra: Partial<CourseProgressCourse>): CourseProgressCourse => ({
  courseId: `id-${code}`, code, title: `Khóa ${code}`, domainNumber, level, owned: true,
  required: 0, completed: 0, review: 0, learning: 0, notStarted: 0, learningProgress: 0, beyond: 0, ...extra,
});
const learner = (employeeId: string, name: string, courseCode: string, stage: CourseProgress['learners'][number]['stage'], progressPercent: number, lastActivityAt: string | null): CourseProgress['learners'][number] =>
  ({ employeeId, name, positionId: 'acc', positionName: 'Kế toán viên', courseCode, stage, progressPercent, required: true, lastActivityAt });
const courseProgress: CourseProgress = {
  employees: 3,
  courses: [
    progressCourse('M1-F', 1, 1, { required: 2, completed: 2 }),
    progressCourse('M1-I', 1, 2, { required: 2, learning: 2, learningProgress: 40 }),
    progressCourse('M1-A', 1, 3, { owned: false, required: 1, notStarted: 1 }),
    progressCourse('M2-F', 2, 1, {}),
  ],
  learners: [
    learner('an', 'Trần Minh An', 'M1-F', 'COMPLETED', 100, daysAgo(12)),
    learner('an', 'Trần Minh An', 'M1-I', 'LEARNING', 60, daysAgo(0)),
    learner('binh', 'Lê Bình', 'M1-F', 'COMPLETED', 100, daysAgo(40)),
    learner('binh', 'Lê Bình', 'M1-I', 'LEARNING', 20, daysAgo(20.5)),
  ],
};

const useCourseProgress = vi.fn(() => ({ data: courseProgress, isLoading: false, isError: false }));
vi.mock('@/hooks/use-analytics', () => ({
  useLearningActivity: () => ({ data: activity, isLoading: false, isError: false }),
  useCourseProgress: () => useCourseProgress(),
}));
vi.mock('../components/SendAnnouncementModal', () => ({ SendAnnouncementModal: () => null }));

const renderPage = () => render(<MemoryRouter><OwnerOverviewPage /></MemoryRouter>);
afterEach(cleanup);

describe('owner overview helpers', () => {
  it('owns Basic courses and bought ones; lists only what can be acted on', () => {
    const wheel = courseWheel(catalog.items);
    expect(wheel.map((c) => [c.code, c.owned])).toEqual([['M1-F', true], ['M1-I', true], ['M1-A', false], ['M2-F', true]]);
    // Bình needs Advanced in data, not bought: the cart opens with it
    expect(todoItems({ pendingInvites: 2, people: progress.people, courses: wheel })).toEqual([
      { key: 'invites', count: 2, label: '2 lời mời chưa kích hoạt', to: '/enterprise/members?status=PENDING' },
      { key: 'positions', count: 1, label: '1 người chưa có vị trí', to: '/enterprise/members?position=none' },
      { key: 'courses', count: 1, label: '1 khóa cần mua cho người còn thiếu', to: '/enterprise/courses?selected=M1-A' },
    ]);
    expect(todoItems({ pendingInvites: 0, people: [progress.people[0]], courses: wheel })).toEqual([]);
  });

  it('a draft never stands for the published course of its cell', () => {
    const wheel = courseWheel([
      course('AI-OFFICE', 1, 3, { status: 'DRAFT', hasLicense: true }),
      course('M1-A', 1, 3, { status: 'PUBLISHED' }),
    ]);
    expect(wheel.map((c) => [c.code, c.owned])).toEqual([['M1-A', false]]);
  });

  it('says when in plain words', () => {
    const now = new Date(2026, 10, 20, 15);
    expect(whenText(new Date(2026, 10, 20, 8).toISOString(), now)).toBe('Hôm nay');
    expect(whenText(new Date(2026, 10, 19, 8).toISOString(), now)).toBe('Hôm qua');
    expect(whenText(new Date(2026, 10, 16, 8).toISOString(), now)).toBe('4 ngày trước');
    expect(whenText(new Date(2026, 9, 9, 8).toISOString(), now)).toBe('09/10');
  });
});

describe('OW-01 Tổng quan', () => {
  it('opens with what to act on, each a link', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Tổng quan' })).toBeInTheDocument();
    const todo = screen.getByRole('region', { name: 'Cần làm' });
    expect(within(todo).getByRole('link', { name: /2 lời mời chưa kích hoạt/ })).toHaveAttribute('href', '/enterprise/members?status=PENDING');
    expect(within(todo).getByRole('link', { name: /1 khóa cần mua cho người còn thiếu/ })).toHaveAttribute('href', '/enterprise/courses?selected=M1-A');
    // the old survey participation tabs are gone, and so is the cycle report button
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Báo cáo chu kỳ' })).toBeNull();
  });

  it('shows each domain as a tube: filled to the level now, the required level marked, the rest missing', () => {
    renderPage();
    expect(screen.queryByRole('region', { name: 'Đội ngũ' })).toBeNull();
    const card = screen.getByRole('region', { name: 'Khoảng trống theo lĩnh vực' });
    expect(card).toHaveTextContent('1 trong 2 người chưa đạt chuẩn');
    // An is at Intermediate (needs it), Bình at Basic (needs Advanced): 1.5 now on average, 2.5 required
    const tube = within(card).getByRole('listitem', { name: 'Dữ liệu: đã xác nhận 1,5 · cần đạt 2,5 · lúc khảo sát 1 · 1/2 người chưa đạt' });
    expect(tube).toHaveTextContent('thiếu 1');
    expect(within(card).getByRole('link', { name: 'Khoảng trống năng lực' })).toHaveAttribute('href', '/enterprise/skill-gap');
    expect(within(card).getAllByRole('row')[1]).toHaveTextContent('Dữ liệu1,512,51/2');
  });

  it('puts a road map of the courses where the course progress was; a course opens who is where', () => {
    renderPage();
    expect(screen.queryByRole('region', { name: 'Tiến độ học' })).toBeNull();
    const map = screen.getByRole('region', { name: 'Bản đồ khoảng trống' });
    // Bình (Basic passed) learns Intermediate, has not opened it for 20 days, and still has Advanced (not bought) after it
    expect(map).toHaveTextContent('1 người đang học để đạt chuẩn');
    expect(within(map).getByText('1 người bỏ dở, hơn 14 ngày chưa vào học')).toBeInTheDocument();
    expect(map).toHaveTextContent('Khóa đông nhất: Dữ liệu · Trung cấp · 1 người cần học');
    // one position only: nothing to pick
    expect(within(map).queryByRole('combobox', { name: 'Vị trí' })).toBeNull();
    const road = within(map).getByRole('group', { name: 'Dữ liệu' });
    const intermediate = within(road).getByRole('button', { name: 'Dữ liệu · Trung cấp: 1 người cần học, 1 đang học' });
    const advanced = within(road).getByRole('button', { name: 'Dữ liệu · Nâng cao: 1 người cần, chưa mua khóa' });
    expect(within(road).getByRole('link', { name: 'Mua khóa Dữ liệu · Nâng cao' })).toHaveAttribute('href', '/enterprise/courses/id-M1-A');
    // nobody has Basic left: nothing to open there
    expect(within(road).queryByRole('button', { name: /Cơ bản/ })).toBeNull();

    fireEvent.click(intermediate);
    expect(intermediate).toHaveAttribute('aria-expanded', 'true');
    const detail = within(map).getByRole('region', { name: 'Dữ liệu · Trung cấp' });
    expect(within(within(detail).getByRole('region', { name: 'Đang học' })).getAllByRole('link').map((link) => link.textContent))
      .toEqual(['LBLê BìnhKế toán viên20%20 ngày chưa vào']);
    expect(within(detail).getByRole('link', { name: /Mở khóa học/ })).toHaveAttribute('href', '/enterprise/courses/id-M1-I');
    // a course not bought lists who waits for it and leads to buying it
    fireEvent.click(advanced);
    const buy = within(map).getByRole('region', { name: 'Dữ liệu · Nâng cao' });
    expect(within(buy).getByRole('region', { name: 'Chưa mua khóa' })).toHaveTextContent('Lê Bình');
    expect(within(buy).getByRole('link', { name: /Mua khóa này/ })).toHaveAttribute('href', '/enterprise/courses/id-M1-A');
    // the same numbers as a table for screen readers
    expect(within(map).getAllByRole('row')[1]).toHaveTextContent('Dữ liệu011 (chưa mua)11/2');
  });

  it('narrows the road map to one position', () => {
    // Dũng sells: passed data Basic and learns Intermediate (80%)
    const dung = person('dung', 'Phạm Dũng', 'sales', 'Nhân viên kinh doanh', { gapsAtSurvey: 1, gapsNow: 1, domains: [d(1, 3, 2)] });
    useCapabilityProgress.mockImplementation(() => ({ data: { ...progress, people: [...progress.people, dung] }, isLoading: false, isError: false }));
    useCourseProgress.mockImplementation(() => ({
      data: {
        ...courseProgress,
        learners: [...courseProgress.learners,
          { ...learner('dung', 'Phạm Dũng', 'M1-F', 'COMPLETED', 100, daysAgo(9)), positionId: 'sales', positionName: 'Nhân viên kinh doanh' },
          { ...learner('dung', 'Phạm Dũng', 'M1-I', 'LEARNING', 80, daysAgo(1)), positionId: 'sales', positionName: 'Nhân viên kinh doanh' }],
      },
      isLoading: false, isError: false,
    }));
    try {
      renderPage();
      const map = screen.getByRole('region', { name: 'Bản đồ khoảng trống' });
      expect(map).toHaveTextContent('2 người đang học để đạt chuẩn');
      fireEvent.click(within(map).getByRole('combobox', { name: 'Vị trí' }));
      fireEvent.click(screen.getByRole('option', { name: 'Nhân viên kinh doanh · 1 người' }));
      expect(map).toHaveTextContent('1 người đang học để đạt chuẩn');
      expect(within(map).queryByText(/bỏ dở/)).toBeNull();
      fireEvent.click(within(map).getByRole('button', { name: 'Dữ liệu · Trung cấp: 1 người cần học, 1 đang học' }));
      expect(within(within(map).getByRole('region', { name: 'Đang học' })).getAllByRole('link').map((link) => link.textContent))
        .toEqual(['PDPhạm DũngNhân viên kinh doanh80%']);
    } finally {
      useCapabilityProgress.mockImplementation(() => ({ data: progress, isLoading: false, isError: false }));
      useCourseProgress.mockImplementation(() => ({ data: courseProgress, isLoading: false, isError: false }));
    }
  });

  it('draws the company courses as a small wheel: owned out of all, one segment per course', () => {
    renderPage();
    const courses = screen.getByRole('region', { name: 'Khóa học của công ty' });
    expect(within(courses).getByRole('img', { name: '3/4 khóa học đã có' })).toBeInTheDocument();
    expect(within(courses).getAllByRole('link').filter((el) => el.tagName === 'path')).toHaveLength(4);
    expect(within(courses).getByRole('link', { name: 'Khóa M1-A: Dữ liệu · Nâng cao · Chưa mua' })).toBeInTheDocument();
    // an owned course says how many of the people who must learn it are done
    expect(within(courses).getByRole('link', { name: 'Khóa M1-F: Dữ liệu · Cơ bản · 2/2 người học xong' })).toBeInTheDocument();
    expect(within(courses).getByRole('link', { name: 'Khóa M2-F: Giao tiếp · Cơ bản · Đã có' })).toBeInTheDocument();
    expect(courses).toHaveTextContent('Còn 1 khóa chưa mua');
  });

  it('says whether people learn: learners, courses finished, weeks, latest completions', () => {
    renderPage();
    const rhythm = screen.getByRole('region', { name: 'Nhịp học' });
    expect(rhythm).toHaveTextContent('2người đang học');
    expect(rhythm).toHaveTextContent('5khóa đã học xong');
    expect(within(rhythm).getByText('+2 trong 30 ngày')).toBeInTheDocument();
    // a table for screen readers, one row per week
    expect(within(rhythm).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual(['09/1121', '16/1110']);
    const recent = screen.getByRole('region', { name: 'Vừa học xong' });
    expect(within(recent).getByRole('link', { name: /Trần Minh An/ })).toHaveTextContent('Trần Minh AnChiến lược tìm kiếmTrung cấpHôm nay');
  });
});
