import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../api-client';
import {
  assessmentPaperService, myAssessmentService,
  type AnswerFile, type MyPaper, type MyPaperDetail, type Paper, type PaperPage, type PaperSources, type Submission,
} from '../../../assessment-paper.service';
import type { CampaignDetail, CampaignForm, FormOptions, TaskDetail } from '../../../post-assessment.service';
import { resetMockDb } from '../../mock-store';
import { COURSES } from '../catalog';
import { mockAdapter } from '../mock-adapter';
import { updateOrgData } from '../org-store';
import { ACME_ORGANIZATION_ID } from '../seed-acme';

const EMPLOYEE = 'emp-01'; // employee@, Kinh doanh
const HEAD = 'emp-02'; // manager@, head of Kinh doanh

beforeAll(() => {
  apiClient.defaults.adapter = mockAdapter;
});

beforeEach(() => {
  localStorage.clear();
  resetMockDb();
  vi.stubGlobal('location', { pathname: '/login', search: '', href: '' });
  // employee@ finished the Basic data course twelve days ago, so the campaign below covers them
  updateOrgData(ACME_ORGANIZATION_ID, (data) => {
    const course = COURSES.find((c) => c.code === 'A2-F')!;
    data.assignments.push({
      id: 'asg-test-done', employeeId: EMPLOYEE, courseId: course.id, assignedByName: 'Test', assignedAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
      source: 'MANUAL', status: 'COMPLETED', progressPercent: 100, completedAt: new Date(Date.now() - 12 * 86_400_000).toISOString(),
    });
  });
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
    const response = (error as { response: { status: number; data: { message?: string; errors?: { message: string }[] } } }).response;
    return { status: response.status, message: response.data.message, codes: (response.data.errors ?? []).map((e) => e.message) };
  }
  throw new Error('Expected the request to fail');
}

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const plus = (days: number) => {
  const date = new Date(`${today()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** An open campaign over Kinh doanh; returns the department task the head handles. */
async function salesTask(): Promise<{ campaign: CampaignDetail; taskId: string }> {
  asUser('mock-owner');
  const options = await call<FormOptions>('get', '/post-assessments/campaigns/form-options');
  const competency = options.domains[1]!.competencies[0]!;
  const form: CampaignForm = {
    name: 'Áp dụng sau học',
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
  };
  const draft = await call<CampaignDetail>('post', '/post-assessments/campaigns', form);
  const campaign = await call<CampaignDetail>('post', `/post-assessments/campaigns/${draft.id}/open`);
  asUser('mock-manager');
  return { campaign, taskId: campaign.tasks.find((t) => t.kind === 'DEPARTMENT')!.id };
}

const paperUrl = (taskId: string) => `/post-assessments/tasks/${taskId}/paper`;

/** The head writes the "work product" paper and hands it to employee@. */
async function handedOut() {
  const { campaign, taskId } = await salesTask();
  const paper = await call<Paper>('post', paperUrl(taskId), { source: 'PRESET', presetCode: 'WORK_PRODUCT' });
  await call('post', `/post-assessments/tasks/${taskId}/assignments`, { employeeIds: [EMPLOYEE], dueDate: plus(10) });
  asUser('mock-employee');
  const [mine] = await call<MyPaper[]>('get', '/me/post-assessments');
  return { campaign, taskId, paper, assignmentId: mine!.id };
}

const docx = (name = 'bao-cao.docx') => new File([new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])], name, {
  type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
});


describe('Bài đánh giá (mock, G2): soạn bài', () => {
  it('starts from one of the five ready-made papers, already measuring every criterion of the campaign', async () => {
    const { taskId } = await salesTask();
    const sources = await call<PaperSources>('get', `${paperUrl(taskId)}/sources`);
    expect(sources.presets.map((p) => p.code)).toEqual(['WORK_PRODUCT', 'PRESENTATION', 'CUSTOMER_CALL', 'VIDEO_CASE', 'KNOWLEDGE_PRACTICE']);
    expect(sources.copies).toEqual([]);

    const paper = await call<Paper>('post', paperUrl(taskId), { source: 'PRESET', presetCode: 'WORK_PRODUCT' });
    expect(paper.sections.map((s) => s.kind)).toEqual(['FILE_UPLOAD', 'ESSAY']);
    expect(paper.problems).toEqual([]);
    expect(paper.sections.every((s) => s.rubric.length > 0 && s.rubric.every((r) => r.maxPoints === 10))).toBe(true);
    expect(paper.sections[0]!.settings).toMatchObject({ answerMode: 'FILE', documentTypes: ['WORD', 'PDF', 'EXCEL', 'POWERPOINT'], maxFiles: 3 });

    // starting again would drop the work: the server asks to confirm the replacement
    expect(await failure(call('post', paperUrl(taskId), { source: 'BLANK' }))).toMatchObject({ status: 409, codes: ['PAPER_EXISTS'] });
    const blank = await call<Paper>('post', paperUrl(taskId), { source: 'BLANK', replace: true });
    expect(blank.problems.map((p) => p.code)).toEqual(['NO_SECTION']);
  });

  it('lists what keeps a paper from being handed out and refuses to hand it out until it is complete', async () => {
    const { taskId } = await salesTask();
    await call<Paper>('post', paperUrl(taskId), { source: 'BLANK' });
    let paper = await call<Paper>('post', `${paperUrl(taskId)}/sections`, { kind: 'MULTIPLE_CHOICE' });
    expect(paper.problems.map((p) => p.code)).toEqual(['QUESTION_MISSING', 'CRITERION_NOT_COVERED']);
    paper = await call<Paper>('post', `${paperUrl(taskId)}/sections`, { kind: 'AUDIO_SCENARIO' });
    expect(paper.problems.map((p) => p.code)).toContain('MATERIAL_MISSING');

    expect(await failure(call('post', `/post-assessments/tasks/${taskId}/assignments`, { employeeIds: [EMPLOYEE], dueDate: plus(10) })))
      .toMatchObject({ status: 400, codes: ['PAPER_INCOMPLETE'] });
    expect(await failure(call('post', `${paperUrl(taskId)}/sections`, { kind: 'SLIDES' }))).toMatchObject({ status: 400, codes: ['SECTION_KIND_INVALID'] });
  });

  it('checks a block when it is saved: answer mode, duration and criteria of the campaign only', async () => {
    const { campaign, taskId } = await salesTask();
    const paper = await call<Paper>('post', paperUrl(taskId), { source: 'PRESET', presetCode: 'PRESENTATION' });
    const video = paper.sections.find((s) => s.kind === 'VIDEO_PRESENTATION')!;
    const content = { title: video.title, prompt: video.prompt, settings: video.settings, questions: [], rubric: video.rubric };

    const saved = await call<Paper>('put', `${paperUrl(taskId)}/sections/${video.id}`, { ...content, settings: { source: 'SCREEN', maxMinutes: 10 } });
    expect(saved.sections.find((s) => s.id === video.id)!.settings).toMatchObject({ answerMode: 'VIDEO', source: 'SCREEN', maxMinutes: 10 });
    expect(await failure(call('put', `${paperUrl(taskId)}/sections/${video.id}`, { ...content, settings: { maxMinutes: 45 } })))
      .toMatchObject({ status: 400, codes: ['SECTION_SETTINGS_INVALID'] });
    expect(await failure(call('put', `${paperUrl(taskId)}/sections/${video.id}`, { ...content, settings: { answerMode: 'CHOICE' } })))
      .toMatchObject({ status: 400, codes: ['SECTION_SETTINGS_INVALID'] });
    const foreign = [{ ...video.rubric[0]!, competencyId: 'not-in-campaign' }];
    expect(await failure(call('put', `${paperUrl(taskId)}/sections/${video.id}`, { ...content, rubric: foreign })))
      .toMatchObject({ status: 400, codes: ['CRITERION_NOT_IN_CAMPAIGN'] });
    expect(campaign.criteria.map((c) => c.competencyId)).toContain(video.rubric[0]!.competencyId);
  });

  it('takes a sample file only of an allowed type', async () => {
    const { taskId } = await salesTask();
    const paper = await call<Paper>('post', paperUrl(taskId), { source: 'PRESET', presetCode: 'CUSTOMER_CALL' });
    const audio = paper.sections.find((s) => s.kind === 'AUDIO_SCENARIO')!;
    expect(paper.problems.map((p) => p.code)).toEqual(['MATERIAL_MISSING']);

    expect(await failure(assessmentPaperService.uploadMaterial(taskId, audio.id, docx())))
      .toMatchObject({ status: 400, codes: ['FILE_TYPE_NOT_ALLOWED'] });
    const mp3 = new File([new Uint8Array([0x49, 0x44, 0x33, 1])], 'khach-hang.mp3', { type: 'audio/mpeg' });
    const withSound = await assessmentPaperService.uploadMaterial(taskId, audio.id, mp3);
    expect(withSound.sections.find((s) => s.id === audio.id)!.material).toMatchObject({ fileName: 'khach-hang.mp3', contentType: 'audio/mpeg' });
    expect(withSound.problems).toEqual([]);
  });
});

describe('Bài đánh giá (mock, G2): giao bài', () => {
  it('hands the paper out once, locks it, and never to the head themselves or twice in a campaign', async () => {
    const { taskId } = await salesTask();
    await call<Paper>('post', paperUrl(taskId), { source: 'PRESET', presetCode: 'WORK_PRODUCT' });
    const assign = (employeeIds: string[], dueDate = plus(10)) =>
      call<{ assignedCount: number }>('post', `/post-assessments/tasks/${taskId}/assignments`, { employeeIds, dueDate });

    expect(await failure(assign([]))).toMatchObject({ status: 400 });
    expect(await failure(assign([EMPLOYEE], plus(30)))).toMatchObject({ status: 400, codes: ['TASK_DUE_OUTSIDE_CAMPAIGN'] });
    expect(await failure(assign([HEAD]))).toMatchObject({ status: 400, codes: ['SELF_ASSESSMENT'] });
    expect(await assign([EMPLOYEE])).toEqual({ assignedCount: 1 });
    expect(await failure(assign([EMPLOYEE]))).toMatchObject({ status: 409, codes: ['DUPLICATE_ASSIGNMENT'] });

    const task = await call<TaskDetail>('get', `/post-assessments/tasks/${taskId}`);
    expect(task.task).toMatchObject({ status: 'ASSIGNED', assignedCount: 1, submittedCount: 0 });
    expect(task.paper).toMatchObject({ locked: true, problemCount: 0 });
    expect(task.eligible.find((p) => p.employeeId === EMPLOYEE)!.hasPaper).toBe(true);
    expect(task.assignments.map((a) => a.employeeId)).toEqual([EMPLOYEE]);

    const page = await call<PaperPage>('get', paperUrl(taskId));
    expect(page.paper!.locked).toBe(true);
    expect(await failure(call('put', paperUrl(taskId), { title: 'Đổi tên', instructions: '' }))).toMatchObject({ status: 409, codes: ['PAPER_LOCKED'] });
    expect(await failure(call('post', paperUrl(taskId), { source: 'BLANK', replace: true }))).toMatchObject({ status: 409, codes: ['PAPER_LOCKED'] });
  });

  it('reopens and takes back a paper one person at a time, always with a reason; taking back the last one unlocks the paper', async () => {
    const { campaign, taskId, assignmentId } = await handedOut();
    asUser('mock-manager');
    const task = await call<TaskDetail>('get', `/post-assessments/tasks/${taskId}`);
    const given = task.assignments[0]!.id;
    expect(given).toBe(assignmentId);

    expect(await failure(call('post', `/post-assessments/tasks/${taskId}/assignments/${given}/reopen`, { until: plus(25), reason: 'ngắn' })))
      .toMatchObject({ status: 400 });
    // the new due date must come after the current one and stay before the review due date
    expect(await failure(call('post', `/post-assessments/tasks/${taskId}/assignments/${given}/reopen`, { until: plus(5), reason: 'Nhân viên đi công tác cả tuần' })))
      .toMatchObject({ status: 400, codes: ['REOPEN_INVALID'] });
    expect(await failure(call('post', `/post-assessments/tasks/${taskId}/assignments/${given}/reopen`, { until: plus(31), reason: 'Nhân viên đi công tác cả tuần' })))
      .toMatchObject({ status: 400, codes: ['REOPEN_INVALID'] });
    const reopened = await call<TaskDetail['assignments']>('post', `/post-assessments/tasks/${taskId}/assignments/${given}/reopen`, {
      until: plus(25), reason: 'Nhân viên đi công tác cả tuần',
    });
    expect(reopened[0]).toMatchObject({ reopened: true, status: 'ASSIGNED' });
    expect(reopened[0]!.dueAt.slice(0, 10)).toBe(plus(25));
    expect(campaign.reviewDueAt > reopened[0]!.dueAt).toBe(true);

    const cancelled = await call<TaskDetail['assignments']>('post', `/post-assessments/tasks/${taskId}/assignments/${given}/cancel`, {
      reason: 'Nhân viên đã chuyển bộ phận khác',
    });
    expect(cancelled[0]).toMatchObject({ status: 'CANCELLED', cancelReason: 'Nhân viên đã chuyển bộ phận khác' });
    const after = await call<TaskDetail>('get', `/post-assessments/tasks/${taskId}`);
    expect(after.task.status).toBe('OPEN');
    expect(after.paper!.locked).toBe(false);
    expect(await failure(call('post', `/post-assessments/tasks/${taskId}/assignments/${given}/cancel`, { reason: 'Thu hồi lần thứ hai' })))
      .toMatchObject({ status: 409, codes: ['ASSIGNMENT_CANCELLED'] });

    // the employee no longer sees it
    asUser('mock-employee');
    expect(await call<MyPaper[]>('get', '/me/post-assessments')).toEqual([]);
  });

  it('cancelling the campaign takes back every paper not yet submitted', async () => {
    const { campaign, assignmentId } = await handedOut();
    asUser('mock-owner');
    await call('post', `/post-assessments/campaigns/${campaign.id}/cancel`, { reason: 'Đổi kế hoạch đào tạo của quý' });
    asUser('mock-employee');
    expect(await call<MyPaper[]>('get', '/me/post-assessments')).toEqual([]);
    // opened from the notice, it says why and shows nothing to do
    const detail = await call<MyPaperDetail>('get', `/me/post-assessments/${assignmentId}`);
    expect(detail).toMatchObject({ status: 'CANCELLED', canAnswer: false, sections: [] });
    expect(detail.cancelReason).toMatch(/^đợt “Áp dụng sau học” đã hủy\. Đổi kế hoạch đào tạo của quý/);
    expect(await failure(call('post', `/me/post-assessments/${assignmentId}/start`))).toMatchObject({ status: 409, codes: ['ASSIGNMENT_CANCELLED'] });
  });
});

describe('Bài đánh giá (mock, G2): nhân viên làm bài', () => {
  it('hides the answer key and the score sheet text from the employee', async () => {
    const { assignmentId } = await handedOut();
    // before the start only what it is made of shows, not its content
    const detail = await call<MyPaperDetail>('get', `/me/post-assessments/${assignmentId}`);
    expect(detail).toMatchObject({ status: 'ASSIGNED', canAnswer: true, assignedByName: expect.any(String), sections: [] });
    expect(detail.sectionKinds).toEqual(['FILE_UPLOAD', 'ESSAY']);

    const started = await call<MyPaperDetail>('post', `/me/post-assessments/${assignmentId}/start`);
    expect(started.status).toBe('IN_PROGRESS');
    expect(started.sections).toHaveLength(2);
    expect(started.sections.flatMap((s) => s.rubric).every((r) => r.description === '')).toBe(true);
    expect(started.sections.flatMap((s) => s.questions.flatMap((q) => q.options)).every((o) => o.isCorrect === null)).toBe(true);
  });

  it('submits once, only with every part done, and the head then reads it', async () => {
    const { taskId, paper, assignmentId } = await handedOut();
    const [fileBlock, essay] = paper.sections;
    await call('post', `/me/post-assessments/${assignmentId}/start`);

    const refused = await failure(call('post', `/me/post-assessments/${assignmentId}/submit`, { answers: [] }));
    expect(refused).toMatchObject({ status: 400 });
    expect(refused.codes).toEqual(expect.arrayContaining(['FILE_REQUIRED']));

    expect(await failure(myAssessmentService.uploadFile(assignmentId, fileBlock!.id, docx('anh.png'))))
      .toMatchObject({ status: 400, codes: ['FILE_TYPE_NOT_ALLOWED'] });
    const files = await myAssessmentService.uploadFile(assignmentId, fileBlock!.id, docx());
    expect(files).toHaveLength(1);
    expect(files[0]!.file).toMatchObject({ fileName: 'bao-cao.docx' });

    const done = await call<MyPaperDetail>('post', `/me/post-assessments/${assignmentId}/submit`, {
      answers: [{ sectionId: essay!.id, text: 'Báo cáo giúp nhóm rút thời gian tổng hợp từ 2 ngày xuống nửa ngày.' }],
    });
    expect(done).toMatchObject({ status: 'SUBMITTED', canAnswer: false });
    expect(await failure(call('post', `/me/post-assessments/${assignmentId}/submit`, { answers: [] }))).toMatchObject({ status: 409 });
    expect(await failure(myAssessmentService.uploadFile(assignmentId, fileBlock!.id, docx()))).toMatchObject({ status: 409 });

    asUser('mock-manager');
    const task = await call<TaskDetail>('get', `/post-assessments/tasks/${taskId}`);
    expect(task.task).toMatchObject({ assignedCount: 1, submittedCount: 1 });
    const submission = await call<Submission>('get', `/post-assessments/tasks/${taskId}/assignments/${assignmentId}/submission`);
    expect(submission.assignment.status).toBe('SUBMITTED');
    expect(submission.answers.find((a) => a.sectionId === essay!.id)!.text).toMatch(/nửa ngày/);
    expect(submission.answers.find((a) => a.sectionId === fileBlock!.id)!.files).toHaveLength(1);
    // the head reads the score sheet in full
    expect(submission.sections.flatMap((s) => s.rubric).some((r) => r.description !== '')).toBe(true);
  });

  it('records a presentation in chunks, in order, and keeps only the last full take', async () => {
    const { taskId } = await salesTask();
    const paper = await call<Paper>('post', paperUrl(taskId), { source: 'PRESET', presetCode: 'PRESENTATION' });
    await call('post', `/post-assessments/tasks/${taskId}/assignments`, { employeeIds: [EMPLOYEE], dueDate: plus(10) });
    asUser('mock-employee');
    const [mine] = await call<MyPaper[]>('get', '/me/post-assessments');
    const id = mine!.id;
    const video = paper.sections.find((s) => s.kind === 'VIDEO_PRESENTATION')!;
    const record = `/me/post-assessments/${id}/sections/${video.id}/recordings`;
    expect(await failure(call('post', record, { tracks: [{ kind: 'CAMERA', contentType: 'video/webm' }] }))).toMatchObject({ status: 409, codes: ['NOT_STARTED'] });
    await call('post', `/me/post-assessments/${id}/start`);

    expect(await failure(call('post', record, { tracks: [{ kind: 'SCREEN', contentType: 'video/webm' }] })))
      .toMatchObject({ status: 400, codes: ['RECORDING_TRACKS_INVALID'] });
    expect(await failure(call('post', record, { tracks: [{ kind: 'CAMERA', contentType: 'video/x-matroska' }] })))
      .toMatchObject({ status: 400, codes: ['RECORDING_TYPE_INVALID'] });

    const [track] = await call<{ id: string; takeNo: number }[]>('post', record, { tracks: [{ kind: 'CAMERA', contentType: 'video/webm;codecs=vp9' }] });
    const chunk = (seq: number) => myAssessmentService.appendChunk(id, track!.id, seq, new Blob([new Uint8Array([seq + 1, 2, 3])]));
    expect(await failure(chunk(1))).toMatchObject({ status: 400, codes: ['CHUNK_OUT_OF_ORDER'] });
    await chunk(0);
    await chunk(1);
    expect(await failure(call('post', `/me/post-assessments/${id}/files/${track!.id}/end`, { chunkCount: 3, durationMs: 60_000 })))
      .toMatchObject({ status: 409, codes: ['RECORDING_NOT_FINISHED'] });
    const takes = await call<AnswerFile[]>('post', `/me/post-assessments/${id}/files/${track!.id}/end`, { chunkCount: 2, durationMs: 60_000 });
    expect(takes).toEqual([expect.objectContaining({ id: track!.id, kind: 'CAMERA', durationMs: 60_000 })]);
    expect(await failure(chunk(2))).toMatchObject({ status: 409, codes: ['RECORDING_CLOSED'] });

    // a new take replaces the old one only once it is complete
    const [again] = await call<{ id: string; takeNo: number }[]>('post', record, { tracks: [{ kind: 'CAMERA', contentType: 'video/webm' }] });
    expect(again!.takeNo).toBe(track!.takeNo + 1);
    const detail = await call<MyPaperDetail>('get', `/me/post-assessments/${id}`);
    expect(detail.answers.find((a) => a.sectionId === video.id)!.files.map((f) => f.id)).toEqual([track!.id]);
  });

  it('keeps each person to their own papers', async () => {
    const { taskId, assignmentId } = await handedOut();
    asUser('mock-manager');
    expect(await failure(call('get', `/me/post-assessments/${assignmentId}`))).toMatchObject({ status: 404 });
    asUser('mock-employee');
    expect(await failure(call('get', `/post-assessments/tasks/${taskId}/assignments/${assignmentId}/submission`))).toMatchObject({ status: 403 });
  });
});
