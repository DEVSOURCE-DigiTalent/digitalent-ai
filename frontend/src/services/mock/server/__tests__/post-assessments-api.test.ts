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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const asUser = (accountId: 'mock-owner' | 'mock-manager' | 'mock-employee') => localStorage.setItem('accessToken', `mock-token:${accountId}`);

async function call<T>(method: 'get' | 'put' | 'post' | 'delete', url: string, payload?: unknown): Promise<T> {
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

  it('keeps an opened campaign complete: an objective, a department, and nobody joining after the assign due date', async () => {
    asUser('mock-owner');
    const values = await form();
    const draft = await call<CampaignDetail>('post', '/post-assessments/campaigns', values);
    await call('post', `/post-assessments/campaigns/${draft.id}/open`);
    const url = `/post-assessments/campaigns/${draft.id}`;

    expect(await failure(call('put', url, { ...values, objective: ' ' }))).toMatchObject({ status: 400, codes: ['CAMPAIGN_INCOMPLETE'] });
    expect(await failure(call('put', url, { ...values, departmentIds: [] }))).toMatchObject({ status: 400, codes: ['CAMPAIGN_INCOMPLETE'] });

    // two weeks later the assign due date is behind: a department joins only once it moves ahead again
    const joined = { ...values, departmentIds: ['dep-kd', 'dep-mkt'] };
    const later = { assignDueDate: plus(20), submitDueDate: plus(25) };
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 14 * 86_400_000 });
    expect(await failure(call('put', url, joined))).toMatchObject({ status: 400, codes: ['CAMPAIGN_DATES_INVALID'] });
    const moved = await call<CampaignDetail>('put', url, { ...joined, ...later });
    expect(moved.tasks.filter((t) => t.kind === 'DEPARTMENT').map((t) => t.departmentId).sort()).toEqual(['dep-kd', 'dep-mkt']);
  });

  it('archives a department only when no running campaign needs it, and checks the departments again at opening', async () => {
    asUser('mock-owner');
    const { id } = await call<{ id: string }>('post', '/departments', { name: 'Kho vận', code: 'KHO' });
    const running = await call<CampaignDetail>('post', '/post-assessments/campaigns', await form({ departmentIds: ['dep-kd', id] }));
    const waiting = await call<CampaignDetail>('post', '/post-assessments/campaigns', await form({ name: 'Đợt sau', departmentIds: ['dep-kd', id] }));
    await call('post', `/post-assessments/campaigns/${running.id}/open`);
    expect(await failure(call('delete', `/departments/${id}`))).toMatchObject({ status: 409, codes: ['DEPARTMENT_IN_ASSESSMENT'] });

    await call('post', `/post-assessments/campaigns/${running.id}/cancel`, { reason: 'Đổi kế hoạch đào tạo quý' });
    await call('delete', `/departments/${id}`);
    expect(await failure(call('post', `/post-assessments/campaigns/${waiting.id}/open`))).toMatchObject({ status: 400, codes: ['DEPARTMENT_INVALID'] });
  });

  it('never lets two campaigns in use share a name, whatever the case or the spaces', async () => {
    asUser('mock-owner');
    const first = await call<CampaignDetail>('post', '/post-assessments/campaigns', await form());
    expect(await failure(call('post', '/post-assessments/campaigns', await form({ name: ' ÁP DỤNG  sau học quý i ' }))))
      .toMatchObject({ status: 409, codes: ['CAMPAIGN_NAME_TAKEN'] });
    const second = await call<CampaignDetail>('post', '/post-assessments/campaigns', await form({ name: 'Đợt khác' }));
    expect(await failure(call('put', `/post-assessments/campaigns/${second.id}`, await form()))).toMatchObject({ status: 409, codes: ['CAMPAIGN_NAME_TAKEN'] });
    await call('post', `/post-assessments/campaigns/${first.id}/archive`);
    expect((await call<CampaignDetail>('put', `/post-assessments/campaigns/${second.id}`, await form())).name).toBe(first.name);
  });

  it('refuses a save based on an old version of the campaign', async () => {
    asUser('mock-owner');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const draft = await call<CampaignDetail>('post', '/post-assessments/campaigns', await form());
    const url = `/post-assessments/campaigns/${draft.id}`;
    vi.setSystemTime(Date.now() + 1000);
    await call('put', url, { ...(await form({ objective: 'Sửa ở tab thứ nhất' })), expectedUpdatedAt: draft.updatedAt });
    expect(await failure(call('put', url, { ...(await form({ objective: 'Sửa ở tab thứ hai' })), expectedUpdatedAt: draft.updatedAt })))
      .toMatchObject({ status: 409, codes: ['CAMPAIGN_CHANGED'] });
    expect((await call<CampaignDetail>('get', url)).objective).toBe('Sửa ở tab thứ nhất');
  });

  it('answers each state with what it cannot do, and never reads a missing byOwner as "back to the head"', async () => {
    asUser('mock-owner');
    const draft = await call<CampaignDetail>('post', '/post-assessments/campaigns', await form());
    const url = `/post-assessments/campaigns/${draft.id}`;
    const reason = { reason: 'Đổi kế hoạch đào tạo quý' };
    expect(await failure(call('post', `${url}/cancel`, reason))).toMatchObject({ status: 409, codes: ['CAMPAIGN_NOT_OPEN'] });
    const opened = await call<CampaignDetail>('post', `${url}/open`);
    const task = opened.tasks.find((t) => t.kind === 'DEPARTMENT')!;
    expect(await failure(call('put', `${url}/tasks/${task.id}/handler`, {}))).toMatchObject({ status: 400 });
    expect(await failure(call('post', `${url}/open`))).toMatchObject({ status: 409, codes: ['CAMPAIGN_NOT_DRAFT'] });
    expect(await failure(call('post', `${url}/archive`))).toMatchObject({ status: 409, codes: ['CAMPAIGN_RUNNING'] });
    expect(await failure(call('post', `${url}/cancel`, { reason: '............' }))).toMatchObject({ status: 400 });
    await call('post', `${url}/cancel`, reason);
    expect(await failure(call('put', `${url}/tasks/${task.id}/handler`, { byOwner: true }))).toMatchObject({ status: 409, codes: ['CAMPAIGN_NOT_OPEN'] });
    await call('post', `${url}/archive`);
    expect(await failure(call('post', `${url}/archive`))).toMatchObject({ status: 409, codes: ['CAMPAIGN_ARCHIVED'] });
    expect(await failure(apiClient.get('/post-assessments/campaigns', { params: { status: 'RUNNING' } }))).toMatchObject({ status: 400 });
  });

  it('gives a department added back to its head, not to the owner who had taken it over', async () => {
    asUser('mock-owner');
    const values = await form({ departmentIds: ['dep-kd', 'dep-mkt'] });
    const draft = await call<CampaignDetail>('post', '/post-assessments/campaigns', values);
    const url = `/post-assessments/campaigns/${draft.id}`;
    const opened = await call<CampaignDetail>('post', `${url}/open`);
    const sales = opened.tasks.find((t) => t.departmentId === 'dep-kd')!;
    await call('put', `${url}/tasks/${sales.id}/handler`, { byOwner: true });
    await call('put', url, { ...values, departmentIds: ['dep-mkt'] });
    const back = await call<CampaignDetail>('put', url, values);
    expect(back.tasks.find((t) => t.departmentId === 'dep-kd')).toMatchObject({ handledByOwner: false, handler: { kind: 'MANAGER' } });
  });

  it('keeps the screens away from an employee', async () => {
    asUser('mock-employee');
    expect(await failure(call('get', '/post-assessments/campaigns'))).toMatchObject({ status: 403 });
    expect(await failure(call('get', '/post-assessments/tasks/mine'))).toMatchObject({ status: 403 });
  });
});
