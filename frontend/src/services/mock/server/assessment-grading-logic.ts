import type {
  EvaluationInput,
  GradingBucket,
  GradingSheet,
  PostAssessmentReport,
  ReportDomain,
  ReportPerson,
  ReportReason,
  ReportStage,
  SupportRequest,
  SupportStatus,
  SupportTarget,
} from '../../assessment-grading.service';
import type { PublishBlockers } from '../../post-assessment.service';
import { COMPETENCY_BY_ID } from './catalog';
import {
  activeSections,
  assignmentDto,
  dueOf,
  filesOfSection,
  isGraded,
  isPending,
  isSubmitted,
  pointsOf,
  rule,
  sectionDto,
  type MockAssignment,
  type MockEvaluation,
} from './assessment-paper-logic';
import {
  campaignCourses,
  campaignCriteria,
  eligibility,
  headOf,
  MANAGERS_TASK_TITLE,
  type MockPostAssessmentCampaign,
  type MockPostAssessmentTask,
} from './post-assessment-logic';
import type { OrgData } from './types';

/**
 * Grading, publishing, support requests and the report of Đánh giá sau học (G4–G6) in mock mode: the same rules as the
 * backend's EvaluationWriter, PublishReadiness, PostAssessmentSupport and PostAssessmentReportBuilder, on the demo
 * organization. No AI suggestion (the mock never invents one), no R&D account (a request to R&D answers RND_NOT_AVAILABLE).
 */

export interface MockSupportRequest {
  id: string;
  taskId: string;
  target: SupportTarget;
  wantsCompose: boolean;
  wantsGrading: boolean;
  message: string;
  status: SupportStatus;
  requestedByName: string;
  handlerUserId?: string | null;
  handlerName?: string | null;
  createdAt: string;
  assignedAt?: string | null;
  acceptedAt?: string | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
}

const round2 = (value: number) => Math.round(value * 100 + Number.EPSILON) / 100;
const percent = (earned: number, max: number) => (max <= 0 ? 0 : round2((Math.min(Math.max(earned, 0), max) * 100) / max));
const dayEnd = (day: string) => new Date(`${day}T23:59:59+07:00`).toISOString();

export const taskTitleOf = (data: OrgData, task: MockPostAssessmentTask) =>
  task.kind === 'MANAGERS' ? MANAGERS_TASK_TITLE : headOf(data, task.departmentId)?.departmentName ?? '';

// ----- The sheet ----------------------------------------------------------------------------------------

function domainsOf(campaign: MockPostAssessmentCampaign) {
  const criteria = campaignCriteria(campaign);
  const byDomain = new Map<string, { categoryId: string; number: number; name: string; maxLevel: number }>();
  for (const c of criteria) {
    const before = byDomain.get(c.categoryId);
    byDomain.set(c.categoryId, { categoryId: c.categoryId, number: c.domainNumber, name: c.domainName, maxLevel: Math.max(before?.maxLevel ?? 0, c.targetLevel) });
  }
  return [...byDomain.values()].sort((a, b) => a.number - b.number);
}

/** Highest tier of a campaign course the person completed in each domain (the mock has no survey nor position levels). */
function afterCourse(data: OrgData, campaign: MockPostAssessmentCampaign, employeeId: string): Map<string, number> {
  const pools = eligibility(data, campaign.courseCodes, campaign.completedFrom, campaign.departmentIds);
  const person = [...pools.departments.values()].flatMap((d) => d.eligible).concat(pools.managers).find((p) => p.employeeId === employeeId);
  const courses = campaignCourses(data, campaign);
  const levels = new Map<string, number>();
  for (const done of person?.completed ?? []) {
    const course = courses.find((c) => c.code === done.code);
    if (course) levels.set(course.categoryId, Math.max(levels.get(course.categoryId) ?? 0, course.tier));
  }
  return levels;
}

function choicesRight(task: MockPostAssessmentTask, a: MockAssignment): Set<string> {
  const right = new Set<string>();
  for (const section of activeSections(task.paper!)) {
    const answer = a.answers?.find((x) => x.sectionId === section.id);
    for (const q of section.questions) {
      if (q.options.find((o) => o.id === answer?.choices[q.id])?.isCorrect) right.add(q.id);
    }
  }
  return right;
}

function pointsByCriterion(task: MockPostAssessmentTask, a: MockAssignment, given: Map<string, number>) {
  const right = choicesRight(task, a);
  const result = new Map<string, { earned: number; max: number }>();
  const add = (id: string | null | undefined, earned: number, max: number) => {
    if (!id) return;
    const before = result.get(id) ?? { earned: 0, max: 0 };
    result.set(id, { earned: before.earned + earned, max: before.max + max });
  };
  for (const section of activeSections(task.paper!)) {
    if (section.kind === 'MULTIPLE_CHOICE') section.questions.forEach((q) => add(q.competencyId, right.has(q.id) ? q.points : 0, q.points));
    else section.rubric.forEach((item) => add(item.competencyId, given.get(item.id) ?? 0, item.maxPoints));
  }
  return result;
}

const autoPointsOf = (a: MockAssignment) => (a.answers ?? []).reduce((sum, x) => sum + (x.autoPoints ?? 0), 0);

export function sheetOf(data: OrgData, campaign: MockPostAssessmentCampaign, task: MockPostAssessmentTask, a: MockAssignment,
  callerEmployeeId: string | undefined, handles: boolean, now: Date): GradingSheet {
  const sections = activeSections(task.paper!);
  const person = assignmentDto(data, a, callerEmployeeId, now);
  const evaluation = a.evaluation ?? null;
  const given = new Map((evaluation?.scores ?? []).map((s) => [s.rubricItemId, s.points]));
  const byCriterion = pointsByCriterion(task, a, given);
  const after = afterCourse(data, campaign, a.employeeId);
  const submitted = (task.assignments ?? []).filter((x) => isSubmitted(x.status) && x.employeeId !== callerEmployeeId)
    .sort((x, y) => (x.submittedAt ?? '').localeCompare(y.submittedAt ?? ''));
  const at = submitted.findIndex((x) => x.id === a.id);
  const running = campaign.status === 'OPEN' && task.status !== 'PUBLISHED';
  return {
    person: {
      assignmentId: a.id,
      employeeId: a.employeeId,
      fullName: person.fullName,
      employeeCode: person.employeeCode,
      departmentName: person.departmentName,
      positionName: person.positionName,
      status: a.status,
      dueAt: dueOf(a),
      submittedAt: a.submittedAt ?? null,
    },
    taskId: task.id,
    taskTitle: taskTitleOf(data, task),
    campaignId: campaign.id,
    campaignName: campaign.name,
    passPercent: campaign.passPercent,
    reviewDueAt: dayEnd(campaign.reviewDueDate),
    paperTitle: a.title,
    sections: sections.map((s) => sectionDto(s, true)),
    answers: sections.map((section) => {
      const answer = a.answers?.find((x) => x.sectionId === section.id);
      return {
        sectionId: section.id,
        text: answer?.text ?? null,
        autoPoints: answer?.autoPoints ?? null,
        maxPoints: answer?.maxPoints ?? pointsOf(section),
        choices: section.questions.map((q) => {
          const optionId = answer?.choices[q.id] ?? null;
          const correct = Boolean(q.options.find((o) => o.id === optionId)?.isCorrect);
          return { questionId: q.id, optionId, isCorrect: correct, points: correct ? q.points : 0 };
        }),
        files: filesOfSection(a, section.id),
      };
    }),
    totalPoints: sections.reduce((sum, s) => sum + pointsOf(s), 0),
    autoPoints: autoPointsOf(a),
    criteria: campaignCriteria(campaign).map((c) => {
      const points = byCriterion.get(c.competencyId) ?? { earned: 0, max: 0 };
      const share = points.max > 0 ? percent(points.earned, points.max) : null;
      return {
        competencyId: c.competencyId,
        competencyCode: c.competencyCode,
        competencyName: c.competencyName,
        categoryId: c.categoryId,
        domainNumber: c.domainNumber,
        domainName: c.domainName,
        targetLevel: c.targetLevel,
        rubric: c.rubric,
        earned: points.earned,
        max: points.max,
        percent: share,
        suggestedLevel: share == null ? c.targetLevel : share >= campaign.passPercent ? c.targetLevel : Math.max(0, c.targetLevel - 1),
      };
    }),
    domains: domainsOf(campaign).map((d) => ({ ...d, survey: null, afterCourse: after.get(d.categoryId) ?? null, required: null })),
    evaluation: evaluation && {
      id: `ev-${a.id}`,
      ...evaluation,
      returnNote: evaluation.returnNote ?? null,
      approvedByName: evaluation.approvedByName ?? null,
      approvedAt: evaluation.approvedAt ?? null,
      publishedAt: evaluation.publishedAt ?? null,
      scores: evaluation.scores.map((s) => ({ ...s, aiPoints: null })),
      criteria: evaluation.criteria.map((c) => ({ ...c, score: (() => {
        const p = byCriterion.get(c.competencyId);
        return p && p.max > 0 ? percent(p.earned, p.max) : null;
      })(), confirming: false })),
    },
    aiReviews: [],
    aiSectionIds: sections.filter((s) => s.kind === 'ESSAY' || ((s.kind === 'AUDIO_SCENARIO' || s.kind === 'VIDEO_SCENARIO') && s.settings.answerMode === 'TEXT')).map((s) => s.id),
    aiConfigured: false,
    canGrade: handles && running && a.status === 'SUBMITTED' && evaluation?.status !== 'AWAITING_APPROVAL' && evaluation?.status !== 'FINAL',
    canApprove: handles && running && a.status === 'SUBMITTED' && evaluation?.status === 'AWAITING_APPROVAL',
    isHandler: handles,
    externalReviewerName: a.reviewerName ?? null,
    previousId: at > 0 ? submitted[at - 1]!.id : null,
    nextId: at >= 0 && at < submitted.length - 1 ? submitted[at + 1]!.id : null,
  };
}

/** Backend EvaluationWriter: points in range, levels within the expected one, PASSED only from the pass mark, evidence only when PASSED. */
export function writeEvaluation(campaign: MockPostAssessmentCampaign, task: MockPostAssessmentTask, a: MockAssignment,
  input: EvaluationInput, complete: boolean, graderName: string, now: Date) {
  if (a.status !== 'SUBMITTED') throw rule(409, 'Bài này đã chấm xong hoặc chưa nộp.', 'NOT_GRADABLE', 'status');
  if (campaign.status !== 'OPEN' || task.status === 'PUBLISHED') throw rule(409, 'Đợt hoặc nhiệm vụ không còn chạy.', 'CAMPAIGN_NOT_OPEN', 'status');
  if (a.evaluation?.status === 'AWAITING_APPROVAL') throw rule(409, 'Phiếu chấm đang chờ duyệt.', 'EVALUATION_AWAITING_APPROVAL', 'status');
  if (input.revision != null && (a.evaluation?.revision ?? 0) !== input.revision) {
    throw rule(409, 'Phiếu chấm vừa được lưu ở nơi khác. Tải lại để xem bản mới.', 'EVALUATION_CHANGED', 'revision');
  }
  const sections = activeSections(task.paper!);
  const items = new Map(sections.filter((s) => s.kind !== 'MULTIPLE_CHOICE').flatMap((s) => s.rubric).map((i) => [i.id, i]));
  const scores: MockEvaluation['scores'] = [];
  for (const score of input.scores ?? []) {
    const item = items.get(score.rubricItemId);
    if (!item) throw rule(400, 'Có mục chấm không thuộc bài này.', 'EVALUATION_ITEM_INVALID', 'scores');
    if (score.points == null) continue;
    if (score.points < 0 || score.points > item.maxPoints || Math.abs(score.points * 100 - Math.round(score.points * 100)) > 1e-6) {
      throw rule(400, `Điểm của “${item.title}” phải từ 0 đến ${item.maxPoints}, tối đa hai chữ số thập phân.`, 'SCORE_OUT_OF_RANGE', 'scores');
    }
    scores.push({ rubricItemId: item.id, points: score.points, comment: score.comment?.trim() || null });
  }
  const criteria = new Map(campaign.criteria.map((c) => [c.competencyId, c]));
  const levels: MockEvaluation['criteria'] = [];
  for (const level of input.criteria ?? []) {
    const criterion = criteria.get(level.competencyId);
    if (!criterion) throw rule(400, 'Có tiêu chí không thuộc đợt này.', 'EVALUATION_ITEM_INVALID', 'criteria');
    if (level.achievedLevel == null) continue;
    if (level.achievedLevel < 0 || level.achievedLevel > criterion.targetLevel) {
      throw rule(400, `Mức đạt của tiêu chí phải từ 0 đến ${criterion.targetLevel} (mức cần đạt).`, 'LEVEL_OUT_OF_RANGE', 'criteria');
    }
    levels.push({ competencyId: level.competencyId, achievedLevel: level.achievedLevel, comment: level.comment?.trim() || null });
  }
  const domainMax = new Map(domainsOf(campaign).map((d) => [d.categoryId, d.maxLevel]));
  const domains: MockEvaluation['domains'] = [];
  for (const domain of input.domains ?? []) {
    const max = domainMax.get(domain.categoryId);
    if (max == null) throw rule(400, 'Có lĩnh vực không thuộc tiêu chí của đợt.', 'EVALUATION_ITEM_INVALID', 'domains');
    if (domain.achievedLevel == null) continue;
    if (domain.achievedLevel < 0 || domain.achievedLevel > max) throw rule(400, `Mức của lĩnh vực phải từ 0 đến ${max}.`, 'LEVEL_OUT_OF_RANGE', 'domains');
    domains.push({ categoryId: domain.categoryId, achievedLevel: domain.achievedLevel });
  }
  const total = sections.reduce((sum, s) => sum + pointsOf(s), 0);
  const overall = percent(autoPointsOf(a) + scores.reduce((sum, s) => sum + s.points, 0), total);
  if (input.verdict === 'PASSED' && overall < campaign.passPercent) {
    throw rule(400, `Điểm tổng ${overall}% chưa tới ngưỡng đạt ${campaign.passPercent}% của đợt.`, 'VERDICT_BELOW_PASS', 'verdict');
  }
  if (input.countsAsEvidence && input.verdict !== 'PASSED') {
    throw rule(400, 'Chỉ bài kết luận Đạt mới được tính là minh chứng năng lực.', 'EVIDENCE_REQUIRES_PASS', 'countsAsEvidence');
  }
  if (complete) {
    const missing: string[] = [];
    const unscored = [...items.keys()].filter((id) => !scores.some((s) => s.rubricItemId === id)).length;
    if (unscored > 0) missing.push(`${unscored} mục chưa có điểm`);
    const undecided = [...criteria.keys()].filter((id) => !levels.some((l) => l.competencyId === id)).length;
    if (undecided > 0) missing.push(`${undecided} tiêu chí chưa chọn mức đạt`);
    const domainsLeft = [...domainMax.keys()].filter((id) => !domains.some((d) => d.categoryId === id)).length;
    if (domainsLeft > 0) missing.push(`${domainsLeft} lĩnh vực chưa chốt mức`);
    if (!input.verdict) missing.push('chưa có kết luận');
    if (missing.length > 0) throw rule(400, `Chưa hoàn tất được: ${missing.join(', ')}.`, 'EVALUATION_INCOMPLETE', 'evaluation');
  }
  a.evaluation = {
    status: complete ? 'FINAL' : 'DRAFT',
    revision: (a.evaluation?.revision ?? 0) + 1,
    overallScore: overall,
    verdict: input.verdict ?? null,
    countsAsEvidence: Boolean(input.countsAsEvidence),
    feedback: input.feedback?.trim() || null,
    returnNote: complete ? null : a.evaluation?.returnNote ?? null,
    graderName,
    gradedByOutside: false,
    approvedByName: complete ? graderName : null,
    approvedAt: complete ? now.toISOString() : null,
    evaluatedAt: now.toISOString(),
    scores,
    criteria: levels,
    domains,
  };
  if (complete) a.status = 'GRADED';
}

// ----- Queue ---------------------------------------------------------------------------------------------

export function bucketOf(a: MockAssignment): GradingBucket {
  if (a.status === 'PASSED' || a.status === 'FAILED') return 'PUBLISHED';
  if (a.evaluation?.status === 'FINAL') return 'GRADED';
  if (a.evaluation?.status === 'AWAITING_APPROVAL') return 'TO_APPROVE';
  return 'TO_GRADE';
}

// ----- Publishing ----------------------------------------------------------------------------------------

export function blockersOf(task: MockPostAssessmentTask, now: Date): PublishBlockers {
  const live = (task.assignments ?? []).filter((a) => a.status !== 'CANCELLED');
  const blockers = {
    ungraded: live.filter((a) => a.status === 'SUBMITTED' && (a.evaluation?.status ?? 'DRAFT') === 'DRAFT').length,
    awaitingApproval: live.filter((a) => a.status === 'SUBMITTED' && a.evaluation?.status === 'AWAITING_APPROVAL').length,
    stillOpen: live.filter((a) => isPending(a.status) && now.getTime() <= new Date(dueOf(a)).getTime()).length,
  };
  return { ...blockers, any: blockers.ungraded + blockers.awaitingApproval + blockers.stillOpen > 0 };
}

export function publishTask(campaign: MockPostAssessmentCampaign, task: MockPostAssessmentTask, now: Date) {
  if (task.status === 'PUBLISHED') throw rule(409, 'Kết quả của nhiệm vụ này đã công bố.', 'RESULTS_PUBLISHED', 'status');
  if (campaign.status !== 'OPEN' || !(task.status === 'OPEN' || task.status === 'ASSIGNED')) {
    throw rule(409, 'Đợt hoặc nhiệm vụ không còn chạy.', 'CAMPAIGN_NOT_OPEN', 'status');
  }
  const live = (task.assignments ?? []).filter((a) => a.status !== 'CANCELLED');
  if (live.length === 0) {
    throw rule(409, 'Chưa giao bài cho ai nên không có kết quả để công bố. Chọn "Không giao" nếu bộ phận không làm bài.', 'NOTHING_TO_PUBLISH', 'status');
  }
  const blockers = blockersOf(task, now);
  if (blockers.any) {
    const parts = [
      blockers.ungraded > 0 && `${blockers.ungraded} bài chưa chấm xong`,
      blockers.awaitingApproval > 0 && `${blockers.awaitingApproval} phiếu chấm chờ duyệt`,
      blockers.stillOpen > 0 && `${blockers.stillOpen} người còn hạn nộp`,
    ].filter(Boolean);
    throw rule(409, `Chưa công bố được: ${parts.join(', ')}.`, 'RESULTS_NOT_READY', 'status');
  }
  let passed = 0, failed = 0, expired = 0, evidences = 0;
  const at = now.toISOString();
  for (const a of live) {
    a.publishedAt = at;
    if (isPending(a.status)) {
      a.status = 'EXPIRED';
      expired++;
      continue;
    }
    a.evaluation!.publishedAt = at;
    a.status = a.evaluation!.verdict === 'PASSED' ? 'PASSED' : 'FAILED';
    if (a.status === 'PASSED') passed++; else failed++;
    if (a.evaluation!.countsAsEvidence && a.status === 'PASSED') evidences += a.evaluation!.criteria.filter((c) => c.achievedLevel > 0).length;
  }
  task.status = 'PUBLISHED';
  task.publishedAt = at;
  const campaignClosed = closeIfDone(campaign);
  return { passed, failed, expired, evidences, campaignClosed };
}

/** The task detail of G1–G3 gains what G4/G5 need (backend GetPostAssessmentTaskUseCase). */
export function publishFields(campaign: MockPostAssessmentCampaign, task: MockPostAssessmentTask, canManage: boolean, now: Date) {
  const live = (task.assignments ?? []).filter((a) => a.status !== 'CANCELLED');
  const running = canManage && campaign.status === 'OPEN';
  const blockers = live.length > 0 && task.status !== 'PUBLISHED' ? blockersOf(task, now) : null;
  return {
    canPublish: running && blockers != null && !blockers.any,
    publishBlockers: blockers,
    canSkip: running && task.status === 'OPEN' && live.length === 0,
    // The demo has no R&D account.
    researchAvailable: false,
  };
}

/** Every task published, skipped or cancelled: the campaign closes (backend PostAssessmentClosing). */
export function closeIfDone(campaign: MockPostAssessmentCampaign): boolean {
  const done = campaign.tasks.every((t) => t.status === 'PUBLISHED' || t.status === 'SKIPPED' || t.status === 'CANCELLED');
  if (done && campaign.status === 'OPEN') {
    campaign.status = 'CLOSED';
    return true;
  }
  return false;
}

// ----- Support requests ----------------------------------------------------------------------------------

export function supportDto(data: OrgData, campaign: MockPostAssessmentCampaign, request: MockSupportRequest, actions: string[]): SupportRequest {
  const task = campaign.tasks.find((t) => t.id === request.taskId)!;
  const live = (task.assignments ?? []).filter((a) => a.status !== 'CANCELLED');
  const toGrade = request.wantsGrading ? live.filter((a) => isSubmitted(a.status) && a.reviewerUserId === request.handlerUserId && request.handlerUserId) : [];
  return {
    id: request.id,
    campaignId: campaign.id,
    campaignName: campaign.name,
    taskId: task.id,
    taskTitle: taskTitleOf(data, task),
    organizationName: data.settings.name,
    target: request.target,
    wantsCompose: request.wantsCompose,
    wantsGrading: request.wantsGrading,
    message: request.message,
    status: request.status,
    requestedByName: request.requestedByName,
    handlerUserId: request.handlerUserId ?? null,
    handlerName: request.handlerName ?? null,
    createdAt: request.createdAt,
    assignedAt: request.assignedAt ?? null,
    acceptedAt: request.acceptedAt ?? null,
    resolvedAt: request.resolvedAt ?? null,
    resolutionNote: request.resolutionNote ?? null,
    submitDueAt: dayEnd(campaign.submitDueDate),
    reviewDueAt: dayEnd(campaign.reviewDueDate),
    papersToGrade: toGrade.length,
    papersLeft: toGrade.filter((a) => !isGraded(a.status) && a.evaluation?.status !== 'AWAITING_APPROVAL').length,
    actions: actions as SupportRequest['actions'],
  };
}

// ----- Report --------------------------------------------------------------------------------------------

const average = (values: number[]) => (values.length === 0 ? null : round2(values.reduce((a, b) => a + b, 0) / values.length));

export function reportOf(data: OrgData, campaign: MockPostAssessmentCampaign, visibleTasks: MockPostAssessmentTask[],
  filter: { departmentId?: string; positionId?: string; categoryId?: string; includeUnpublished?: boolean }, scope: string, now: Date): PostAssessmentReport {
  const pools = eligibility(data, campaign.courseCodes, campaign.completedFrom, campaign.departmentIds);
  const criteria = campaignCriteria(campaign);
  const domains = domainsOf(campaign);
  const employee = (id: string) => data.employees.find((e) => e.id === id);
  const counts = (a: MockAssignment) => {
    const e = employee(a.employeeId);
    return (!filter.departmentId || e?.departmentId === filter.departmentId) && (!filter.positionId || e?.jobPositionId === filter.positionId);
  };
  const resultOf = (a: MockAssignment) => a.evaluation?.status === 'FINAL' && a.evaluation.verdict && (a.publishedAt || filter.includeUnpublished)
    ? a.evaluation : null;

  const people: ReportPerson[] = [];
  const progress = visibleTasks.map((task) => {
    const live = (task.assignments ?? []).filter((a) => a.status !== 'CANCELLED' && counts(a));
    const eligibleCount = task.kind === 'MANAGERS' ? pools.managers.length : pools.departments.get(task.departmentId ?? '')?.eligibleCount ?? 0;
    // As the server's report: a late paper not sent is still "assigned" (flagged overdue); only an expired one is "not
    // submitted"; "graded" = a finished grade, counted as passed / failed once published (or when asked to include them).
    let submitted = 0, passed = 0, failed = 0, graded = 0, notSubmitted = 0, overdue = 0;
    for (const a of live) {
      const result = resultOf(a);
      const late = isPending(a.status) && now.getTime() > new Date(dueOf(a)).getTime();
      const stage: ReportStage = a.status === 'EXPIRED' ? 'NOT_SUBMITTED'
        : result ? (result.verdict === 'PASSED' ? 'PASSED' : 'FAILED')
        : a.evaluation?.status === 'FINAL' ? 'GRADED' : isSubmitted(a.status) ? 'SUBMITTED' : 'ASSIGNED';
      if (late) overdue++;
      if (stage === 'NOT_SUBMITTED') notSubmitted++;
      if (stage !== 'ASSIGNED' && stage !== 'NOT_SUBMITTED') submitted++;
      if (stage === 'GRADED' || stage === 'PASSED' || stage === 'FAILED') graded++;
      if (stage === 'PASSED') passed++;
      if (stage === 'FAILED') failed++;
      const e = employee(a.employeeId);
      const after = afterCourse(data, campaign, a.employeeId);
      const personDomains = domains.map((d) => ({
        categoryId: d.categoryId,
        survey: null,
        afterCourse: after.get(d.categoryId) ?? null,
        afterAssessment: result ? result.domains.find((x) => x.categoryId === d.categoryId)?.achievedLevel ?? null : null,
        required: d.maxLevel,
      }));
      const personCriteria = criteria.map((c) => ({
        competencyId: c.competencyId,
        targetLevel: c.targetLevel,
        score: null,
        achievedLevel: result ? result.criteria.find((x) => x.competencyId === c.competencyId)?.achievedLevel ?? null : null,
      }));
      const missingCriteria = personCriteria.filter((c) => c.achievedLevel != null && c.achievedLevel < c.targetLevel).length;
      const reasons: ReportReason[] = [];
      if (stage === 'FAILED') reasons.push('FAILED');
      if (missingCriteria > 0) reasons.push('BELOW_LEVEL');
      if (stage === 'NOT_SUBMITTED') reasons.push('NOT_SUBMITTED');
      if (late) reasons.push('OVERDUE');
      people.push({
        assignmentId: a.id,
        employeeId: a.employeeId,
        employeeCode: e?.employeeCode ?? '',
        fullName: e?.fullName ?? '',
        departmentId: e?.departmentId ?? null,
        departmentName: data.departments.find((d) => d.id === e?.departmentId)?.name ?? '',
        positionId: e?.jobPositionId ?? null,
        positionName: data.positions.find((p) => p.id === e?.jobPositionId)?.name ?? null,
        taskId: task.id,
        taskTitle: taskTitleOf(data, task),
        stage,
        overdue: late,
        dueAt: a.dueAt,
        reopenedUntil: a.reopenedUntil ?? null,
        submittedAt: a.submittedAt ?? null,
        hasResult: Boolean(result),
        published: Boolean(a.publishedAt),
        publishedAt: a.publishedAt ?? null,
        score: result?.overallScore ?? null,
        verdict: result?.verdict ?? null,
        countsAsEvidence: Boolean(result?.countsAsEvidence),
        paperTitle: a.title,
        assignedByName: a.assignedByName ?? null,
        gradedByName: a.evaluation?.graderName ?? null,
        approvedByName: a.evaluation?.approvedByName ?? null,
        criteria: personCriteria,
        domains: personDomains,
        needsHelp: reasons,
        missingCriteria,
      });
    }
    return {
      taskId: task.id,
      title: taskTitleOf(data, task),
      kind: task.kind,
      handlerName: task.kind === 'MANAGERS' || task.handledByOwner ? 'Chủ doanh nghiệp' : headOf(data, task.departmentId)?.name ?? null,
      status: task.status,
      eligible: eligibleCount,
      assigned: live.length,
      submitted,
      graded,
      passed,
      failed,
      notSubmitted,
      overdue,
      publishedAt: task.publishedAt ?? null,
    };
  });

  const shownDomains = domains.filter((d) => !filter.categoryId || d.categoryId === filter.categoryId);
  const domainLevels: ReportDomain[] = shownDomains.map((d) => {
    // Only people with a result count (the server's rule); the demo has no survey, so that moment stays empty.
    const rows = people.filter((p) => p.hasResult)
      .map((p) => p.domains.find((x) => x.categoryId === d.categoryId)!)
      .filter((r) => r.afterAssessment != null);
    const required = rows.filter((r) => r.required > 0);
    const compared = rows.filter((r) => r.afterCourse != null);
    const changes = compared.map((r) => r.afterAssessment! - r.afterCourse!);
    return {
      categoryId: d.categoryId,
      number: d.number,
      name: d.name,
      people: rows.length,
      surveyed: 0,
      withRequired: required.length,
      surveyAverage: null,
      afterCourseAverage: average(compared.map((r) => r.afterCourse!)),
      afterAssessmentAverage: average(rows.map((r) => r.afterAssessment!)),
      requiredAverage: average(required.map((r) => r.required)),
      metAtSurvey: 0,
      metAfterCourse: required.filter((r) => r.afterCourse != null && r.afterCourse >= r.required).length,
      metAfterAssessment: required.filter((r) => r.afterAssessment! >= r.required).length,
      higher: changes.filter((c) => c > 0).length,
      same: changes.filter((c) => c === 0).length,
      lower: changes.filter((c) => c < 0).length,
      averageChange: average(changes),
    };
  });
  const graded = people.filter((p) => p.hasResult);
  const scored = graded.filter((p) => p.score != null);
  const bandOf = (score: number) => Math.min(9, Math.max(0, Math.floor(score / 10)));
  const scores = Array.from({ length: 10 }, (_, i) => ({
    from: i * 10,
    to: i === 9 ? 100 : i * 10 + 9,
    passed: scored.filter((p) => p.verdict === 'PASSED' && bandOf(p.score!) === i).length,
    failed: scored.filter((p) => p.verdict !== 'PASSED' && bandOf(p.score!) === i).length,
  }));
  const reportCriteria = criteria.filter((c) => !filter.categoryId || c.categoryId === filter.categoryId).map((c) => {
    const levels = graded.map((p) => p.criteria.find((x) => x.competencyId === c.competencyId)?.achievedLevel).filter((l): l is number => l != null);
    return {
      competencyId: c.competencyId,
      code: c.competencyCode,
      name: c.competencyName,
      categoryId: c.categoryId,
      domainNumber: c.domainNumber,
      domainName: c.domainName,
      targetLevel: c.targetLevel,
      graded: levels.length,
      averageScore: null,
      met: levels.filter((l) => l >= c.targetLevel).length,
    };
  });
  const departmentsInCampaign = campaign.departmentIds.map((id) => data.departments.find((d) => d.id === id)).filter(Boolean)
    .map((d) => ({ id: d!.id, name: d!.name }));
  const positionIds = [...new Set(people.map((p) => p.positionId).filter((id): id is string => Boolean(id)))];
  return {
    campaignId: campaign.id,
    campaignName: campaign.name,
    campaignStatus: campaign.status,
    passPercent: campaign.passPercent,
    scope,
    includeUnpublished: Boolean(filter.includeUnpublished),
    departmentId: filter.departmentId ?? null,
    positionId: filter.positionId ?? null,
    categoryId: filter.categoryId ?? null,
    departments: departmentsInCampaign,
    positions: positionIds.map((id) => ({ id, name: data.positions.find((p) => p.id === id)?.name ?? '' })),
    domains: domains.map((d) => ({ id: d.categoryId, name: d.name, number: d.number })),
    eligible: progress.reduce((sum, r) => sum + r.eligible, 0),
    assigned: progress.reduce((sum, r) => sum + r.assigned, 0),
    submitted: progress.reduce((sum, r) => sum + r.submitted, 0),
    withResult: graded.length,
    passed: graded.filter((p) => p.verdict === 'PASSED').length,
    failed: graded.filter((p) => p.verdict === 'FAILED').length,
    notSubmitted: progress.reduce((sum, r) => sum + r.notSubmitted, 0),
    overdue: progress.reduce((sum, r) => sum + r.overdue, 0),
    averageScore: average(scored.map((p) => p.score!)),
    progress,
    domainLevels,
    scores,
    criteria: reportCriteria,
    needsHelp: people.filter((p) => p.needsHelp.length > 0)
      .sort((a, b) => b.missingCriteria - a.missingCriteria || (a.score ?? -1) - (b.score ?? -1) || a.fullName.localeCompare(b.fullName, 'vi'))
      .map((p) => p.assignmentId),
    people,
    generatedAt: now.toISOString(),
  };
}

export const competencyName = (id: string) => COMPETENCY_BY_ID.get(id)?.name ?? '';
