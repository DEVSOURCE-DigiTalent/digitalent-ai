import { PERMISSIONS } from '../../../../hooks/use-permission';
import type {
  EvaluationInput,
  GradingBucket,
  GradingQueue,
  GradingQueueItem,
  PlatformSupportBoard,
  SupportRequest,
  SupportTarget,
} from '../../../assessment-grading.service';
import { assignmentList, checkReason, isSubmitted, rule as paperRule, type MockAssignment } from '../assessment-paper-logic';
import {
  bucketOf,
  closeIfDone,
  publishTask,
  reportOf,
  sheetOf,
  supportDto,
  taskTitleOf,
  writeEvaluation,
  type MockSupportRequest,
} from '../assessment-grading-logic';
import { HttpError, notFound } from '../http';
import { getOrgData, updateOrgData } from '../org-store';
import { headOf, type MockPostAssessmentCampaign, type MockPostAssessmentTask } from '../post-assessment-logic';
import { route, type RequestContext } from '../router';
import { ACME_ORGANIZATION_ID } from '../seed-acme';
import type { OrgData } from '../types';
import { campaignsOf, guard, newId, rule, taskDetailOf, visibleTaskIds } from './post-assessments';

/**
 * Mock of grading, publishing, support requests and the report (G4–G6): PostAssessmentGradingController,
 * `tasks/{id}/publish|skip|reviewer`, PostAssessmentSupportController, PlatformAssessmentSupportController and
 * `campaigns/{id}/report`. The demo has no R&D account and no AI: a request to R&D answers RND_NOT_AVAILABLE, the AI
 * suggestion AI_NOT_CONFIGURED (never a made-up score), and the Excel file needs the real API.
 */
const P = PERMISSIONS;
const BASE = '/post-assessments';

interface Found {
  data: OrgData;
  campaign: MockPostAssessmentCampaign;
  task: MockPostAssessmentTask;
  owner: boolean;
  employeeId?: string;
}

const handles = (found: Found) => (found.task.kind === 'MANAGERS' || found.task.handledByOwner
  ? found.owner
  : Boolean(found.employeeId) && headOf(found.data, found.task.departmentId)?.employeeId === found.employeeId);

function visibleTasks(context: RequestContext, data: OrgData): Found[] {
  const { owner, employeeId } = guard(context);
  const ids = visibleTaskIds(data, owner, employeeId);
  return campaignsOf(data).filter((c) => c.status !== 'DRAFT')
    .flatMap((campaign) => campaign.tasks.filter((t) => ids === null || ids.has(t.id)).map((task) => ({ data, campaign, task, owner, employeeId })));
}

function taskFound(context: RequestContext, data: OrgData, taskId: string): Found {
  const found = visibleTasks(context, data).find((f) => f.task.id === taskId);
  if (!found) throw notFound('Không tìm thấy nhiệm vụ đánh giá.');
  return found;
}

/** A submitted paper of a task the caller runs (backend GradingDesk.LoadAsync). */
function paperFound(context: RequestContext, data: OrgData): Found & { assignment: MockAssignment } {
  for (const found of visibleTasks(context, data)) {
    const assignment = (found.task.assignments ?? []).find((a) => a.id === context.params.assignmentId);
    if (!assignment) continue;
    if (!handles(found) || !found.task.paper || !isSubmitted(assignment.status)) break;
    if (assignment.employeeId === found.employeeId) throw new HttpError(403, 'Bạn không chấm bài của chính mình.');
    return { ...found, assignment };
  }
  throw notFound('Không tìm thấy bài cần chấm.');
}

// ----- Grading ---------------------------------------------------------------------------------------------

route('GET', `${BASE}/grading/queue`, (context) => {
  const data = context.org();
  const bucket = (context.query.bucket as GradingBucket | undefined) || undefined;
  const taskId = context.query.taskId as string | undefined;
  const now = new Date();
  const all: GradingQueueItem[] = visibleTasks(context, data)
    .filter((f) => handles(f) && (!taskId || f.task.id === taskId))
    .flatMap((found) => (found.task.assignments ?? [])
      .filter((a) => isSubmitted(a.status) && a.employeeId !== found.employeeId)
      .map((a): GradingQueueItem => {
        const person = data.employees.find((e) => e.id === a.employeeId);
        const itemBucket = bucketOf(a);
        const reviewDueAt = new Date(`${found.campaign.reviewDueDate}T23:59:59+07:00`).toISOString();
        return {
          assignmentId: a.id,
          taskId: found.task.id,
          campaignId: found.campaign.id,
          campaignName: found.campaign.name,
          taskTitle: taskTitleOf(data, found.task),
          organizationName: data.settings.name,
          fullName: person?.fullName ?? '',
          departmentName: data.departments.find((d) => d.id === person?.departmentId)?.name ?? '',
          paperTitle: a.title,
          bucket: itemBucket,
          evaluationStatus: a.evaluation?.status ?? null,
          score: a.evaluation && a.evaluation.status !== 'DRAFT' ? a.evaluation.overallScore : null,
          verdict: a.evaluation && a.evaluation.status !== 'DRAFT' ? a.evaluation.verdict : null,
          reviewerName: a.reviewerName ?? null,
          submittedAt: a.submittedAt ?? null,
          reviewDueAt,
          reviewOverdue: (itemBucket === 'TO_GRADE' || itemBucket === 'TO_APPROVE') && now.getTime() > new Date(reviewDueAt).getTime(),
        };
      }));
  const order: GradingBucket[] = ['TO_GRADE', 'TO_APPROVE', 'WITH_REVIEWER', 'AWAITING', 'GRADED', 'PUBLISHED'];
  const count = (b: GradingBucket) => all.filter((i) => i.bucket === b).length;
  const queue: GradingQueue = {
    items: all.filter((i) => (bucket ? i.bucket === bucket : i.bucket !== 'PUBLISHED'))
      .sort((a, b) => order.indexOf(a.bucket) - order.indexOf(b.bucket) || (a.submittedAt ?? '').localeCompare(b.submittedAt ?? '')),
    toGrade: count('TO_GRADE'),
    toApprove: count('TO_APPROVE'),
    withReviewer: count('WITH_REVIEWER'),
    awaiting: count('AWAITING'),
    graded: count('GRADED'),
    published: count('PUBLISHED'),
  };
  return queue;
}, { permission: P.POST_ASSESSMENT_GRADE });

route('GET', `${BASE}/grading/:assignmentId`, (context) => {
  const data = context.org();
  return rule(() => {
    const found = paperFound(context, data);
    return sheetOf(data, found.campaign, found.task, found.assignment, found.employeeId, handles(found), new Date());
  });
}, { permission: P.POST_ASSESSMENT_GRADE });

function grade(context: RequestContext, complete: boolean) {
  return context.update((data) => rule(() => {
    const found = paperFound(context, data);
    const now = new Date();
    writeEvaluation(found.campaign, found.task, found.assignment, context.body as unknown as EvaluationInput, complete, context.session.fullName, now);
    return sheetOf(data, found.campaign, found.task, found.assignment, found.employeeId, true, now);
  }));
}

route('PUT', `${BASE}/grading/:assignmentId/evaluation`, (context) => grade(context, false),
  { permission: P.POST_ASSESSMENT_GRADE, message: 'Đã lưu bản nháp phiếu chấm.' });
route('POST', `${BASE}/grading/:assignmentId/evaluation/complete`, (context) => grade(context, true),
  { permission: P.POST_ASSESSMENT_GRADE, message: 'Đã chấm xong bài.' });

route('POST', `${BASE}/grading/:assignmentId/evaluation/approve`, (context) => context.update((data) => rule(() => {
  const found = paperFound(context, data);
  if (found.assignment.evaluation?.status !== 'AWAITING_APPROVAL') throw paperRule(409, 'Phiếu chấm không chờ duyệt.', 'NOT_AWAITING_APPROVAL', 'status');
  const now = new Date();
  const body = context.body as { countsAsEvidence?: boolean };
  const evaluation = found.assignment.evaluation;
  evaluation.status = 'FINAL';
  evaluation.countsAsEvidence = Boolean(body.countsAsEvidence) && evaluation.verdict === 'PASSED';
  evaluation.approvedByName = context.session.fullName;
  evaluation.approvedAt = now.toISOString();
  found.assignment.status = 'GRADED';
  return sheetOf(data, found.campaign, found.task, found.assignment, found.employeeId, true, now);
})), { permission: P.POST_ASSESSMENT_GRADE, message: 'Đã duyệt phiếu chấm.' });

route('POST', `${BASE}/grading/:assignmentId/evaluation/return`, (context) => context.update((data) => rule(() => {
  const found = paperFound(context, data);
  if (found.assignment.evaluation?.status !== 'AWAITING_APPROVAL') throw paperRule(409, 'Phiếu chấm không chờ duyệt.', 'NOT_AWAITING_APPROVAL', 'status');
  const note = String((context.body as { note?: string }).note ?? '').trim();
  if (note.length < 10) throw paperRule(400, 'Ghi rõ cần sửa gì (ít nhất 10 ký tự).', 'VALIDATION', 'note');
  found.assignment.evaluation.status = 'DRAFT';
  found.assignment.evaluation.returnNote = note;
  return sheetOf(data, found.campaign, found.task, found.assignment, found.employeeId, true, new Date());
})), { permission: P.POST_ASSESSMENT_GRADE, message: 'Đã gửi lại phiếu chấm.' });

route('POST', `${BASE}/grading/:assignmentId/ai-review`, (context) => {
  const data = context.org();
  return rule(() => {
    paperFound(context, data);
    throw paperRule(409, 'Bản demo chưa nối AI nên không có gợi ý chấm. Chấm theo thang điểm của bài.', 'AI_NOT_CONFIGURED', 'ai');
  });
}, { permission: P.POST_ASSESSMENT_GRADE });

// ----- Publishing ------------------------------------------------------------------------------------------

route('POST', `${BASE}/tasks/:taskId/publish`, (context) => context.update((data) => rule(() => {
  const found = taskFound(context, data, context.params.taskId);
  if (!handles(found)) throw new HttpError(403, 'Chỉ người phụ trách nhiệm vụ mới công bố được kết quả.');
  return publishTask(found.campaign, found.task, new Date());
})), { permission: P.POST_ASSESSMENT_TASK_MANAGE, message: 'Đã công bố kết quả.' });

route('POST', `${BASE}/tasks/:taskId/skip`, (context) => {
  context.update((data) => rule(() => {
    const found = taskFound(context, data, context.params.taskId);
    if (!handles(found)) throw new HttpError(403, 'Chỉ người phụ trách nhiệm vụ mới quyết định được.');
    if (found.campaign.status !== 'OPEN' || found.task.status !== 'OPEN') throw paperRule(409, 'Chỉ bỏ qua được nhiệm vụ chưa giao bài.', 'TASK_NOT_OPEN', 'status');
    if ((found.task.assignments ?? []).some((a) => a.status !== 'CANCELLED')) throw paperRule(409, 'Nhiệm vụ đã giao bài nên không bỏ qua được.', 'TASK_HAS_ASSIGNMENTS', 'status');
    found.task.status = 'SKIPPED';
    found.task.skipReason = checkReason((context.body as { reason?: string }).reason);
    closeIfDone(found.campaign);
  }));
  return taskDetailOf(context, context.org());
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE, message: 'Đã bỏ qua nhiệm vụ.' });

route('PUT', `${BASE}/tasks/:taskId/reviewer`, (context) => context.update((data) => rule(() => {
  const found = taskFound(context, data, context.params.taskId);
  if (!handles(found)) throw new HttpError(403, 'Chỉ người phụ trách nhiệm vụ mới chọn người chấm.');
  const body = context.body as { reviewerUserId?: string | null };
  if (body.reviewerUserId) throw paperRule(409, 'Người này không đang hỗ trợ chấm nhiệm vụ.', 'REVIEWER_NOT_ALLOWED', 'reviewerUserId');
  for (const a of found.task.assignments ?? []) {
    a.reviewerUserId = null;
    a.reviewerName = null;
  }
  return assignmentList(data, found.task, found.employeeId, new Date());
})), { permission: P.POST_ASSESSMENT_TASK_MANAGE });

// ----- Support requests ------------------------------------------------------------------------------------

const requestsOf = (campaign: MockPostAssessmentCampaign) => (campaign.supportRequests ??= []);
const live = (r: MockSupportRequest) => r.status === 'OPEN' || r.status === 'ASSIGNED' || r.status === 'IN_PROGRESS';

route('GET', `${BASE}/support-requests`, (context) => {
  const data = context.org();
  const taskId = context.query.taskId as string | undefined;
  return visibleTasks(context, data).filter((f) => handles(f) && (!taskId || f.task.id === taskId))
    .flatMap((f) => requestsOf(f.campaign).filter((r) => r.taskId === f.task.id).map((r) => supportDto(data, f.campaign, r, live(r) && r.status === 'OPEN' ? ['CANCEL'] : [])))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}, { permission: P.POST_ASSESSMENT_SUPPORT_REQUEST });

route('POST', `${BASE}/support-requests`, (context) => context.update((data) => rule((): SupportRequest => {
  const body = context.body as { taskId?: string; target?: SupportTarget; wantsCompose?: boolean; wantsGrading?: boolean; message?: string };
  if (body.target !== 'RND' && body.target !== 'MENTOR') throw new HttpError(400, 'Validation failed.', [{ field: 'target', message: 'Chọn gửi tới R&D hay mentor DigiTalent.' }]);
  if (!body.wantsCompose && !body.wantsGrading) throw new HttpError(400, 'Validation failed.', [{ field: 'wantsCompose', message: 'Chọn việc cần hỗ trợ: soạn bài, chấm bài hoặc cả hai.' }]);
  const message = String(body.message ?? '').trim();
  if (message.length < 10) throw new HttpError(400, 'Validation failed.', [{ field: 'message', message: 'Lời nhắn cần ít nhất 10 ký tự.' }]);
  const found = taskFound(context, data, String(body.taskId ?? ''));
  if (!handles(found)) throw paperRule(409, 'Chỉ người phụ trách nhiệm vụ mới gửi yêu cầu hỗ trợ.', 'TASK_NOT_YOURS', 'taskId');
  if (found.campaign.status !== 'OPEN' || !(found.task.status === 'OPEN' || found.task.status === 'ASSIGNED')) {
    throw paperRule(409, 'Đợt hoặc nhiệm vụ không còn chạy.', 'CAMPAIGN_NOT_OPEN', 'status');
  }
  if (body.target === 'RND') {
    throw paperRule(409, 'Doanh nghiệp chưa có R&D phụ trách (bật R&D và có tài khoản R&D đang hoạt động).', 'RND_NOT_AVAILABLE', 'target');
  }
  if (body.wantsCompose && found.task.paper?.lockedAt) {
    throw paperRule(409, 'Bài đã giao cho nhân viên nên không soạn lại được. Chỉ nhờ chấm bài.', 'PAPER_LOCKED', 'wantsCompose');
  }
  if (requestsOf(found.campaign).some((r) => r.taskId === found.task.id && r.target === body.target && live(r))) {
    throw paperRule(409, 'Nhiệm vụ này đã có một yêu cầu đang mở tới mentor DigiTalent.', 'SUPPORT_REQUEST_OPEN', 'target');
  }
  const request: MockSupportRequest = {
    id: newId(),
    taskId: found.task.id,
    target: body.target,
    wantsCompose: Boolean(body.wantsCompose),
    wantsGrading: Boolean(body.wantsGrading),
    message,
    status: 'OPEN',
    requestedByName: context.session.fullName,
    createdAt: new Date().toISOString(),
  };
  requestsOf(found.campaign).push(request);
  return supportDto(data, found.campaign, request, ['CANCEL']);
})), { permission: P.POST_ASSESSMENT_SUPPORT_REQUEST, message: 'Đã gửi yêu cầu hỗ trợ.' });

route('POST', `${BASE}/support-requests/:id/cancel`, (context) => context.update((data) => rule((): SupportRequest => {
  for (const found of visibleTasks(context, data).filter(handles)) {
    const request = requestsOf(found.campaign).find((r) => r.id === context.params.id && r.taskId === found.task.id);
    if (!request) continue;
    if (!live(request) || request.status === 'IN_PROGRESS') throw paperRule(409, 'Yêu cầu đã được nhận hoặc đã đóng.', 'SUPPORT_REQUEST_CLOSED', 'status');
    request.status = 'CANCELLED';
    request.resolvedAt = new Date().toISOString();
    request.resolutionNote = String((context.body as { note?: string } | undefined)?.note ?? '').trim() || null;
    return supportDto(data, found.campaign, request, []);
  }
  throw notFound('Không tìm thấy yêu cầu hỗ trợ.');
})), { permission: P.POST_ASSESSMENT_SUPPORT_REQUEST, message: 'Đã hủy yêu cầu.' });

// R&D and mentors have no mock screens with data: their lists are empty.
route('POST', `${BASE}/support-requests/:id/accept`, () => {
  throw notFound('Không tìm thấy yêu cầu hỗ trợ.');
}, { permission: P.POST_ASSESSMENT_SUPPORT_HANDLE });

// ----- Platform: mentor requests of the demo company --------------------------------------------------------

const MOCK_MENTOR = { userId: 'mock-mentor', name: 'Mentor DigiTalent' };

function platformRequests(data: OrgData) {
  return campaignsOf(data).flatMap((campaign) => requestsOf(campaign).filter((r) => r.target === 'MENTOR').map((request) => ({ campaign, request })));
}

route('GET', '/platform/assessment-support', (context) => {
  const data = getOrgData(ACME_ORGANIZATION_ID);
  const status = context.query.status as string | undefined;
  const items = platformRequests(data)
    .filter(({ request }) => !status || request.status === status)
    .map(({ campaign, request }) => supportDto(data, campaign, request,
      request.status === 'OPEN' || request.status === 'ASSIGNED' ? ['ASSIGN_MENTOR', 'DECLINE'] : []))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const board: PlatformSupportBoard = {
    items,
    mentors: [{ ...MOCK_MENTOR, openRequests: platformRequests(data).filter(({ request }) => request.handlerUserId === MOCK_MENTOR.userId && live(request)).length }],
  };
  return board;
}, { permission: P.PLATFORM_ASSESSMENT_SUPPORT_MANAGE });

function platformChange(context: RequestContext, change: (request: MockSupportRequest) => void): SupportRequest {
  return updateOrgData(ACME_ORGANIZATION_ID, (data) => rule(() => {
    const found = platformRequests(data).find(({ request }) => request.id === context.params.id);
    if (!found) throw notFound('Không tìm thấy yêu cầu hỗ trợ.');
    if (found.request.status !== 'OPEN' && found.request.status !== 'ASSIGNED') {
      throw paperRule(409, 'Yêu cầu đã được nhận hoặc đã đóng.', 'SUPPORT_REQUEST_CLOSED', 'status');
    }
    change(found.request);
    return supportDto(data, found.campaign, found.request, found.request.status === 'ASSIGNED' ? ['ASSIGN_MENTOR', 'DECLINE'] : []);
  }));
}

route('PUT', '/platform/assessment-support/:id/mentor', (context) => platformChange(context, (request) => {
  const mentorUserId = (context.body as { mentorUserId?: string }).mentorUserId;
  if (mentorUserId !== MOCK_MENTOR.userId) throw paperRule(400, 'Chọn một mentor đang hoạt động.', 'MENTOR_INVALID', 'mentorUserId');
  request.status = 'ASSIGNED';
  request.handlerUserId = MOCK_MENTOR.userId;
  request.handlerName = MOCK_MENTOR.name;
  request.assignedAt = new Date().toISOString();
}), { permission: P.PLATFORM_ASSESSMENT_SUPPORT_MANAGE, message: 'Đã phân công mentor.' });

route('POST', '/platform/assessment-support/:id/decline', (context) => platformChange(context, (request) => {
  request.status = 'DECLINED';
  request.resolvedAt = new Date().toISOString();
  request.resolutionNote = checkReason((context.body as { note?: string }).note);
}), { permission: P.PLATFORM_ASSESSMENT_SUPPORT_MANAGE, message: 'Đã từ chối yêu cầu.' });

// ----- Report ----------------------------------------------------------------------------------------------

route('GET', `${BASE}/campaigns/:id/report`, (context) => {
  const data = context.org();
  return rule(() => {
    const { owner } = guard(context);
    const tasks = visibleTasks(context, data).filter((f) => f.campaign.id === context.params.id);
    const campaign = tasks[0]?.campaign;
    if (!campaign) throw notFound('Không tìm thấy đợt đánh giá.');
    const query = context.query as Record<string, string | undefined>;
    const departments = [...new Set(tasks.map((t) => t.task.departmentId).filter(Boolean))];
    const scope = owner ? 'Toàn công ty' : `Bộ phận: ${tasks.map((t) => taskTitleOf(data, t.task)).join(', ')}`;
    if (!owner && query.departmentId && !departments.includes(query.departmentId)) throw notFound('Không tìm thấy bộ phận trong phạm vi của bạn.');
    return reportOf(data, campaign, tasks.map((t) => t.task), {
      departmentId: query.departmentId || undefined,
      positionId: query.positionId || undefined,
      categoryId: query.categoryId || undefined,
      includeUnpublished: query.includeUnpublished === 'true',
    }, scope, new Date());
  });
}, { permission: P.POST_ASSESSMENT_REPORT_READ });

route('GET', `${BASE}/campaigns/:id/report.xlsx`, () => {
  throw new HttpError(409, 'Bản demo không tạo file Excel. Dùng “In / lưu PDF” hoặc chạy cùng API thật.', [{ field: 'file', message: 'MOCK_NO_EXCEL' }]);
}, { permission: P.POST_ASSESSMENT_REPORT_READ });

