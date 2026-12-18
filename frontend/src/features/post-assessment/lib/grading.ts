import type { Assignment, EvaluationStatus, Verdict } from '@/services/assessment-paper.service';
import type { EvaluationInput, GradingBucket, GradingSheet, SupportRequest, SupportStatus, SupportTarget } from '@/services/assessment-grading.service';
import type { PublishBlockers } from '@/services/post-assessment.service';
import { isGraded, isPending, isSubmitted } from './paper';
import { levelLabel, type Tone } from './post-assessment';

/**
 * Rules of a grade (spec §8 R18, §9), mirroring the server's GradingMath and EvaluationWriter: what the page shows while the
 * grader types, so a refusal from the server is the exception.
 */

export const GRADING_LIMITS = { comment: 2000, feedback: 4000 } as const;

/** Every level a criterion or a domain may get: 0 = below Cơ bản. */
export const levelName = (level: number) => (level <= 0 ? 'Chưa đạt Cơ bản' : levelLabel(level));

/** Two decimals, rounded half away from zero (server: Math.Round(…, 2, AwayFromZero)). */
const round2 = (value: number) => Math.sign(value) * Math.round(Math.abs(value) * 100 + Number.EPSILON) / 100;

export function percentOf(earned: number, max: number): number {
  if (max <= 0) return 0;
  return round2((Math.min(Math.max(earned, 0), max) * 100) / max);
}

/** "7,5" → 7.5; null while empty or not a number. */
export function readPoints(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** Why the points typed for a score line are refused (server: GradingMath.IsValidPoints); null = fine or empty. */
export function pointsProblem(text: string, max: number): string | null {
  if (!text.trim()) return null;
  const value = readPoints(text);
  if (value == null) return 'Nhập một số';
  if (value < 0 || value > max) return `Từ 0 đến ${formatScore(max)}`;
  if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) return 'Tối đa hai chữ số thập phân';
  return null;
}

export const formatScore = (value: number) => (Math.round(value * 100) / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
export const formatPercent = (value: number | null | undefined) => (value == null ? '—' : `${formatScore(value)}%`);

export interface GradingForm {
  /** Score line → the points as typed. */
  points: Record<string, string>;
  /** Score line → the grader's note. */
  notes: Record<string, string>;
  /** Criterion (competency) → level reached; null = not decided. */
  levels: Record<string, number | null>;
  criterionNotes: Record<string, string>;
  /** Domain (category) → level settled; null = not decided. */
  domains: Record<string, number | null>;
  verdict: Verdict | null;
  countsAsEvidence: boolean;
  feedback: string;
}

/** The form as saved, or empty for a paper not graded yet: the grader decides every level (Q4). */
export function formFromSheet(sheet: GradingSheet): GradingForm {
  const evaluation = sheet.evaluation;
  const points: Record<string, string> = {};
  const notes: Record<string, string> = {};
  for (const score of evaluation?.scores ?? []) {
    points[score.rubricItemId] = formatScore(score.points);
    if (score.comment) notes[score.rubricItemId] = score.comment;
  }
  const levels: Record<string, number | null> = {};
  const criterionNotes: Record<string, string> = {};
  for (const criterion of sheet.criteria) {
    const saved = evaluation?.criteria.find((c) => c.competencyId === criterion.competencyId);
    levels[criterion.competencyId] = saved?.achievedLevel ?? null;
    if (saved?.comment) criterionNotes[criterion.competencyId] = saved.comment;
  }
  const domains: Record<string, number | null> = {};
  for (const domain of sheet.domains) {
    domains[domain.categoryId] = evaluation?.domains.find((d) => d.categoryId === domain.categoryId)?.achievedLevel ?? null;
  }
  return {
    points,
    notes,
    levels,
    criterionNotes,
    domains,
    verdict: evaluation?.verdict ?? null,
    countsAsEvidence: evaluation?.countsAsEvidence ?? false,
    feedback: evaluation?.feedback ?? '',
  };
}

/** Score lines of the blocks a person grades, in paper order. */
export function scoreLines(sheet: Pick<GradingSheet, 'sections'>) {
  return sheet.sections.filter((s) => s.kind !== 'MULTIPLE_CHOICE').flatMap((s) => s.rubric.map((item) => ({ section: s, item })));
}

/** Points the grader gave so far that the server would take. */
function validPoints(sheet: Pick<GradingSheet, 'sections'>, form: Pick<GradingForm, 'points'>): Map<string, number> {
  const result = new Map<string, number>();
  for (const { item } of scoreLines(sheet)) {
    const text = form.points[item.id] ?? '';
    if (pointsProblem(text, item.maxPoints) == null) {
      const value = readPoints(text);
      if (value != null) result.set(item.id, value);
    }
  }
  return result;
}

/** The machine's points plus the grader's, over the paper's points (server: GradingMath.OverallOf). */
export function liveOverall(sheet: Pick<GradingSheet, 'sections' | 'autoPoints' | 'totalPoints'>, form: Pick<GradingForm, 'points'>) {
  const given = [...validPoints(sheet, form).values()].reduce((sum, p) => sum + p, 0);
  const earned = sheet.autoPoints + given;
  return { earned, total: sheet.totalPoints, percent: percentOf(earned, sheet.totalPoints) };
}

/** Points per criterion (server: GradingMath.ByCompetency): a question counts when answered right, a line what was given. */
export function livePointsByCriterion(sheet: Pick<GradingSheet, 'sections' | 'answers'>, form: Pick<GradingForm, 'points'>) {
  const right = new Set(sheet.answers.flatMap((a) => a.choices.filter((c) => c.isCorrect).map((c) => c.questionId)));
  const given = validPoints(sheet, form);
  const result = new Map<string, { earned: number; max: number; percent: number | null }>();
  const add = (competencyId: string | null | undefined, earned: number, max: number) => {
    if (!competencyId) return;
    const before = result.get(competencyId) ?? { earned: 0, max: 0, percent: null };
    const next = { earned: before.earned + earned, max: before.max + max };
    result.set(competencyId, { ...next, percent: next.max > 0 ? percentOf(next.earned, next.max) : null });
  };
  for (const section of sheet.sections) {
    if (section.kind === 'MULTIPLE_CHOICE') {
      for (const q of section.questions) add(q.competencyId, right.has(q.id) ? q.points : 0, q.points);
    } else {
      for (const item of section.rubric) add(item.competencyId, given.get(item.id) ?? 0, item.maxPoints);
    }
  }
  return result;
}

/** A starting point only: the expected level when the criterion's points reach the pass mark, one below otherwise. */
export function suggestedLevel(targetLevel: number, percent: number | null | undefined, passPercent: number): number {
  if (percent == null) return targetLevel;
  return percent >= passPercent ? targetLevel : Math.max(0, targetLevel - 1);
}

/** The lowest level its criteria reached; null while one is undecided (server: GradingMath.SuggestedDomainLevel). */
export function suggestedDomainLevel(levels: (number | null | undefined)[]): number | null {
  if (levels.length === 0 || levels.some((l) => l == null)) return null;
  return Math.min(...(levels as number[]));
}

/** Why the conclusion is refused (server: EvaluationWriter.Verdict). */
export function verdictProblem(verdict: Verdict | null, overall: number, passPercent: number): string | null {
  return verdict === 'PASSED' && overall < passPercent ? `Điểm tổng ${formatScore(overall)}% chưa tới ngưỡng đạt ${passPercent}%.` : null;
}

export function evidenceProblem(form: Pick<GradingForm, 'verdict' | 'countsAsEvidence'>): string | null {
  return form.countsAsEvidence && form.verdict !== 'PASSED' ? 'Chỉ bài kết luận Đạt mới được tính là minh chứng năng lực.' : null;
}

/** What "Hoàn tất chấm" still needs, worded as the server's EVALUATION_INCOMPLETE. */
export function missingToComplete(sheet: Pick<GradingSheet, 'sections' | 'criteria' | 'domains'>, form: GradingForm): string[] {
  const missing: string[] = [];
  const points = validPoints(sheet, form);
  const unscored = scoreLines(sheet).filter(({ item }) => !points.has(item.id)).length;
  if (unscored > 0) missing.push(`${unscored} mục chưa có điểm`);
  const undecided = sheet.criteria.filter((c) => form.levels[c.competencyId] == null).length;
  if (undecided > 0) missing.push(`${undecided} tiêu chí chưa chọn mức đạt`);
  const domainsLeft = sheet.domains.filter((d) => form.domains[d.categoryId] == null).length;
  if (domainsLeft > 0) missing.push(`${domainsLeft} lĩnh vực chưa chốt mức`);
  if (!form.verdict) missing.push('chưa có kết luận');
  return missing;
}

/** Problems that stop even a draft from being saved. */
export function formProblems(sheet: GradingSheet, form: GradingForm): string[] {
  const problems: string[] = [];
  const badLines = scoreLines(sheet).filter(({ item }) => pointsProblem(form.points[item.id] ?? '', item.maxPoints) != null).length;
  if (badLines > 0) problems.push(`${badLines} mục có điểm chưa hợp lệ`);
  const overall = liveOverall(sheet, form).percent;
  const verdict = verdictProblem(form.verdict, overall, sheet.passPercent);
  if (verdict) problems.push(verdict);
  const evidence = evidenceProblem(form);
  if (evidence) problems.push(evidence);
  if (form.feedback.length > GRADING_LIMITS.feedback) problems.push(`Nhận xét chung tối đa ${GRADING_LIMITS.feedback} ký tự`);
  return problems;
}

/** What goes to the server: empty points and levels are sent as null (a draft may be partial). */
export function inputOf(sheet: GradingSheet, form: GradingForm): EvaluationInput {
  return {
    revision: sheet.evaluation?.revision ?? 0,
    scores: scoreLines(sheet).map(({ item }) => ({
      rubricItemId: item.id,
      points: readPoints(form.points[item.id] ?? ''),
      comment: form.notes[item.id]?.trim() || null,
    })),
    criteria: sheet.criteria.map((c) => ({
      competencyId: c.competencyId,
      achievedLevel: form.levels[c.competencyId] ?? null,
      comment: form.criterionNotes[c.competencyId]?.trim() || null,
    })),
    domains: sheet.domains.map((d) => ({ categoryId: d.categoryId, achievedLevel: form.domains[d.categoryId] ?? null })),
    verdict: form.verdict,
    countsAsEvidence: form.verdict === 'PASSED' && form.countsAsEvidence,
    feedback: form.feedback.trim() || null,
  };
}

export function sameForm(a: GradingForm, b: GradingForm): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ----- Where a paper stands -------------------------------------------------------------------

export const EVALUATION_STATUS: Record<EvaluationStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Đang chấm', tone: 'info' },
  AWAITING_APPROVAL: { label: 'Chờ duyệt', tone: 'warn' },
  FINAL: { label: 'Đã chấm', tone: 'ok' },
};

/** One line for a paper in "Theo dõi": where its grade stands. */
export function gradeState(a: Pick<Assignment, 'status' | 'evaluationStatus' | 'score' | 'verdict' | 'publishedAt' | 'reviewerName'>): { label: string; tone: Tone } | null {
  if (a.status === 'PASSED' || a.status === 'FAILED') {
    return { label: `${a.status === 'PASSED' ? 'Đạt' : 'Chưa đạt'}${a.score != null ? ` · ${formatPercent(a.score)}` : ''}`, tone: a.status === 'PASSED' ? 'ok' : 'bad' };
  }
  if (!isSubmitted(a.status)) return null;
  if (isGraded(a.status)) {
    return { label: `${a.verdict === 'PASSED' ? 'Đạt' : 'Chưa đạt'}${a.score != null ? ` · ${formatPercent(a.score)}` : ''} · chưa công bố`, tone: 'info' };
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
