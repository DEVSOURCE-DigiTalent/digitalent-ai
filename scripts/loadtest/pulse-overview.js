// Kịch bản 2: nhân viên mở trang học (GET /me/pulse/overview). Mỗi người dùng ảo giữ token của một tài khoản mẫu.
import { check, fail, sleep } from 'k6';
import { VUS, SUMMARY_STATS, call, data, login, stages, summarize, thresholds, userEmail } from './lib.js';

const SCENARIO = 'pulse_overview';
const OVERVIEW = 'GET /me/pulse/overview';

export const options = {
  setupTimeout: '300s',
  scenarios: {
    [SCENARIO]: { executor: 'ramping-vus', startVUs: 0, stages: stages(), gracefulRampDown: '10s' },
  },
  thresholds: thresholds(SCENARIO, [OVERVIEW]),
  summaryTrendStats: SUMMARY_STATS,
};

/** Đăng nhập trước cho từng người dùng ảo để số đo không lẫn thời gian bcrypt của đăng nhập. */
export function setup() {
  const users = [];
  for (let n = 1; n <= VUS; n++) {
    const token = login(userEmail(n), n, undefined, { phase: 'setup' });
    if (!token) fail(`Không đăng nhập được ${userEmail(n)}: đã chạy seed.sql trên cơ sở dữ liệu đo tải chưa?`);
    users.push({ n, token });
  }
  return { users };
}

export default function (ctx) {
  const user = ctx.users[(__VU - 1) % ctx.users.length];
  const res = call('GET', '/me/pulse/overview', user.token, user.n, OVERVIEW);
  check(res, {
    'overview 200': (r) => r.status === 200,
    'có danh sách khóa học': (r) => (data(r)?.courses?.length ?? 0) > 0,
  });
  sleep(1 + Math.random());
}

export function handleSummary(raw) {
  return summarize('pulse-overview', SCENARIO, raw);
}
