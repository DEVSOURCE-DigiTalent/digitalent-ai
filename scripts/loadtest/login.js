// Kịch bản 1: đăng nhập. Mỗi người dùng ảo đăng nhập liên tục bằng một tài khoản mẫu, mỗi người một IP giả lập.
// Nghỉ 2,5 giây giữa hai lần đăng nhập: 24 lần mỗi phút mỗi IP, dưới giới hạn 30 lần mỗi phút của API.
import { sleep } from 'k6';
import { SUMMARY_STATS, login, stages, summarize, thresholds, userEmail } from './lib.js';

const SCENARIO = 'login';

export const options = {
  scenarios: {
    [SCENARIO]: { executor: 'ramping-vus', startVUs: 0, stages: stages(), gracefulRampDown: '10s' },
  },
  thresholds: thresholds(SCENARIO, ['POST /auth/login']),
  summaryTrendStats: SUMMARY_STATS,
};

export default function () {
  const n = ((__VU - 1) * 997 + __ITER) % 200 + 1;
  login(userEmail(n), __VU, undefined, {});
  sleep(2.5);
}

export function handleSummary(raw) {
  return summarize('login', SCENARIO, raw);
}
