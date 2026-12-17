import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import apiClient from '@/services/api-client';
import { ReportDesigner } from './ReportDesigner';
import { DocumentView } from './ReportDocumentView';
import { fromTemplate, TEMPLATES } from './report-definition';
import { buildDocument } from './report-document';
import { FRAME_MS, HANDOFF_MS, REVEAL_MS, WAVE_MS } from './report-motion';
import * as service from './report-studio.service';

const department = { id: 'dep-ops', code: 'OPS', name: 'Vận hành', status: 'ACTIVE' as const };
const scope = { departmentId: department.id, department: department.name, organization: 'DigiTalent', generatedAt: '2026-12-05T09:00:00Z' };
const activity = { employees: 24, learners: 17, inProgress: 27, completed: 49, completedLast30Days: 16, recent: [],
  weeks: [{ weekStart: '2026-11-30', started: 9, completed: 6 }] };

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Manager Report Studio', () => {
  it('generates only the selected sources and exports the preview snapshot', async () => {
    const request = vi.spyOn(service, 'loadSource').mockResolvedValue({ activity });
    const publish = vi.spyOn(service, 'exportReport').mockResolvedValue(undefined);
    const insight = vi.spyOn(service, 'requestInsight').mockResolvedValue('Xem lại nhu cầu học theo tuần.');
    const definition = fromTemplate(TEMPLATES[0]);
    definition.blocks = definition.blocks.filter((block) => block.type !== 'status');
    render(<ReportDesigner initial={definition} department={department} departments={[department]}
      organization="DigiTalent" allowedSources={['activity']} canExport canInsight
      onDepartment={vi.fn()} onExit={vi.fn()} onSave={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Excel' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Dựng báo cáo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ qua hiệu ứng' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Xem trước' })).toHaveAttribute('aria-pressed', 'true'));
    expect(await screen.findByText('24')).toBeVisible();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('activity', definition, department.id, expect.any(AbortSignal));
    fireEvent.click(screen.getByRole('button', { name: 'Excel' }));
    await waitFor(() => expect(publish).toHaveBeenCalledWith(expect.objectContaining({
      departmentId: department.id, sections: expect.arrayContaining([
        expect.objectContaining({ type: 'kpi', rows: expect.arrayContaining([['Nhân viên đang hoạt động', 24]]) }),
        expect.objectContaining({ type: 'trend', rows: [['2026-11-30', 9, 6]] }),
      ]),
    }), 'xlsx', expect.any(AbortSignal)));
    fireEvent.click(await screen.findByRole('button', { name: 'Gợi ý AI' }));
    expect(await screen.findByText('Xem lại nhu cầu học theo tuần.')).toBeVisible();
    expect(insight).toHaveBeenCalledWith(department.id, {
      employees: 24, learners: 17, inProgress: 27, completedLast30Days: 16, weeksInView: 1, startedInView: 9, finishedInView: 6,
    }, expect.any(AbortSignal));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào báo cáo' }));
    expect(screen.getByRole('heading', { name: 'Nhận xét có hỗ trợ AI' })).toBeVisible();
  });

  it('plays the blueprint and individual sections after an immediate response, then shows the finished preview', async () => {
    vi.useFakeTimers();
    const request = vi.spyOn(service, 'loadSource').mockResolvedValue({ activity });
    const definition = fromTemplate(TEMPLATES[0]);
    definition.blocks = definition.blocks.filter((block) => block.type !== 'status');
    const { container } = render(<ReportDesigner initial={definition} department={department} departments={[department]}
      organization="DigiTalent" allowedSources={['activity']} canExport
      onDepartment={vi.fn()} onExit={vi.fn()} onSave={vi.fn()} />);

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Dựng báo cáo' })); });
    expect(screen.getByText('Đang vẽ khung trang')).toBeVisible();
    expect(container.querySelectorAll('[data-draft-block]')).toHaveLength(2);
    expect(container.querySelectorAll('.rs-draft-stroke animate[attributeName="stroke-dashoffset"]').length).toBeGreaterThan(10);
    const trendPens = [...container.querySelectorAll('[data-draft-block="trend"] [data-draft-pen]')].map((cursor) => {
      const motion = cursor.querySelector('animateMotion')!;
      return {
        role: cursor.getAttribute('data-draft-pen'),
        path: motion.getAttribute('path'),
        start: Number.parseFloat(motion.getAttribute('begin')!),
        duration: Number.parseFloat(motion.getAttribute('dur')!),
      };
    });
    const sharedMoment = Math.min(...trendPens.map(({ start }) => start)) + 1170;
    const working = trendPens.filter(({ start, duration }) => start < sharedMoment && sharedMoment < start + duration);
    expect(working.map(({ role }) => role)).toEqual(expect.arrayContaining(['Khung', 'Trục', 'Lưới', 'Bắt đầu', 'Hoàn thành']));
    expect(working.length).toBeGreaterThanOrEqual(8);
    expect(new Set(working.map(({ path }) => path)).size).toBe(working.length);

    expect(screen.getByRole('button', { name: 'Excel' })).toBeDisabled();

    act(() => { vi.advanceTimersByTime(FRAME_MS); });
    expect(container.querySelector('.rs-playback-viewport')).toHaveAttribute('data-phase', 'draw');
    fireEvent.click(screen.getByRole('button', { name: 'Tạm dừng' }));
    act(() => { vi.advanceTimersByTime(WAVE_MS + REVEAL_MS); });
    expect(container.querySelector('.rs-playback-viewport')).toHaveAttribute('data-phase', 'draw');

    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    act(() => { vi.advanceTimersByTime(WAVE_MS); });
    expect(screen.getByText('Đã dựng xong báo cáo')).toBeVisible();
    act(() => { vi.advanceTimersByTime(REVEAL_MS); });
    expect(screen.getByRole('button', { name: 'Xem trước' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Excel' })).toBeEnabled();
    expect(container.querySelector('.rs-drafting-svg')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Phát lại nét vẽ' }));
    expect(screen.getByText('Đang vẽ khung trang')).toBeVisible();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('keeps the stage in place as data gives way to the drawing and leaves time for the camera handoff', async () => {
    let deliver!: (data: { activity: typeof activity }) => void;
    vi.spyOn(service, 'loadSource').mockImplementation(() => new Promise((resolve) => { deliver = resolve; }));
    const definition = fromTemplate(TEMPLATES[0]);
    definition.blocks = definition.blocks.filter(({ type }) => type !== 'status');
    const { container } = render(<ReportDesigner initial={definition} department={department} departments={[department]}
      organization="DigiTalent" allowedSources={['activity']} canExport
      onDepartment={vi.fn()} onExit={vi.fn()} onSave={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Dựng báo cáo' }));
    const stage = container.querySelector('.rs-playback-viewport');
    expect(stage).toHaveAttribute('data-phase', 'loading');
    expect(screen.getByText('Tải dữ liệu').closest('li')).toHaveAttribute('aria-current', 'step');
    await act(async () => deliver({ activity }));

    expect(container.querySelector('.rs-playback-viewport')).toBe(stage);
    expect(stage).toHaveAttribute('data-phase', 'frame');
    expect(screen.getByText('Dựng khung').closest('li')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText(/Tiếp theo · Chỉ số đội ngũ/)).toBeVisible();
    const ink = stage?.querySelector('[data-draft-block="kpi"] animate[attributeName="stroke-dashoffset"]');
    expect(ink).toHaveAttribute('begin', `${FRAME_MS + HANDOFF_MS}ms`);
  });

  it('prevents a template with a restricted source from running', () => {
    const request = vi.spyOn(service, 'loadSource');
    render(<ReportDesigner initial={fromTemplate(TEMPLATES[2])} department={department} departments={[department]}
      organization="DigiTalent" allowedSources={['activity']} canExport={false}
      onDepartment={vi.fn()} onExit={vi.fn()} onSave={vi.fn()} />);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Dựng báo cáo' })).toBeDisabled();
    fireEvent.click(screen.getByRole('combobox', { name: 'Thêm khối' }));
    const choices = screen.getByRole('listbox', { name: 'Thêm khối' });
    expect(within(choices).getByRole('option', { name: 'Chỉ số đội ngũ' })).toBeVisible();
    expect(within(choices).queryByRole('option', { name: 'Tiến độ theo khóa học' })).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('reorders and changes the page layout directly on the draft canvas with undo', () => {
    render(<ReportDesigner initial={fromTemplate(TEMPLATES[0])} department={department} departments={[department]}
      organization="DigiTalent" allowedSources={['activity', 'courses']} canExport={false}
      onDepartment={vi.fn()} onExit={vi.fn()} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Thiết kế' }));
    const page = screen.getByRole('list', { name: 'Bố cục trang 1' });
    const kpiBar = within(page).getByRole('button', { name: 'Chỉ số đội ngũ' });
    const kpiGrip = within(page).getByRole('button', { name: 'Bố cục Chỉ số đội ngũ' });
    const trendCard = within(page).getByRole('button', { name: 'Nhịp độ học theo tuần' }).closest('li')!;
    const hitTest = Object.getOwnPropertyDescriptor(window.document, 'elementFromPoint');
    Object.defineProperty(window.document, 'elementFromPoint', { configurable: true, value: () => trendCard });
    try {
      for (const [type, clientY] of [['pointerdown', 0], ['pointermove', 20], ['pointerup', 20]] as const) {
        const event = new MouseEvent(type, { bubbles: true, button: 0, clientY });
        fireEvent(kpiBar, Object.assign(event, { pointerId: 1, pointerType: 'touch' }));
      }
    } finally {
      if (hitTest) Object.defineProperty(window.document, 'elementFromPoint', hitTest);
      else Reflect.deleteProperty(window.document, 'elementFromPoint');
    }
    expect(within(page).getAllByRole('listitem')[0]).toBe(trendCard);
    const trendBar = within(page).getByRole('button', { name: 'Nhịp độ học theo tuần' });
    fireEvent.click(trendBar);
    expect(trendBar).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(kpiGrip);
    let menu = screen.getByRole('dialog', { name: 'Bố cục khối' });
    fireEvent.click(within(menu).getByRole('button', { name: 'Nửa trang' }));
    expect(kpiGrip.closest('li')).toHaveAttribute('data-width', 'half');
    fireEvent.click(kpiGrip);
    menu = screen.getByRole('dialog', { name: 'Bố cục khối' });
    fireEvent.click(within(menu).getByRole('button', { name: 'Bắt đầu trang mới' }));
    expect(within(screen.getByRole('list', { name: 'Bố cục trang 2' })).getByText('Chỉ số đội ngũ')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }));
    expect(screen.queryByRole('list', { name: 'Bố cục trang 2' })).not.toBeInTheDocument();
    expect(within(page).getByText('Chỉ số đội ngũ')).toBeVisible();
  });

  it('rejects an older server response that does not confirm the selected department', async () => {
    const request = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: { success: true, data: { employees: 30, courses: [], learners: [] } },
    });
    const signal = new AbortController().signal;
    await expect(service.loadSource('courses', fromTemplate(TEMPLATES[1]), department.id, signal))
      .rejects.toThrow('Máy chủ chưa xác nhận phạm vi phòng ban');
    expect(request).toHaveBeenCalledWith(`/report-studio/departments/${department.id}/course-progress`, { signal });
  });

  it('displays the missing Gemini configuration returned in the API error message', async () => {
    vi.spyOn(service, 'loadSource').mockResolvedValue({ activity });
    vi.spyOn(service, 'requestInsight').mockRejectedValue({
      isAxiosError: true,
      response: { status: 400, data: { errors: [{ field: 'insight', message: 'REPORT_AI_NOT_CONFIGURED' }] } },
    });
    const definition = fromTemplate(TEMPLATES[0]);
    definition.blocks = definition.blocks.filter((block) => block.type !== 'status');
    const { container } = render(<ReportDesigner initial={definition} department={department} departments={[department]}
      organization="DigiTalent" allowedSources={['activity']} canExport canInsight
      onDepartment={vi.fn()} onExit={vi.fn()} onSave={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Dựng báo cáo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ qua hiệu ứng' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Gợi ý AI' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý AI' }));
    expect(await screen.findByText('Máy chủ chưa có khóa Gemini để tạo gợi ý.')).toBeVisible();
    const panel = screen.getByRole('region', { name: 'Điểm cần xem' });
    expect(within(panel).getByText('Tuần bắt đầu 30/11/2026')).toBeVisible();
    expect(within(panel).getByText('9')).toBeVisible();
    fireEvent.click(within(panel).getByRole('button', { name: 'Xem trên báo cáo' }));
    const week = container.querySelector('[data-kind="trend"] [data-insight-evidence]');
    expect(week).toHaveAttribute('aria-label', 'Tuần bắt đầu 2026-11-30');
    expect(week).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Thiết kế' }));
    expect(screen.queryByRole('region', { name: 'Điểm cần xem' })).not.toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Gợi ý AI' })));
    expect(screen.getByRole('button', { name: 'Xem trước' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: 'Điểm cần xem' })).toHaveFocus();
  });

  it('charts only selected course measures and prints all detail rows in an appendix', () => {
    const definition = fromTemplate(TEMPLATES[1]);
    const report = buildDocument(definition, {}, scope);
    const courses = {
      ...report.sections.find(({ type }) => type === 'courses')!,
      columns: ['Mã khóa', 'Chưa bắt đầu', 'Cần học', 'Hoàn thành'],
      rows: Array.from({ length: 13 }, (_, index) => [`KH-${index + 1}`, 2, 4, 1]),
    };
    report.sections = [courses];
    const { rerender } = render(<DocumentView report={report} />);
    const chart = screen.getByRole('figure', { name: 'Biểu đồ thanh ngang theo khóa học' });
    expect(within(chart).getAllByRole('img')).toHaveLength(12);
    expect(within(chart).getAllByRole('img')[0]).toHaveAccessibleName('KH-1. Hoàn thành 1, Chưa bắt đầu 2, Cần học 4');
    expect(within(chart).queryByText('Đang học')).toBeNull();
    expect(screen.queryByText('Phụ lục số liệu')).toBeNull();

    rerender(<DocumentView report={report} printing />);
    expect(screen.getByRole('heading', { name: 'Phụ lục số liệu' })).toBeVisible();
    expect(within(screen.getByRole('table', { name: courses.title })).getAllByRole('row')).toHaveLength(14);
    expect(screen.getByText('KH-13')).toBeVisible();
  });

  it('keeps a missing TT02 score distinct from a recorded zero in the chart', () => {
    const report = buildDocument(fromTemplate(TEMPLATES[2]), {}, scope);
    const domains = report.sections.find(({ type }) => type === 'competency')!;
    report.sections = [{ ...domains, rows: [['TT02_D1', 'An toàn', null, 0, 3, 1]] }];
    render(<DocumentView report={report} />);
    expect(screen.getByRole('img', { name: 'An toàn · Đầu vào · Chưa có dữ liệu' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'An toàn · Hiện tại · 0' })).toBeVisible();
  });

  it('excludes unavailable courses, uses the selected columns and preserves missing values', () => {
    const definition = fromTemplate(TEMPLATES[1]);
    definition.domain = 1;
    definition.courseColumns = ['learningProgress', 'title'];
    const course = { courseId: 'course', code: 'M1-F', title: 'Dữ liệu', domainNumber: 1, level: 1, owned: true,
      required: 5, completed: 2, review: 1, learning: 0, notStarted: 2, learningProgress: 0, beyond: 0 };
    const report = buildDocument(definition, { courses: { employees: 5, learners: [], courses: [
      course, { ...course, domainNumber: 2 }, { ...course, owned: false },
    ] } }, scope);
    expect(report.sections.find(({ type }) => type === 'status')?.rows).toEqual([
      ['Hoàn thành', 2], ['Chờ duyệt', 1], ['Đang học', 0], ['Chưa bắt đầu', 2],
    ]);
    expect(report.sections.find(({ type }) => type === 'courses')?.rows).toEqual([[null, 'Dữ liệu']]);
  });
});
