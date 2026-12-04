import type { PlatformOrganization, PlatformOverview } from '@/services/platform-admin.service';
import type { PlatformTrialItem } from '@/services/trial-program.service';
import { isTrialMentorScope, trialNeedsMentor } from '@/features/trial-program/lib/trial-mentor';

export type ActionSeverity = 'danger' | 'warn' | 'info';

/** One thing the platform admin should act on, with where to do it. `count` is left out for a yes/no item. */
export interface OverviewAction {
  key: string;
  severity: ActionSeverity;
  count?: number;
  /** The words after the count ("báo lỗi chưa xử lý"), or the whole sentence without a count. */
  label: string;
  /** The page where it is done. */
  to: string;
}

export interface OverviewActionInput {
  data: PlatformOverview;
  trials: PlatformTrialItem[];
  organizations: PlatformOrganization[];
  openFeedbacks: number;
  openBugs: number;
  now: number;
  /** Courses can be paused for sale (feature flag). */
  salesPause?: boolean;
}

const DUE_SOON_MS = 48 * 60 * 60 * 1000;
const ORDER: Record<ActionSeverity, number> = { danger: 0, warn: 1, info: 2 };

/**
 * What needs the platform admin now, most urgent first: what blocks people (bugs, suspended companies, locked accounts,
 * surveys that ended with nobody sending), what waits for DigiTalent (a mentor, a report, finals to grade) and what to
 * follow up (surveys ending soon, feedback, companies without an owner, framework drafts). Only what has something to
 * do is listed; the companies that bought and do not learn have their own card ("Đã mua, chưa học").
 */
export function overviewActions(input: OverviewActionInput): OverviewAction[] {
  const { data, trials, organizations, now } = input;
  const items: OverviewAction[] = [];
  const add = (key: string, severity: ActionSeverity, count: number, label: string, to: string) => {
    if (count > 0) items.push({ key, severity, count, label, to });
  };

  // Surveys still running with a deadline: ended with nobody sending, ended and waiting for the report, ending soon.
  const surveys = trials
    .filter((t) => t.stage !== 'REPORTED' && !t.converted && t.testDeadline)
    .map((t) => ({ trial: t, deadline: new Date(t.testDeadline!).getTime() }))
    .filter((s) => !Number.isNaN(s.deadline));
  const ended = surveys.filter((s) => s.deadline < now);

  add('bugs', 'danger', input.openBugs, 'báo lỗi chưa xử lý', '/platform/bug-reports');
  add('survey-empty', 'danger', ended.filter((s) => s.trial.submitted === 0).length, 'khảo sát đã hết hạn mà chưa ai nộp bài', '/platform/trials');
  add('suspended', 'danger', data.suspendedOrganizationCount, 'tổ chức đang tạm ngưng', '/platform/organizations?status=SUSPENDED');
  add('locked', 'danger', data.lockedUserCount, 'tài khoản đang bị khóa', '/platform/users?status=LOCKED');

  add('mentor', 'warn', trials.filter(trialNeedsMentor).length, 'doanh nghiệp dùng thử chưa có mentor', '/platform/mentors');
  add('survey-report', 'warn', ended.filter((s) => s.trial.submitted > 0).length, 'khảo sát đã hết hạn, chờ báo cáo', '/platform/trials');
  add('finals', 'warn', trials.filter(isTrialMentorScope).reduce((sum, t) => sum + (t.waitingFinals ?? 0), 0),
    'bài cuối khóa của doanh nghiệp dùng thử chờ mentor chấm', '/platform/trials');

  add('survey-due', 'info', surveys.filter((s) => s.deadline >= now && s.deadline - now <= DUE_SOON_MS && s.trial.submitted < s.trial.participants).length,
    'khảo sát hết hạn trong 48 giờ', '/platform/trials');
  add('feedbacks', 'info', input.openFeedbacks, 'góp ý chưa trả lời', '/platform/feedbacks');
  add('owner', 'info', organizations.filter((o) => !o.ownerEmail).length, 'tổ chức chưa có chủ doanh nghiệp', '/platform/organizations');
  add('framework', 'info', data.draftFrameworkCount, 'khung năng lực có bản nháp', '/platform/frameworks');
  if (input.salesPause) add('paused', 'info', data.pausedCourseCount, 'khóa đang tạm ngưng bán', '/platform/commerce');

  return items.map((item, index) => ({ item, index }))
    .sort((a, b) => ORDER[a.item.severity] - ORDER[b.item.severity] || a.index - b.index)
    .map(({ item }) => item);
}

/** The change from last month in %, or null when last month had nothing to compare with. */
export function monthChange(thisMonth: number, lastMonth: number): number | null {
  if (lastMonth <= 0) return null;
  return Math.round(((thisMonth - lastMonth) / lastMonth) * 100);
}
