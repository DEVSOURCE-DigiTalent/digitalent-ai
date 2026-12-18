// Kịch bản 3: bảng điều khiển của Owner, hai báo cáo nặng nhất: learning-activity và course-progress.
// Một tài khoản Owner (USER_EMAIL, mặc định owner@digitalent.ai); các người dùng ảo dùng chung token.
import { check, fail, sleep } from 'k6';
import { PASSWORD, SUMMARY_STATS, call, login, stages, summarize, thresholds } from './lib.js';

const SCENARIO = 'owner_dashboard';
const ACTIVITY = 'GET /intelligence/reports/learning-activity';
const PROGRESS = 'GET /intelligence/reports/course-progress';

export const options = {
  setupTimeout: '120s',
  scenarios: {
    [SCENARIO]: { executor: 'ramping-vus', startVUs: 0, stages: stages(), gracefulRampDown: '10s' },
  },
  thresholds: thresholds(SCENARIO, [ACTIVITY, PROGRESS]),
  summaryTrendStats: SUMMARY_STATS,
};

export function setup() {
  const email = __ENV.USER_EMAIL || 'owner@digitalent.ai';
  const token = login(email, 1, PASSWORD, { phase: 'setup' });
  if (!token) fail(`Không đăng nhập được ${email}.`);
  return { token };
}

export default function (ctx) {
  const activity = call('GET', '/intelligence/reports/learning-activity', ctx.token, __VU, ACTIVITY);
  check(activity, { 'learning-activity 200': (r) => r.status === 200 });
  sleep(0.5);
  const progress = call('GET', '/intelligence/reports/course-progress', ctx.token, __VU, PROGRESS);
  check(progress, { 'course-progress 200': (r) => r.status === 200 });
  sleep(1 + Math.random());
}

export function handleSummary(raw) {
  return summarize('owner-dashboard', SCENARIO, raw);
}
