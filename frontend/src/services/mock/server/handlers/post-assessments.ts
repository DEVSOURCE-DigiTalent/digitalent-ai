import { PERMISSIONS } from '../../../../hooks/use-permission';
import type { CampaignForm, CampaignListItem } from '../../../post-assessment.service';
import { CATEGORIES, COMPETENCIES } from '../catalog';
import { forbidden, HttpError, notFound, pageRequest, paginate } from '../http';
import {
  applyOpened,
  campaignCourses,
  campaignCriteria,
  campaignDetail,
  catalogCourses,
  checkForm,
  eligibility,
  flagsOf,
  headOf,
  listItem,
  MANAGERS_TASK_TITLE,
  PostAssessmentRuleError,
  startOf,
  syncTasks,
  taskSummary,
  type MockPostAssessmentCampaign,
  type MockPostAssessmentTask,
} from '../post-assessment-logic';
import { route, type RequestContext } from '../router';
import type { OrgData } from '../types';

/**
 * Mock of PostAssessmentCampaignsController / PostAssessmentTasksController (Đánh giá sau học, G1). Same rules as the
 * backend (post-assessment-logic.ts); campaigns live in the organization's mock data.
 */
const P = PERMISSIONS;
const BASE = '/post-assessments';

const newId = () => `pa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function guard(context: RequestContext) {
  const user = context.session;
  if (user.enterpriseTrialStatus && !user.enterpriseTrialPurchased) {
    throw forbidden('Đánh giá sau học mở khi doanh nghiệp mua khóa học đầu tiên.');
  }
  return { owner: user.roles.includes('OWNER'), employeeId: user.employeeId };
}

function rule<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof PostAssessmentRuleError) throw new HttpError(error.status, error.message, [{ field: error.field, message: error.code }]);
    throw error;
  }
}

const campaignsOf = (data: OrgData) => data.postAssessments ?? [];

/** Departments the caller heads now. */
const headed = (data: OrgData, employeeId: string | undefined) =>
  new Set(data.departments.filter((d) => employeeId && d.managerEmployeeId === employeeId && d.status !== 'ARCHIVED').map((d) => d.id));

/** Task ids the caller may read (null = every task: the owner). */
function visibleTaskIds(data: OrgData, owner: boolean, employeeId: string | undefined): Set<string> | null {
  if (owner) return null;
  const mine = headed(data, employeeId);
  return new Set(campaignsOf(data).flatMap((c) => c.tasks)
    .filter((t) => t.kind === 'DEPARTMENT' && t.departmentId && mine.has(t.departmentId) && !t.handledByOwner
      && t.status !== 'WAITING' && t.status !== 'CANCELLED')
    .map((t) => t.id));
}

function findCampaign(data: OrgData, id: string): MockPostAssessmentCampaign {
  const campaign = campaignsOf(data).find((c) => c.id === id);
  if (!campaign) throw notFound('Không tìm thấy đợt đánh giá.');
  return campaign;
}

function detailFor(data: OrgData, campaign: MockPostAssessmentCampaign, owner: boolean, employeeId: string | undefined) {
  const visible = visibleTaskIds(data, owner, employeeId);
  if (!owner && (campaign.status === 'DRAFT' || !campaign.tasks.some((t) => visible?.has(t.id)))) throw notFound('Không tìm thấy đợt đánh giá.');
  return campaignDetail(data, campaign, owner, visible, new Date());
}

route('GET', `${BASE}/campaigns`, (context) => {
  const { owner, employeeId } = guard(context);
  const data = context.org();
  const visible = visibleTaskIds(data, owner, employeeId);
  const now = new Date();
  const status = String(context.query.status ?? '');
  const search = String(context.query.search ?? '').trim().toLowerCase();
  const rank = (c: MockPostAssessmentCampaign) => (c.status === 'OPEN' ? 0 : c.status === 'SCHEDULED' ? 1 : 2);
  const campaigns = campaignsOf(data)
    .filter((c) => owner || (c.status !== 'DRAFT' && c.tasks.some((t) => visible?.has(t.id))))
    .filter((c) => (status ? c.status === status : c.status !== 'ARCHIVED'))
    .filter((c) => !search || c.name.toLowerCase().includes(search))
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt));
  const items: CampaignListItem[] = campaigns.map((c) => listItem(data, c, visible, owner, now));
  const attention = owner
    ? campaignsOf(data).filter((c) => c.status === 'OPEN' || c.status === 'SCHEDULED').flatMap((c) => c.tasks.flatMap((t) =>
      flagsOf(data, c, t, now).map((reason) => ({
        campaignId: c.id,
        campaignName: c.name,
        taskId: t.id,
        departmentId: t.departmentId ?? null,
        departmentName: t.kind === 'MANAGERS' ? MANAGERS_TASK_TITLE : headOf(data, t.departmentId)?.departmentName ?? '',
        reason,
        assignDueAt: new Date(`${c.assignDueDate}T23:59:59+07:00`).toISOString(),
      }))))
    : [];
  return { campaigns: paginate(items, pageRequest(context.query)), needsAttention: attention };
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_READ });

route('GET', `${BASE}/campaigns/form-options`, (context) => {
  guard(context);
  const data = context.org();
  return {
    courses: catalogCourses(data).sort((a, b) => a.domainNumber - b.domainNumber || a.tier - b.tier),
    departments: data.departments.filter((d) => d.status !== 'ARCHIVED').map((d) => {
      const head = headOf(data, d.id);
      return { id: d.id, name: d.name, headName: head?.name ?? null, hasActiveHead: Boolean(head?.active) };
    }).sort((a, b) => a.name.localeCompare(b.name, 'vi')),
    domains: CATEGORIES.map((category) => ({
      categoryId: category.id,
      number: category.sortOrder,
      name: category.name,
      competencies: COMPETENCIES.filter((c) => c.categoryId === category.id).map((c) => ({ id: c.id, code: c.code, name: c.name })),
    })),
  };
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_MANAGE });

route('POST', `${BASE}/campaigns/eligibility-preview`, (context) => {
  guard(context);
  const body = context.body as { courseCodes?: string[]; completedFrom?: string | null; departmentIds?: string[] };
  const pools = eligibility(context.org(), body.courseCodes ?? [], body.completedFrom, [...new Set(body.departmentIds ?? [])]);
  const departments = [...pools.departments.values()].map(({ eligible: _eligible, ...d }) => d).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return {
    departments,
    managersEligibleCount: pools.managers.length,
    managersNotCompletedCount: pools.managersNotCompleted,
    totalEligible: departments.reduce((sum, d) => sum + d.eligibleCount, 0) + pools.managers.length,
  };
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_MANAGE });

route('GET', `${BASE}/campaigns/:id`, (context) => {
  const { owner, employeeId } = guard(context);
  const data = context.org();
  return detailFor(data, findCampaign(data, context.params.id), owner, employeeId);
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_READ });

route('POST', `${BASE}/campaigns`, (context) => {
  const { owner, employeeId } = guard(context);
  return context.update((data) => {
    const form = rule(() => checkForm(data, context.body as unknown as CampaignForm));
    if (!form.name) throw new HttpError(400, 'Nhập tên đợt.', [{ field: 'name', message: 'Nhập tên đợt.' }]);
    const now = new Date().toISOString();
    const campaign: MockPostAssessmentCampaign = {
      id: newId(),
      name: form.name,
      objective: form.objective,
      status: 'DRAFT',
      completedFrom: form.completedFrom ?? null,
      startDate: form.startDate,
      assignDueDate: form.assignDueDate,
      submitDueDate: form.submitDueDate,
      reviewDueDate: form.reviewDueDate,
      passPercent: form.passPercent,
      courseCodes: form.courseCodes,
      departmentIds: form.departmentIds,
      criteria: form.criteria.map((c) => ({ id: newId(), ...c })),
      tasks: [],
      createdAt: now,
      updatedAt: now,
    };
    data.postAssessments = [...campaignsOf(data), campaign];
    return detailFor(data, campaign, owner, employeeId);
  });
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_MANAGE, message: 'Đã lưu bản nháp.' });

route('PUT', `${BASE}/campaigns/:id`, (context) => {
  const { owner, employeeId } = guard(context);
  return context.update((data) => {
    const campaign = findCampaign(data, context.params.id);
    if (!['DRAFT', 'SCHEDULED', 'OPEN'].includes(campaign.status)) {
      throw new HttpError(409, 'Đợt đã đóng, hủy hoặc lưu trữ: không sửa được.', [{ field: 'status', message: 'CAMPAIGN_NOT_EDITABLE' }]);
    }
    const form = rule(() => checkForm(data, context.body as unknown as CampaignForm, campaign.departmentIds));
    rule(() => {
      if (campaign.status === 'DRAFT') {
        Object.assign(campaign, {
          name: form.name, objective: form.objective, completedFrom: form.completedFrom ?? null, startDate: form.startDate,
          assignDueDate: form.assignDueDate, submitDueDate: form.submitDueDate, reviewDueDate: form.reviewDueDate,
          passPercent: form.passPercent, courseCodes: form.courseCodes, departmentIds: form.departmentIds,
          criteria: form.criteria.map((c) => ({ id: campaign.criteria.find((x) => x.competencyId === c.competencyId)?.id ?? newId(), ...c })),
        });
      } else {
        applyOpened(campaign, form);
        syncTasks(campaign, new Date().toISOString(), newId);
      }
    });
    campaign.updatedAt = new Date().toISOString();
    return detailFor(data, campaign, owner, employeeId);
  });
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_MANAGE, message: 'Đã lưu đợt đánh giá.' });

route('POST', `${BASE}/campaigns/:id/open`, (context) => {
  const { owner, employeeId } = guard(context);
  return context.update((data) => {
    const campaign = findCampaign(data, context.params.id);
    const fail = (message: string, field: string, code = 'CAMPAIGN_INCOMPLETE') => new HttpError(400, message, [{ field, message: code }]);
    if (campaign.status !== 'DRAFT') throw new HttpError(409, 'Đợt này đã được mở.', [{ field: 'status', message: 'CAMPAIGN_NOT_DRAFT' }]);
    if (!campaign.objective.trim()) throw fail('Nhập mục tiêu của đợt trước khi mở.', 'objective');
    if (campaign.courseCodes.length === 0) throw fail('Chọn ít nhất một khóa học.', 'courseCodes');
    if (campaign.departmentIds.length === 0) throw fail('Chọn ít nhất một bộ phận tham gia.', 'departmentIds');
    if (campaign.criteria.length === 0) throw fail('Thêm ít nhất một tiêu chí.', 'criteria');
    const now = new Date();
    if (new Date(`${campaign.assignDueDate}T23:59:59+07:00`).getTime() <= now.getTime()) {
      throw fail('Hạn giao bài đã qua. Lùi các hạn rồi mở đợt.', 'dates', 'CAMPAIGN_DATES_INVALID');
    }
    campaign.status = new Date(startOf(campaign.startDate)).getTime() <= now.getTime() ? 'OPEN' : 'SCHEDULED';
    campaign.openedAt = now.toISOString();
    campaign.updatedAt = now.toISOString();
    syncTasks(campaign, now.toISOString(), newId);
    return detailFor(data, campaign, owner, employeeId);
  });
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_MANAGE, message: 'Đã mở đợt đánh giá.' });

route('POST', `${BASE}/campaigns/:id/cancel`, (context) => {
  const { owner, employeeId } = guard(context);
  const reason = String((context.body as { reason?: string })?.reason ?? '').trim();
  if (reason.length < 10) throw new HttpError(400, 'Lý do hủy cần ít nhất 10 ký tự.', [{ field: 'reason', message: 'Lý do hủy cần ít nhất 10 ký tự.' }]);
  return context.update((data) => {
    const campaign = findCampaign(data, context.params.id);
    if (campaign.status !== 'SCHEDULED' && campaign.status !== 'OPEN') {
      throw new HttpError(409, 'Đợt không còn chạy.', [{ field: 'status', message: 'CAMPAIGN_NOT_OPEN' }]);
    }
    campaign.status = 'CANCELLED';
    campaign.cancelledAt = new Date().toISOString();
    campaign.cancelReason = reason;
    campaign.updatedAt = campaign.cancelledAt;
    for (const task of campaign.tasks) if (task.status !== 'PUBLISHED') task.status = 'CANCELLED';
    return detailFor(data, campaign, owner, employeeId);
  });
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_MANAGE, message: 'Đã hủy đợt đánh giá.' });

route('POST', `${BASE}/campaigns/:id/archive`, (context) => {
  guard(context);
  return context.update((data) => {
    const campaign = findCampaign(data, context.params.id);
    if (!['DRAFT', 'CLOSED', 'CANCELLED'].includes(campaign.status)) {
      throw new HttpError(409, 'Đợt đang chạy: hủy đợt trước khi lưu trữ.', [{ field: 'status', message: 'CAMPAIGN_RUNNING' }]);
    }
    campaign.status = 'ARCHIVED';
    campaign.updatedAt = new Date().toISOString();
    return true;
  });
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_MANAGE, message: 'Đã lưu trữ đợt đánh giá.' });

route('PUT', `${BASE}/campaigns/:id/tasks/:taskId/handler`, (context) => {
  const { owner, employeeId } = guard(context);
  const byOwner = Boolean((context.body as { byOwner?: boolean })?.byOwner);
  return context.update((data) => {
    const campaign = findCampaign(data, context.params.id);
    const task = campaign.tasks.find((t) => t.id === context.params.taskId);
    if (!task) throw notFound('Không tìm thấy nhiệm vụ đánh giá.');
    if (campaign.status !== 'SCHEDULED' && campaign.status !== 'OPEN') {
      throw new HttpError(409, 'Đợt không còn chạy.', [{ field: 'status', message: 'CAMPAIGN_NOT_OPEN' }]);
    }
    if (task.kind !== 'DEPARTMENT' || !['WAITING', 'OPEN', 'ASSIGNED'].includes(task.status)) {
      throw new HttpError(409, 'Nhiệm vụ này không đổi người phụ trách được.', [{ field: 'taskId', message: 'TASK_NOT_ACTIVE' }]);
    }
    if (!byOwner && !headOf(data, task.departmentId)?.active) {
      throw new HttpError(409, 'Bộ phận chưa có trưởng phòng đang hoạt động. Chọn trưởng phòng trước.', [{ field: 'departmentId', message: 'NO_DEPARTMENT_MANAGER' }]);
    }
    task.handledByOwner = byOwner;
    campaign.updatedAt = new Date().toISOString();
    return detailFor(data, campaign, owner, employeeId);
  });
}, { permission: P.POST_ASSESSMENT_CAMPAIGN_MANAGE });

/** Tasks the caller works on: a head's own departments, the owner's MANAGERS / taken-over tasks. */
function mine(data: OrgData, owner: boolean, employeeId: string | undefined): { campaign: MockPostAssessmentCampaign; task: MockPostAssessmentTask }[] {
  const headedIds = headed(data, employeeId);
  return campaignsOf(data).filter((c) => c.status !== 'ARCHIVED').flatMap((campaign) => campaign.tasks
    .filter((t) => t.status !== 'WAITING' && t.status !== 'CANCELLED')
    .filter((t) => (t.kind === 'DEPARTMENT' && t.departmentId && headedIds.has(t.departmentId) && !t.handledByOwner)
      || (owner && (t.kind === 'MANAGERS' || t.handledByOwner)))
    .map((task) => ({ campaign, task })));
}

route('GET', `${BASE}/tasks/mine`, (context) => {
  const { owner, employeeId } = guard(context);
  const data = context.org();
  const now = new Date();
  return mine(data, owner, employeeId).map(({ campaign, task }) => {
    const pools = eligibility(data, campaign.courseCodes, campaign.completedFrom, task.departmentId ? [task.departmentId] : campaign.departmentIds);
    return {
      task: taskSummary(data, campaign, task, pools, now),
      campaignName: campaign.name,
      campaignStatus: campaign.status,
      startsAt: startOf(campaign.startDate),
      assignDueAt: new Date(`${campaign.assignDueDate}T23:59:59+07:00`).toISOString(),
      submitDueAt: new Date(`${campaign.submitDueDate}T23:59:59+07:00`).toISOString(),
      reviewDueAt: new Date(`${campaign.reviewDueDate}T23:59:59+07:00`).toISOString(),
      domainNames: [...new Set(campaignCourses(data, campaign).map((c) => c.domainName))],
    };
  }).sort((a, b) => (a.task.status === 'OPEN' ? 0 : 1) - (b.task.status === 'OPEN' ? 0 : 1) || a.assignDueAt.localeCompare(b.assignDueAt));
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });

route('GET', `${BASE}/tasks/:taskId`, (context) => {
  const { owner, employeeId } = guard(context);
  const data = context.org();
  const visible = visibleTaskIds(data, owner, employeeId);
  const campaign = campaignsOf(data).find((c) => c.tasks.some((t) => t.id === context.params.taskId));
  const task = campaign?.tasks.find((t) => t.id === context.params.taskId);
  if (!campaign || !task || campaign.status === 'DRAFT' || (visible !== null && !visible.has(task.id))) {
    throw notFound('Không tìm thấy nhiệm vụ đánh giá.');
  }
  const pools = eligibility(data, campaign.courseCodes, campaign.completedFrom, task.departmentId ? [task.departmentId] : campaign.departmentIds);
  const pool = task.departmentId ? pools.departments.get(task.departmentId) : undefined;
  const handles = task.kind === 'MANAGERS' || task.handledByOwner ? owner : headOf(data, task.departmentId)?.employeeId === employeeId;
  return {
    task: taskSummary(data, campaign, task, pools, new Date()),
    campaign: {
      id: campaign.id,
      name: campaign.name,
      objective: campaign.objective,
      status: campaign.status,
      completedFrom: campaign.completedFrom ?? null,
      startsAt: startOf(campaign.startDate),
      assignDueAt: new Date(`${campaign.assignDueDate}T23:59:59+07:00`).toISOString(),
      submitDueAt: new Date(`${campaign.submitDueDate}T23:59:59+07:00`).toISOString(),
      reviewDueAt: new Date(`${campaign.reviewDueDate}T23:59:59+07:00`).toISOString(),
      passPercent: campaign.passPercent,
      courses: campaignCourses(data, campaign),
      criteria: campaignCriteria(campaign),
    },
    eligible: task.kind === 'MANAGERS' ? pools.managers : pool?.eligible ?? [],
    notCompletedCount: task.kind === 'MANAGERS' ? pools.managersNotCompleted : pool?.notCompletedCount ?? 0,
    headsElsewhereCount: pool?.headsElsewhereCount ?? 0,
    canManage: Boolean(handles),
  };
}, { permission: P.POST_ASSESSMENT_TASK_MANAGE });
