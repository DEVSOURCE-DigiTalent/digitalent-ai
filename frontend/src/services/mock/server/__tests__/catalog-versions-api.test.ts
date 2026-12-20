import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../api-client';
import { mockAdapter } from '../mock-adapter';
import type {
  CatalogVersionDetail,
  CatalogVersionsOutput,
  CatalogCourseDetail,
  PublishCheck,
} from '../../../platform-catalog.service';
import { toSnapshot } from '../../../../features/platform/builder/course-history';

beforeAll(() => {
  apiClient.defaults.adapter = mockAdapter;
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('accessToken', 'mock-token:mock-platform');
  vi.stubGlobal('location', { pathname: '/platform/versions', search: '', href: '' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function call<T = any>(method: 'get' | 'post' | 'put' | 'delete', url: string, payload?: unknown): Promise<T> {
  const response = await apiClient.request({
    method,
    url,
    ...(method === 'get' ? { params: payload } : { data: payload }),
  });
  return response.data.data as T;
}

describe('Mock API: Platform Catalog Versions & Course Builder', () => {
  it('GET /platform/catalog/versions returns version list including v5 and historical versions', async () => {
    const data = await call<CatalogVersionsOutput>('get', '/platform/catalog/versions');
    expect(data.currentVersionNo).toBe(5);
    expect(data.items.length).toBeGreaterThanOrEqual(2);
    expect(data.items.some((v) => v.versionNo === 5 && v.status === 'CURRENT')).toBe(true);
  });

  it('GET /platform/catalog/versions/1/courses/crs-A1-F returns course detail for version 1', async () => {
    const course = await call<CatalogCourseDetail>('get', '/platform/catalog/versions/1/courses/crs-A1-F');
    expect(course.versionNo).toBe(1);
    expect(course.courseId).toBe('crs-A1-F');
    expect(course.code).toBe('A1-F');
    expect(course.editable).toBe(false);
    expect(course.modules.length).toBeGreaterThanOrEqual(1);
  });

  it('POST /platform/catalog/versions creates a draft version v6', async () => {
    const draft = await call<CatalogVersionDetail>('post', '/platform/catalog/versions');
    expect(draft.version.versionNo).toBe(6);
    expect(draft.version.status).toBe('DRAFT');
    expect(draft.editable).toBe(true);
    expect(draft.courses.length).toBe(18);

    const versions = await call<CatalogVersionsOutput>('get', '/platform/catalog/versions');
    expect(versions.draftVersionNo).toBe(6);
    expect(versions.items.some((v) => v.versionNo === 6 && v.status === 'DRAFT')).toBe(true);
  });

  it('GET /platform/catalog/versions/6/courses/crs-A1-F returns editable course detail in draft', async () => {
    const course = await call<CatalogCourseDetail>('get', '/platform/catalog/versions/6/courses/crs-A1-F');
    expect(course.versionNo).toBe(6);
    expect(course.courseId).toBe('crs-A1-F');
    expect(course.editable).toBe(true);
    expect(course.versionStatus).toBe('DRAFT');
  });

  it('PUT /platform/catalog/versions/6/courses/crs-A1-F updates course info in draft', async () => {
    const updated = await call<CatalogCourseDetail>('put', '/platform/catalog/versions/6/courses/crs-A1-F', {
      title: 'Học phần số căn bản đã chỉnh sửa',
      outcome: 'Đạt chuẩn kỹ năng số cập nhật',
    });
    expect(updated.title).toBe('Học phần số căn bản đã chỉnh sửa');
    expect(updated.outcome).toBe('Đạt chuẩn kỹ năng số cập nhật');
    expect(updated.changeKind).toBe('EDITED');
  });

  it('POST /platform/catalog/versions/6/courses/crs-A1-F/modules adds a new module', async () => {
    const course = await call<CatalogCourseDetail>('post', '/platform/catalog/versions/6/courses/crs-A1-F/modules', {
      title: 'Mô đun thực hành thực tế',
    });
    expect(course.modules.some((m) => m.title === 'Mô đun thực hành thực tế')).toBe(true);
  });

  it('POST /platform/catalog/versions/6/publish publishes the draft and updates current version to v6', async () => {
    const published = await call<CatalogVersionDetail>('post', '/platform/catalog/versions/6/publish', {
      releaseNote: 'Công bố chính thức danh mục v6.',
    });
    expect(published.version.versionNo).toBe(6);
    expect(published.version.status).toBe('CURRENT');
    expect(published.editable).toBe(false);

    const versions = await call<CatalogVersionsOutput>('get', '/platform/catalog/versions');
    expect(versions.currentVersionNo).toBe(6);
    expect(versions.draftVersionNo).toBeNull();
  });

  it('keeps several drafts open at once and deletes one of them', async () => {
    const first = await call<CatalogVersionDetail>('post', '/platform/catalog/versions', { note: 'Sửa lỗi chính tả' });
    const second = await call<CatalogVersionDetail>('post', '/platform/catalog/versions');
    expect(first.version.versionNo).toBe(7);
    expect(first.version.releaseNote).toBe('Sửa lỗi chính tả');
    expect(second.version.versionNo).toBe(8);
    expect(second.version.basedOnVersionNo).toBe(6);

    const versions = await call<CatalogVersionsOutput>('get', '/platform/catalog/versions');
    expect(versions.draftVersionNos).toEqual([8, 7]);
    expect(versions.draftVersionNo).toBe(8);

    const after = await call<CatalogVersionsOutput>('delete', '/platform/catalog/versions/8');
    expect(after.draftVersionNos).toEqual([7]);
    expect(after.items.some((v) => v.versionNo === 8)).toBe(false);
    await expect(call('get', '/platform/catalog/versions/8')).rejects.toMatchObject({ response: { status: 404 } });
    await expect(call('delete', '/platform/catalog/versions/6')).rejects.toMatchObject({ response: { status: 409 } });
  });

  it('publishes every draft under the next number and moves a draft holding it', async () => {
    const holderId = (await call<CatalogVersionsOutput>('get', '/platform/catalog/versions')).items.find((v) => v.versionNo === 7)?.versionId;
    expect(holderId).toBeTruthy();
    const later = await call<CatalogVersionDetail>('post', '/platform/catalog/versions');
    expect(later.version.versionNo).toBe(8);
    const first = await call<CatalogVersionDetail>('post', '/platform/catalog/versions/8/publish', {});
    expect(first.version.versionNo).toBe(7);
    expect(first.version.basedOnVersionNo).toBe(6);

    const moved = await call<CatalogVersionsOutput>('get', '/platform/catalog/versions');
    expect(moved.currentVersionNo).toBe(7);
    expect(moved.draftVersionNos).toEqual([9]);
    expect(moved.items.find((v) => v.versionNo === 9)?.basedOnVersionNo).toBe(6);
    // The moved draft keeps its id, so a page open on it can follow it.
    expect(moved.items.find((v) => v.versionNo === 9)?.versionId).toBe(holderId);

    const check = await call<PublishCheck>('get', '/platform/catalog/versions/9/publish-check');
    expect(check.publishAsVersionNo).toBe(8);
    expect(check.basedOnVersionNo).toBe(6);
    expect(check.currentVersionNo).toBe(7);

    const published = await call<CatalogVersionDetail>('post', '/platform/catalog/versions/9/publish', {});
    expect(published.version.versionNo).toBe(8);
    const versions = await call<CatalogVersionsOutput>('get', '/platform/catalog/versions');
    expect(versions.currentVersionNo).toBe(8);
    expect(versions.draftVersionNos).toEqual([]);
    expect(versions.items.find((v) => v.versionNo === 7)?.status).toBe('RETIRED');
  });

  it('refuses a paid course priced under 1 000 ₫, on the price page and in the course info', async () => {
    const draft = await call<CatalogVersionDetail>('post', '/platform/catalog/versions');
    const vNo = draft.version.versionNo;
    const tooLow = { response: { status: 400, data: { errors: [{ message: 'PAID_COURSE_PRICE_TOO_LOW' }] } } };
    await expect(call('put', `/platform/catalog/versions/${vNo}/prices`, {
      items: [{ courseId: 'crs-A1-I', price: 0, salesStatus: 'OPEN' }],
    })).rejects.toMatchObject(tooLow);
    await expect(call('put', `/platform/catalog/versions/${vNo}/courses/crs-A1-I`, { price: 999 })).rejects.toMatchObject(tooLow);
  });

  it('counts a new price apart from content: the course stays UNCHANGED', async () => {
    const draft = await call<CatalogVersionDetail>('post', '/platform/catalog/versions');
    const vNo = draft.version.versionNo;
    const before = structuredClone(draft.courses.find((c) => c.courseId === 'crs-A1-I')!);

    const priced = await call<CatalogVersionDetail>('put', `/platform/catalog/versions/${vNo}/prices`, {
      items: [{ courseId: 'crs-A1-I', price: before.price + 50000, salesStatus: before.salesStatus }],
    });
    const row = priced.courses.find((c) => c.courseId === 'crs-A1-I')!;
    expect(row).toMatchObject({ changeKind: 'UNCHANGED', priceChanged: true, previousPrice: before.price, price: before.price + 50000 });
    expect(priced.version).toMatchObject({ editedCount: 0, priceChangedCount: 1 });

    const check = await call<PublishCheck>('get', `/platform/catalog/versions/${vNo}/publish-check`);
    expect(check.changedCount).toBe(0);
    expect(check.priceChanges?.map((c) => [c.code, c.fromPrice, c.toPrice])).toEqual([[before.code, before.price, before.price + 50000]]);

    // The course info form: a price alone keeps the course UNCHANGED, a new title makes it EDITED.
    const url = `/platform/catalog/versions/${vNo}/courses/crs-A1-A`;
    const course = await call<CatalogCourseDetail>('get', url);
    const info = { code: course.code, title: course.title, outcome: course.outcome, domainId: course.domainId, level: course.level, salesStatus: course.salesStatus };
    expect((await call<CatalogCourseDetail>('put', url, { ...info, price: course.price + 1000 })).changeKind).toBe('UNCHANGED');
    expect((await call<CatalogCourseDetail>('put', url, { ...info, title: `${course.title} (mới)`, price: course.price + 1000 })).changeKind).toBe('EDITED');
  });

  it('restores a course for undo and refuses a stale stamp', async () => {
    const draft = await call<CatalogVersionDetail>('post', '/platform/catalog/versions');
    const url = `/platform/catalog/versions/${draft.version.versionNo}/courses/crs-A1-F`;
    const before = structuredClone(await call<CatalogCourseDetail>('get', url));
    const edited = await call<CatalogCourseDetail>('post', `${url}/modules`, { title: 'Mô đun thêm' });
    const stamp = edited.contentStamp!;
    expect(stamp).not.toBe(before.contentStamp);

    const undone = await call<CatalogCourseDetail>('put', `${url}/content`, { expectedStamp: stamp, course: toSnapshot(before) });
    expect(undone.modules.map((m) => m.moduleId)).toEqual(before.modules.map((m) => m.moduleId));
    expect(undone.contentStamp).toBe(before.contentStamp);
    expect(undone.changeKind).toBe('UNCHANGED');

    await expect(call('put', `${url}/content`, { expectedStamp: stamp, course: toSnapshot(before) })).rejects.toMatchObject({
      response: { status: 409, data: { errors: [{ message: 'COURSE_CHANGED' }] } },
    });
  });
});
