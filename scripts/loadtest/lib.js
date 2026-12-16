// Phần dùng chung của các kịch bản k6: địa chỉ, đăng nhập, bậc tải, ngưỡng và bản tóm tắt.
// Mọi giá trị đổi được bằng biến môi trường k6 (-e NAME=value), xem README.md.
import http from 'k6/http';
import { check } from 'k6';

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:5000';
export const API = `${BASE_URL}/api/v1`;
export const PASSWORD = __ENV.USER_PASSWORD || 'Admin@1234';
export const USER_PREFIX = __ENV.USER_PREFIX || 'load';
export const USER_COUNT = Number(__ENV.USER_COUNT || 200);
export const VUS = Number(__ENV.VUS || 50);
export const COURSE_CODE = __ENV.COURSE_CODE || 'M1-F';

// Ngưỡng của đặc tả: p95 < 800 ms, lỗi < 1% ở 50 người dùng ảo.
export const P95_MS = Number(__ENV.P95_MS || 800);
export const MAX_ERROR_RATE = Number(__ENV.MAX_ERROR_RATE || 0.01);

/** Email của người dùng mẫu thứ n (1..USER_COUNT), khớp scripts/loadtest/seed.sql. */
export function userEmail(n) {
  return `${USER_PREFIX}${String(((n - 1) % USER_COUNT) + 1).padStart(4, '0')}@digitalent.ai`;
}

/**
 * Địa chỉ giả lập cho mỗi người dùng ảo. API tin X-Forwarded-For từ mạng nội bộ và loopback (ProxyHeaders), và
 * giới hạn đăng nhập 30 lần mỗi phút cho mỗi IP. Chạy từ một máy thì mọi người dùng ảo cùng một IP và chỉ đo
 * được bộ giới hạn, không đo được máy chủ; mỗi người dùng ảo một IP là cách mô phỏng nhiều máy khách thật.
 */
export function clientIp(n) {
  return `10.${(n >> 8) & 255}.${n & 255}.7`;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export function headers(token, n) {
  return {
    ...JSON_HEADERS,
    'X-Forwarded-For': clientIp(n),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** Đăng nhập, trả về accessToken. Dừng bài đo nếu đăng nhập hỏng: không có token thì mọi số đo phía sau vô nghĩa. */
export function login(email, n, password = PASSWORD, tags = {}) {
  const res = http.post(`${API}/auth/login`, JSON.stringify({ email, password }), {
    headers: headers(null, n),
    tags: { name: 'POST /auth/login', ...tags },
  });
  const ok = check(res, { 'login 200': (r) => r.status === 200 });
  if (!ok) return null;
  return res.json('data.accessToken');
}

/** Gọi API đã đăng nhập; `name` là nhãn cố định để k6 gom số đo theo điểm cuối thay vì theo từng URL. */
export function call(method, path, token, n, name, body) {
  const url = `${API}${path}`;
  const params = { headers: headers(token, n), tags: { name } };
  return method === 'GET' ? http.get(url, params) : http.post(url, body === undefined ? '{}' : JSON.stringify(body), params);
}

export function data(res) {
  try {
    return JSON.parse(res.body).data;
  } catch (_e) {
    return null;
  }
}

/** Bậc tải: tăng dần lên VUS trong 1 phút, giữ 3 phút, giảm trong 15 giây. QUICK=1 rút gọn để thử kịch bản. */
export function stages() {
  return __ENV.QUICK === '1'
    ? [{ duration: '10s', target: VUS }, { duration: '20s', target: VUS }, { duration: '5s', target: 0 }]
    : [{ duration: '1m', target: VUS }, { duration: '3m', target: VUS }, { duration: '15s', target: 0 }];
}

/**
 * Ngưỡng theo kịch bản và theo từng điểm cuối. Lọc theo thẻ `scenario` để các lệnh chuẩn bị trong setup() không
 * lẫn vào số đo; mỗi điểm cuối có ngưỡng riêng nên báo cáo nói rõ điểm nào chậm.
 */
export function thresholds(scenario, endpoints) {
  const t = {
    [`http_req_duration{scenario:${scenario}}`]: [`p(95)<${P95_MS}`],
    [`http_req_failed{scenario:${scenario}}`]: [`rate<${MAX_ERROR_RATE}`],
  };
  for (const name of endpoints) {
    t[`http_req_duration{scenario:${scenario},name:${name}}`] = [`p(95)<${P95_MS}`];
  }
  return t;
}

export const SUMMARY_STATS = ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'];

function fmt(v) {
  return v === undefined ? 'chưa đo' : `${v.toFixed(1)}`;
}

/**
 * Bản tóm tắt in ra màn hình và lưu JSON (results/<kịch bản>-<ngày>.json), kèm ngày, máy, dữ liệu và commit do
 * run.sh truyền vào. Mỗi ngưỡng trượt được in thành một dòng "TRƯỢT" nêu tên số đo, nên một lần chạy thất bại
 * không thể trông như một bảng xanh.
 */
export function summarize(script, scenario, raw) {
  const m = raw.metrics;
  const dur = m['http_req_duration{scenario:' + scenario + '}'];
  const failed = m['http_req_failed{scenario:' + scenario + '}'];
  const reqs = m['http_reqs{scenario:' + scenario + '}'] || m.http_reqs;
  const lines = [];
  const failedThresholds = [];
  for (const [name, metric] of Object.entries(m)) {
    for (const [expr, res] of Object.entries(metric.thresholds || {})) {
      if (!res.ok) failedThresholds.push(`${name} ${expr}`);
    }
  }

  lines.push(`\n=== ${script} (kịch bản ${scenario}) ===`);
  if (dur) {
    const v = dur.values;
    lines.push(`thời gian phản hồi (ms): trung vị ${fmt(v.med)}, p90 ${fmt(v['p(90)'])}, p95 ${fmt(v['p(95)'])}, p99 ${fmt(v['p(99)'])}, lớn nhất ${fmt(v.max)}`);
  } else {
    lines.push('thời gian phản hồi: chưa đo (kịch bản không gửi được yêu cầu nào)');
  }
  if (reqs) lines.push(`yêu cầu: ${reqs.values.count} (${fmt(reqs.values.rate)}/giây)`);
  if (failed) lines.push(`tỷ lệ lỗi: ${(failed.values.rate * 100).toFixed(2)}%`);
  if (m.quiz_submissions) lines.push(`lần nộp bài ghi vào cơ sở dữ liệu: ${m.quiz_submissions.values.count}`);
  if (m.quiz_rounds_already_passed) lines.push(`vòng không nộp vì đã đạt: ${m.quiz_rounds_already_passed.values.count}`);
  for (const [name, metric] of Object.entries(m)) {
    const match = name.match(/^http_req_duration\{scenario:[^,}]+,name:(.+)\}$/);
    if (match) {
      lines.push(`  ${match[1].padEnd(52)} p95 ${fmt(metric.values['p(95)']).padStart(8)}  p99 ${fmt(metric.values['p(99)']).padStart(8)}`);
    }
  }
  if (failedThresholds.length === 0) {
    lines.push('KẾT QUẢ: ĐẠT mọi ngưỡng');
  } else {
    for (const f of failedThresholds) lines.push(`TRƯỢT ngưỡng: ${f}`);
    lines.push(`KẾT QUẢ: KHÔNG ĐẠT (${failedThresholds.length} ngưỡng trượt, k6 thoát với mã khác 0)`);
  }

  const meta = {
    script,
    scenario,
    date: __ENV.RUN_DATE || '',
    machine: __ENV.MACHINE || 'chưa ghi',
    data: __ENV.DATA_SIZE || 'chưa ghi',
    commit: __ENV.COMMIT || 'chưa ghi',
    virtualUsers: VUS,
    baseUrl: BASE_URL,
  };
  const out = { stdout: lines.join('\n') + '\n' };
  if (__ENV.RESULTS_DIR) {
    out[`${__ENV.RESULTS_DIR}/${script}.json`] = JSON.stringify({ meta, failedThresholds, summary: raw }, null, 2);
  }
  return out;
}
