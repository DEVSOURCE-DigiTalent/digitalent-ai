import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../api-client';
import { coursePaymentService, type CoursePayment } from '../../../course-payment.service';
import { resetMockDb } from '../../mock-store';
import { mockAdapter } from '../mock-adapter';

beforeAll(() => {
  apiClient.defaults.adapter = mockAdapter;
});

beforeEach(() => {
  localStorage.clear();
  resetMockDb();
  vi.stubGlobal('location', { pathname: '/login', search: '', href: '' });
  localStorage.setItem('accessToken', 'mock-token:mock-owner');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function call<T>(method: 'get' | 'post', url: string, payload?: unknown): Promise<T> {
  const response = await apiClient.request({ method, url, data: payload });
  return response.data.data as T;
}

async function status(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return (error as { response: { status: number } }).response.status;
  }
  throw new Error('Expected the request to fail');
}

describe('mock course payments (a server without a payment gateway)', () => {
  it('pays at once, without a QR code, and opens the Advanced course with its Intermediate one', async () => {
    const payment = await call<CoursePayment>('post', '/course-payments', { courseIds: ['crs-A5-A'], buyerName: 'Nguyễn An' });

    expect(payment.status).toBe('PAID');
    expect(payment.provider).toBe('NONE');
    expect(payment.qrCode ?? null).toBeNull();
    expect(payment.lines.map((line) => [line.code, line.boughtWith])).toEqual([['M5-I', 'M5-A'], ['M5-A', null]]);
    expect(payment.amount).toBe(399000 + 699000);

    const courses = await call<{ items: { code: string; isPurchased: boolean }[] }>('get', '/courses');
    expect(courses.items.filter((c) => c.code.startsWith('A5-')).map((c) => [c.code, c.isPurchased]))
      .toEqual([['A5-F', false], ['A5-I', true], ['A5-A', true]]);

    expect((await call<CoursePayment>('get', `/course-payments/${payment.id}`)).status).toBe('PAID');
  });

  it('lists the payments newest first, with what was paid and how many are in each group', async () => {
    const first = await call<CoursePayment>('post', '/course-payments', { courseIds: ['crs-A5-I'] });
    const second = await call<CoursePayment>('post', '/course-payments', { courseIds: ['crs-A5-A'], buyerName: 'Nguyễn An' });

    const history = await coursePaymentService.history({ pageIndex: 1, pageSize: 10 });

    expect(history.items.map((item) => item.id)).toEqual([second.id, first.id]);
    expect([history.totalPaid, history.paidCount, history.pendingCount, history.unpaidCount]).toEqual([399000 + 699000, 2, 0, 0]);
    expect(history.months.map((month) => [month.amount, month.count, month.courseCodes])).toEqual([[399000 + 699000, 2, ['M5-I', 'M5-A']]]);
    expect(history.otherCourseCodes).toContain('M4-I'); // the demo organization owned it before any payment
    expect(history.otherCourseCodes).not.toContain('M5-I');
    expect((await coursePaymentService.history({ status: 'PENDING', pageIndex: 1, pageSize: 10 })).items).toEqual([]);
  });

  it('refuses a course already bought and a Basic course', async () => {
    await call('post', '/course-payments', { courseIds: ['crs-A5-I'] });

    expect(await status(call('post', '/course-payments', { courseIds: ['crs-A5-I'] }))).toBe(409);
    expect(await status(call('post', '/course-payments', { courseIds: ['crs-A5-F'] }))).toBe(400);
  });
});
