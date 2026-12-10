import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../api-client';
import type { CampaignDetail, CampaignForm, EligibilityPreview, FormOptions, MyTask, TaskDetail } from '../../../post-assessment.service';
import { resetMockDb } from '../../mock-store';
import { mockAdapter } from '../mock-adapter';

beforeAll(() => {
  apiClient.defaults.adapter = mockAdapter;
});

beforeEach(() => {
  localStorage.clear();
  resetMockDb();
  vi.stubGlobal('location', { pathname: '/login', search: '', href: '' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const asUser = (accountId: 'mock-owner' | 'mock-manager' | 'mock-employee') => localStorage.setItem('accessToken', `mock-token:${accountId}`);

async function call<T>(method: 'get' | 'put' | 'post', url: string, payload?: unknown): Promise<T> {
  const response = await apiClient.request({ method, url, data: payload });
  return response.data.data as T;
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    const response = (error as { response: { status: number; data: { errors?: { message: string }[] } } }).response;
    return { status: response.status, codes: (response.data.errors ?? []).map((e) => e.message) };
  }
  throw new Error('Expected the request to fail');
}

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const plus = (days: number) => {
  const date = new Date(`${today()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

async function form(patch: Partial<CampaignForm> = {}): Promise<CampaignForm> {
  const options = await call<FormOptions>('get', '/post-assessments/campaigns/form-options');
  const competency = options.domains[1]!.competencies[0]!;
  return {
    name: 'Áp dụng sau học quý I',
    objective: 'Nhân viên dùng được dữ liệu khách hàng trong công việc hằng ngày.',
    courseCodes: ['M2-F', 'M6-I'],
    completedFrom: null,
    departmentIds: ['dep-kd'],
    startDate: today(),
    assignDueDate: plus(7),
    submitDueDate: plus(21),
    reviewDueDate: plus(30),
    passPercent: 70,
    criteria: [{ competencyId: competency.id, targetLevel: 1, rubric: { levels: [{ level: 1, description: 'Tự tìm được dữ liệu cần dùng' }], guidance: null } }],
    ...patch,
  };
}

describe('Đánh giá sau học (mock, G1)', () => {
  it('lists the 18 courses with what the company owns and counts who each department would cover', async () => {
    asUser('mock-owner');
    const options = await call<FormOptions>('get', '/post-assessments/campaigns/form-options');
    expect(options.courses).toHaveLength(18);
    expect(options.courses.every((c) => /^M\d-[FIA]$/.test(c.code))).toBe(true);
    expect(options.courses.filter((c) => c.tier === 1).every((c) => c.owned)).toBe(true);
    expect(options.domains).toHaveLength(6);

    const preview = await call<EligibilityPreview>('post', '/post-assessments/campaigns/eligibility-preview', {
      courseCodes: ['M2-F', 'M6-I'], departmentIds: ['dep-kd'],
    });
    const sales = preview.departments.find((d) => d.departmentId === 'dep-kd')!;
    // the head of Kinh doanh (manager@) is never in their own department's task: they go to "Các trưởng phòng"
    expect(sales.eligibleCount).toBeGreaterThanOrEqual(1);
    expect(preview.managersEligibleCount).toBe(1);
    expect(preview.totalEligible).toBe(sales.eligibleCount + 1);
  });

  it('opens a campaign: one task per department for its head, "Các trưởng phòng" for the owner', async () => {
    asUser('mock-owner');
    const draft = await call<CampaignDetail>('post', '/post-assessments/campaigns', await form());
    expect(draft.status).toBe('DRAFT');
    expect(draft.tasks).toHaveLength(0);

    const opened = await call<CampaignDetail>('post', `/post-assessments/campaigns/${draft.id}/open`);
    expect(opened.status).toBe('OPEN');
    expect(opened.tasks.map((t) => t.kind).sort()).toEqual(['DEPARTMENT', 'MANAGERS']);
    const sales = opened.tasks.find((t) => t.kind === 'DEPARTMENT')!;
    expect(sales.handler).toMatchObject({ kind: 'MANAGER', employeeId: 'emp-02' });
    expect(opened.tasks.find((t) => t.kind === 'MANAGERS')!.handler.kind).toBe('OWNER');

    // the head sees their department's task, not the owner's
    asUser('mock-manager');
    const mine = await call<MyTask[]>('get', '/post-assessments/tasks/mine');
    expect(mine.map((t) => t.task.id)).toEqual([sales.id]);
    const task = await call<TaskDetail>('get', `/post-assessments/tasks/${sales.id}`);
    expect(task.canManage).toBe(true);
    expect(task.eligible.map((p) => p.employeeId)).not.toContain('emp-02');
    const managers = opened.tasks.find((t) => t.kind === 'MANAGERS')!;
    expect(await failure(call('get', `/post-assessments/tasks/${managers.id}`))).toMatchObject({ status: 404 });
    expect(await failure(call('get', '/post-assessments/campaigns/form-options'))).toMatchObject({ status: 403 });
  });

  it('refuses a draft the server would refuse: dates out of order, a course not bought, a criterion twice', async () => {
    asUser('mock-owner');
    const options = await call<FormOptions>('get', '/post-assessments/campaigns/form-options');
    const notOwned = options.courses.find((c) => !c.owned);

    expect(await failure(call('post', '/post-assessments/campaigns', await form({ submitDueDate: plus(3) }))))
      .toMatchObject({ status: 400, codes: ['CAMPAIGN_DATES_INVALID'] });
    if (notOwned) {
      expect(await failure(call('post', '/post-assessments/campaigns', await form({ courseCodes: [notOwned.code] }))))
        .toMatchObject({ status: 400, codes: ['COURSE_NOT_OWNED'] });
    }
    const base = await form();
    expect(await failure(call('post', '/post-assessments/campaigns', { ...base, criteria: [base.criteria[0], base.criteria[0]] })))
      .toMatchObject({ status: 400, codes: ['CRITERION_DUPLICATE'] });
  });

  it('locks what was promised once opened; deadlines only move later; a cancel needs a reason', async () => {
    asUser('mock-owner');
    const values = await form();
    const draft = await call<CampaignDetail>('post', '/post-assessments/campaigns', values);
    await call('post', `/post-assessments/campaigns/${draft.id}/open`);

    expect(await failure(call('put', `/post-assessments/campaigns/${draft.id}`, { ...values, passPercent: 60 })))
      .toMatchObject({ status: 409, codes: ['CAMPAIGN_FIELD_LOCKED'] });
    expect(await failure(call('put', `/post-assessments/campaigns/${draft.id}`, { ...values, assignDueDate: plus(5) })))
      .toMatchObject({ status: 400, codes: ['CAMPAIGN_DATES_INVALID'] });
    const renamed = await call<CampaignDetail>('put', `/post-assessments/campaigns/${draft.id}`, { ...values, name: 'Đợt đã đổi tên', reviewDueDate: plus(40) });
    expect(renamed.name).toBe('Đợt đã đổi tên');

    expect(await failure(call('post', `/post-assessments/campaigns/${draft.id}/cancel`, { reason: 'ngắn' }))).toMatchObject({ status: 400 });
    const cancelled = await call<CampaignDetail>('post', `/post-assessments/campaigns/${draft.id}/cancel`, { reason: 'Đổi kế hoạch đào tạo quý' });
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.tasks.every((t) => t.status === 'CANCELLED')).toBe(true);

    asUser('mock-manager');
    expect(await call<MyTask[]>('get', '/post-assessments/tasks/mine')).toEqual([]);
  });

  it('lets the owner take a department over and hand it back to its head', async () => {
    asUser('mock-owner');
    const draft = await call<CampaignDetail>('post', '/post-assessments/campaigns', await form());
    const opened = await call<CampaignDetail>('post', `/post-assessments/campaigns/${draft.id}/open`);
    const sales = opened.tasks.find((t) => t.kind === 'DEPARTMENT')!;

    const taken = await call<CampaignDetail>('put', `/post-assessments/campaigns/${draft.id}/tasks/${sales.id}/handler`, { byOwner: true });
    expect(taken.tasks.find((t) => t.id === sales.id)!.handler.kind).toBe('OWNER');
    asUser('mock-manager');
    expect(await call<MyTask[]>('get', '/post-assessments/tasks/mine')).toEqual([]);

    asUser('mock-owner');
    const back = await call<CampaignDetail>('put', `/post-assessments/campaigns/${draft.id}/tasks/${sales.id}/handler`, { byOwner: false });
    expect(back.tasks.find((t) => t.id === sales.id)!.handler).toMatchObject({ kind: 'MANAGER', employeeId: 'emp-02' });
  });

  it('keeps the screens away from an employee', async () => {
    asUser('mock-employee');
    expect(await failure(call('get', '/post-assessments/campaigns'))).toMatchObject({ status: 403 });
    expect(await failure(call('get', '/post-assessments/tasks/mine'))).toMatchObject({ status: 403 });
  });
});
