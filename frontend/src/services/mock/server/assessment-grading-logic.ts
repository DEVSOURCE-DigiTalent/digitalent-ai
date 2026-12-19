import type {
  EvaluationInput,
  GradingBucket,
  GradingSheet,
  PostAssessmentReport,
  ReportPerson,
  ReportReason,
  ReportStage,
  SupportRequest,
  SupportStatus,
  SupportTarget,
} from '../../assessment-grading.service';
import type { PublishBlockers } from '../../post-assessment.service';
import {
  activeSections,
  assignmentDto,
  dueOf,
  filesOfSection,
  isGraded,
  isPending,
  isSubmitted,
  rule,
  sectionDto,
  type MockAssignment,
} from './assessment-paper-logic';
import {
  eligibility,
  headOf,
  MANAGERS_TASK_TITLE,
  type MockPostAssessmentCampaign,
  type MockPostAssessmentTask,
} from './post-assessment-logic';
import type { OrgData } from './types';

/**
 * Grading, publishing, support requests and the report of Đánh giá sau học (G4–G6) in mock mode: the same rules as the
 * backend's EvaluationWriter (spec §22: Đạt / Chưa đạt + a comment), PublishReadiness, PostAssessmentSupport and PostAssessmentReportBuilder, on the demo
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

const dayEnd = (day: string) => new Date(`${day}T23:59:59+07:00`).toISOString();

export const taskTitleOf = (data: OrgData, task: MockPostAssessmentTask) =>
  task.kind === 'MANAGERS' ? MANAGERS_TASK_TITLE : headOf(data, task.departmentId)?.departmentName ?? '';

// ----- The sheet ----------------------------------------------------------------------------------------

export function sheetOf(data: OrgData, campaign: MockPostAssessmentCampaign, task: MockPostAssessmentTask, a: MockAssignment,
  callerEmployeeId: string | undefined, handles: boolean, now: Date): GradingSheet {
  const sections = activeSections(task.paper!);
  const person = assignmentDto(data, a, callerEmployeeId, now);
  const evaluation = a.evaluation ?? null;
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
    campaignObjective: campaign.objective,
    reviewDueAt: dayEnd(campaign.reviewDueDate),
    paperTitle: a.title,
    sections: sections.map((s) => sectionDto(s, true)),
    answers: sections.map((section) => {
      const answer = a.answers?.find((x) => x.sectionId === section.id);
      return {
        sectionId: section.id,
        text: answer?.text ?? null,
        correctCount: answer?.autoPoints ?? null,
        questionCount: section.kind === 'MULTIPLE_CHOICE' ? section.questions.length : 0,
        choices: section.questions.map((q) => {
          const optionId = answer?.choices[q.id] ?? null;
          return { questionId: q.id, optionId, isCorrect: Boolean(q.options.find((o) => o.id === optionId)?.isCorrect) };
        }),
        files: filesOfSection(a, section.id),
      };
    }),
    evaluation: evaluation && {
      id: `ev-${a.id}`,
      ...evaluation,
      returnNote: evaluation.returnNote ?? null,
      approvedByName: evaluation.approvedByName ?? null,
      approvedAt: evaluation.approvedAt ?? null,
      publishedAt: evaluation.publishedAt ?? null,
    },
    // The mock never invents an AI reading.
    aiReview: null,
    aiAvailable: (a.answers ?? []).some((x) => Boolean(x.text?.trim())),
    aiConfigured: false,
    // As the server's GradingWork.CanGrade: whoever runs the task may change a finished grade until it is published.
    canGrade: handles && running && (a.status === 'SUBMITTED' || a.status === 'GRADED') && !a.reviewerUserId && evaluation?.status !== 'AWAITING_APPROVAL',
    canApprove: handles && running && a.status === 'SUBMITTED' && evaluation?.status === 'AWAITING_APPROVAL',
    isHandler: handles,
    externalReviewerName: a.reviewerName ?? null,
    previousId: at > 0 ? submitted[at - 1]!.id : null,
    nextId: at >= 0 && at < submitted.length - 1 ? submitted[at + 1]!.id : null,
  };
}

const FEEDBACK_MIN = 10;
const FEEDBACK_MAX = 4000;

/** Backend EvaluationWriter (spec §22): a draft may be empty; a finished grade needs Đạt / Chưa đạt and a comment. */
export function writeEvaluation(campaign: MockPostAssessmentCampaign, task: MockPostAssessmentTask, a: MockAssignment,
  input: EvaluationInput, complete: boolean, graderName: string, now: Date) {
  if (a.status !== 'SUBMITTED' && a.status !== 'GRADED') throw rule(409, 'Bài này đã chấm xong hoặc chưa nộp.', 'NOT_GRADABLE', 'status');
  if (campaign.status !== 'OPEN' || task.status === 'PUBLISHED') throw rule(409, 'Đợt hoặc nhiệm vụ không còn chạy.', 'CAMPAIGN_NOT_OPEN', 'status');
  if (a.evaluation?.status === 'AWAITING_APPROVAL') throw rule(409, 'Phiếu chấm đang chờ duyệt.', 'EVALUATION_AWAITING_APPROVAL', 'status');
  if (input.revision != null && (a.evaluation?.revision ?? 0) !== input.revision) {
    throw rule(409, 'Phiếu chấm vừa được lưu ở nơi khác. Tải lại để xem bản mới.', 'EVALUATION_CHANGED', 'revision');
  }
  if (input.verdict != null && input.verdict !== 'PASSED' && input.verdict !== 'FAILED') {
    throw rule(400, 'Kết luận là Đạt hoặc Chưa đạt.', 'VERDICT_INVALID', 'verdict');
  }
  const feedback = input.feedback?.trim() || null;
  if ((feedback ?? '').length > FEEDBACK_MAX) throw rule(400, `Nhận xét tối đa ${FEEDBACK_MAX} ký tự.`, 'VALIDATION', 'feedback');
  if (complete) {
    const missing: string[] = [];
    if (!input.verdict) missing.push('chưa chọn Đạt hay Chưa đạt');
    if (!feedback || feedback.length < FEEDBACK_MIN || !/[\p{L}\p{Nd}]/u.test(feedback)) missing.push(`nhận xét cần ít nhất ${FEEDBACK_MIN} ký tự`);
    if (missing.length > 0) throw rule(400, `Chưa hoàn tất được: ${missing.join(', ')}.`, 'EVALUATION_INCOMPLETE', 'evaluation');
  }
  a.evaluation = {
    status: complete ? 'FINAL' : 'DRAFT',
    revision: (a.evaluation?.revision ?? 0) + 1,
    verdict: input.verdict ?? null,
    feedback,
    returnNote: complete ? null : a.evaluation?.returnNote ?? null,
    graderName,
    gradedByOutside: false,
    approvedByName: complete ? graderName : null,
    approvedAt: complete ? now.toISOString() : null,
    evaluatedAt: now.toISOString(),
  };
  a.status = complete ? 'GRADED' : 'SUBMITTED';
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
  let passed = 0, failed = 0, expired = 0;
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
  }
  task.status = 'PUBLISHED';
  task.publishedAt = at;
  const campaignClosed = closeIfDone(campaign);
  return { passed, failed, expired, campaignClosed };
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

export function reportOf(data: OrgData, campaign: MockPostAssessmentCampaign, visibleTasks: MockPostAssessmentTask[],
  filter: { departmentId?: string; positionId?: string; includeUnpublished?: boolean }, scope: string, now: Date): PostAssessmentReport {
  const pools = eligibility(data, campaign.courseCodes, campaign.completedFrom, campaign.departmentIds);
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
      const reasons: ReportReason[] = [];
      if (stage === 'FAILED') reasons.push('FAILED');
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
        verdict: result?.verdict ?? null,
        feedback: result?.feedback ?? null,
        paperTitle: a.title,
        assignedByName: a.assignedByName ?? null,
        gradedByName: a.evaluation?.graderName ?? null,
        approvedByName: a.evaluation?.approvedByName ?? null,
        needsHelp: reasons,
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

  const graded = people.filter((p) => p.hasResult);
  const departmentsInCampaign = campaign.departmentIds.map((id) => data.departments.find((d) => d.id === id)).filter(Boolean)
    .map((d) => ({ id: d!.id, name: d!.name }));
  const positionIds = [...new Set(people.map((p) => p.positionId).filter((id): id is string => Boolean(id)))];
  // The server's order: not passed, then not handed in, then late, then by name.
  const rank = (p: ReportPerson) => (p.needsHelp.includes('FAILED') ? 0 : p.needsHelp.includes('NOT_SUBMITTED') ? 1 : 2);
  return {
    campaignId: campaign.id,
    campaignName: campaign.name,
    campaignStatus: campaign.status,
    objective: campaign.objective,
    scope,
    includeUnpublished: Boolean(filter.includeUnpublished),
    departmentId: filter.departmentId ?? null,
    positionId: filter.positionId ?? null,
    departments: departmentsInCampaign,
    positions: positionIds.map((id) => ({ id, name: data.positions.find((p) => p.id === id)?.name ?? '' })),
    eligible: progress.reduce((sum, r) => sum + r.eligible, 0),
    assigned: progress.reduce((sum, r) => sum + r.assigned, 0),
    submitted: progress.reduce((sum, r) => sum + r.submitted, 0),
    withResult: graded.length,
    passed: graded.filter((p) => p.verdict === 'PASSED').length,
    failed: graded.filter((p) => p.verdict === 'FAILED').length,
    notSubmitted: progress.reduce((sum, r) => sum + r.notSubmitted, 0),
    overdue: progress.reduce((sum, r) => sum + r.overdue, 0),
    progress,
    needsHelp: people.filter((p) => p.needsHelp.length > 0)
      .sort((a, b) => rank(a) - rank(b) || a.fullName.localeCompare(b.fullName, 'vi'))
      .map((p) => p.assignmentId),
    people,
    generatedAt: now.toISOString(),
  };
}
