import type { Assignment, EvaluationStatus, Verdict } from '@/services/assessment-paper.service';
import type { EvaluationInput, GradingBucket, GradingSheet, SupportRequest, SupportStatus, SupportTarget } from '@/services/assessment-grading.service';
import type { PublishBlockers } from '@/services/post-assessment.service';
import { isGraded, isPending, isSubmitted } from './paper';
import { hasWords, type Tone } from './post-assessment';

/**
 * Rules of a grade (spec §22, v3.20), mirroring the server's EvaluationWriter: the grader concludes Đạt / Chưa đạt and
 * writes a comment for the employee. No points, no criterion, no level — a pass changes no competency level.
 */

/** Server: PostAssessments.FeedbackMinLength / FeedbackMaxLength. */
export const GRADING_LIMITS = { feedbackMin: 10, feedback: 4000 } as const;

export const VERDICT_LABEL: Record<Verdict, string> = { PASSED: 'Đạt', FAILED: 'Chưa đạt' };

export interface GradingForm {
  verdict: Verdict | null;
  feedback: string;
}

/** The grade as saved, or empty for a paper not graded yet. */
export function formFromSheet(sheet: Pick<GradingSheet, 'evaluation'>): GradingForm {
  return { verdict: sheet.evaluation?.verdict ?? null, feedback: sheet.evaluation?.feedback ?? '' };
}

/** A comment the server takes for a finished grade: at least 10 characters, with words. */
export const feedbackReady = (feedback: string) => feedback.trim().length >= GRADING_LIMITS.feedbackMin && hasWords(feedback);

/** What "Hoàn tất chấm" still needs, worded as the server's EVALUATION_INCOMPLETE. */
export function missingToComplete(form: GradingForm): string[] {
  const missing: string[] = [];
  if (!form.verdict) missing.push('chưa chọn Đạt hay Chưa đạt');
  if (!feedbackReady(form.feedback)) missing.push(`nhận xét cần ít nhất ${GRADING_LIMITS.feedbackMin} ký tự`);
  return missing;
}

/** Problems that stop even a draft from being saved. */
export function formProblems(form: GradingForm): string[] {
  return form.feedback.trim().length > GRADING_LIMITS.feedback ? [`Nhận xét tối đa ${GRADING_LIMITS.feedback} ký tự`] : [];
}

/** What goes to the server; a draft may leave both empty. */
export function inputOf(sheet: Pick<GradingSheet, 'evaluation'>, form: GradingForm): EvaluationInput {
  return { revision: sheet.evaluation?.revision ?? 0, verdict: form.verdict, feedback: form.feedback.trim() || null };
}

export function sameForm(a: GradingForm, b: GradingForm): boolean {
  return a.verdict === b.verdict && a.feedback.trim() === b.feedback.trim();
}

/** Multiple choice for reference: right answers over questions, summed over the paper; null when it has none. */
export function choiceTally(sheet: Pick<GradingSheet, 'answers'>): { correct: number; total: number } | null {
  const counted = sheet.answers.filter((a) => a.correctCount != null);
  if (counted.length === 0) return null;
  return { correct: counted.reduce((sum, a) => sum + a.correctCount!, 0), total: counted.reduce((sum, a) => sum + a.questionCount, 0) };
}

// ----- Where a paper stands -------------------------------------------------------------------

export const EVALUATION_STATUS: Record<EvaluationStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Đang chấm', tone: 'info' },
  AWAITING_APPROVAL: { label: 'Chờ duyệt', tone: 'warn' },
  FINAL: { label: 'Đã chấm', tone: 'ok' },
};

/** One line for a paper in "Theo dõi": where its grade stands. */
export function gradeState(a: Pick<Assignment, 'status' | 'evaluationStatus' | 'verdict' | 'publishedAt' | 'reviewerName'>): { label: string; tone: Tone } | null {
  if (a.status === 'PASSED' || a.status === 'FAILED') {
    return { label: a.status === 'PASSED' ? 'Đạt' : 'Chưa đạt', tone: a.status === 'PASSED' ? 'ok' : 'bad' };
  }
  if (!isSubmitted(a.status)) return null;
  if (isGraded(a.status)) {
    return { label: `${a.verdict === 'PASSED' ? 'Đạt' : 'Chưa đạt'} · chưa công bố`, tone: 'info' };
  }
  if (a.evaluationStatus === 'AWAITING_APPROVAL') return { label: 'Chờ bạn duyệt', tone: 'warn' };
  if (a.evaluationStatus === 'DRAFT') return { label: a.reviewerName ? `${a.reviewerName} đang chấm` : 'Đang chấm', tone: 'info' };
  return { label: a.reviewerName ? `Chờ ${a.reviewerName} chấm` : 'Chờ chấm', tone: 'warn' };
}

/** "Theo dõi" counts: handed in, graded for good, awaiting approval. */
export function gradingProgress(list: Assignment[]) {
  const live = list.filter((a) => a.status !== 'CANCELLED');
  const submitted = live.filter((a) => isSubmitted(a.status));
  return {
    total: live.length,
    submitted: submitted.length,
    graded: submitted.filter((a) => isGraded(a.status)).length,
    awaitingApproval: submitted.filter((a) => a.status === 'SUBMITTED' && a.evaluationStatus === 'AWAITING_APPROVAL').length,
    stillOpen: live.filter((a) => isPending(a.status)).length,
  };
}

/** Why "Công bố kết quả" is not open yet, one sentence per reason. */
export function publishBlockerLines(blockers: PublishBlockers | null | undefined): string[] {
  if (!blockers) return [];
  const lines: string[] = [];
  if (blockers.ungraded > 0) lines.push(`${blockers.ungraded} bài chưa chấm xong`);
  if (blockers.awaitingApproval > 0) lines.push(`${blockers.awaitingApproval} phiếu chấm chờ bạn duyệt`);
  if (blockers.stillOpen > 0) lines.push(`${blockers.stillOpen} người còn trong hạn nộp`);
  return lines;
}

// ----- Queue ----------------------------------------------------------------------------------

export const GRADING_BUCKETS: { value: GradingBucket; label: string; count: 'toGrade' | 'toApprove' | 'withReviewer' | 'awaiting' | 'graded' | 'published' }[] = [
  { value: 'TO_GRADE', label: 'Cần chấm', count: 'toGrade' },
  { value: 'TO_APPROVE', label: 'Cần duyệt', count: 'toApprove' },
  { value: 'WITH_REVIEWER', label: 'Người khác đang chấm', count: 'withReviewer' },
  { value: 'AWAITING', label: 'Chờ duyệt', count: 'awaiting' },
  { value: 'GRADED', label: 'Đã chấm', count: 'graded' },
  { value: 'PUBLISHED', label: 'Đã công bố', count: 'published' },
];

export const bucketLabel = (bucket: GradingBucket) => GRADING_BUCKETS.find((b) => b.value === bucket)?.label ?? bucket;

// ----- Support requests -----------------------------------------------------------------------

export const SUPPORT_STATUS: Record<SupportStatus, { label: string; tone: Tone }> = {
  OPEN: { label: 'Chờ nhận', tone: 'warn' },
  ASSIGNED: { label: 'Đã phân công', tone: 'info' },
  IN_PROGRESS: { label: 'Đang hỗ trợ', tone: 'info' },
  DONE: { label: 'Đã xong', tone: 'ok' },
  DECLINED: { label: 'Bị từ chối', tone: 'bad' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

export const SUPPORT_TARGET_LABEL = { RND: 'R&D công ty', MENTOR: 'Mentor DigiTalent' } as const;

export const SUPPORT_MESSAGE_MIN = 10;

/** "Soạn bài", "Chấm bài" or "Soạn và chấm bài". */
export function supportWork(request: Pick<SupportRequest, 'wantsCompose' | 'wantsGrading'>): string {
  if (request.wantsCompose && request.wantsGrading) return 'Soạn và chấm bài';
  return request.wantsCompose ? 'Soạn bài' : 'Chấm bài';
}

export const isLiveSupport = (status: SupportStatus) => status === 'OPEN' || status === 'ASSIGNED' || status === 'IN_PROGRESS';

/** The live request a task already has with R&D or with a mentor (the server allows one per target, SUPPORT_REQUEST_OPEN). */
export function liveSupportTo(list: SupportRequest[], target: SupportTarget): SupportRequest | null {
  return list.find((r) => r.target === target && isLiveSupport(r.status)) ?? null;
}

/** Helpers who took a grading request of the task and may be given papers (server: ActiveGradersAsync). */
export function activeGraders(list: SupportRequest[]): { userId: string; name: string; target: SupportTarget }[] {
  return list
    .filter((r) => r.status === 'IN_PROGRESS' && r.wantsGrading && r.handlerUserId)
    .map((r) => ({ userId: r.handlerUserId!, name: r.handlerName ?? SUPPORT_TARGET_LABEL[r.target], target: r.target }));
}

/** Why the "ask for help" form cannot be sent; null = ready. */
export function supportFormProblem(form: { target: SupportTarget | null; wantsCompose: boolean; wantsGrading: boolean; message: string }): string | null {
  if (!form.target) return 'Chọn gửi tới R&D hay mentor DigiTalent.';
  if (!form.wantsCompose && !form.wantsGrading) return 'Chọn việc cần hỗ trợ: soạn bài, chấm bài hoặc cả hai.';
  if (form.message.trim().length < SUPPORT_MESSAGE_MIN) return `Lời nhắn cần ít nhất ${SUPPORT_MESSAGE_MIN} ký tự.`;
  if (!/[\p{L}\p{Nd}]/u.test(form.message)) return 'Lời nhắn bằng chữ.';
  return null;
}
