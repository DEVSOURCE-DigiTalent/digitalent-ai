// Kịch bản 4: nhân viên làm câu hỏi ôn tập của mô đun đầu tiên một khóa (mặc định M1-F).
// Mỗi vòng: mở mô đun, đánh dấu đã xem nếu cần, nộp bài (luôn chọn phương án đầu), rồi mở lại các trang của câu sai
// để lần sau được làm tiếp. Mỗi lần nộp ghi một assessment_attempt, nên đây là kịch bản ghi nhiều nhất.
import { check, fail, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { COURSE_CODE, VUS, SUMMARY_STATS, call, data, login, stages, summarize, thresholds, userEmail } from './lib.js';

const SCENARIO = 'module_quiz';
const submissions = new Counter('quiz_submissions');
const alreadyPassed = new Counter('quiz_rounds_already_passed');
const MODULE = 'GET /me/pulse/courses/{id}/modules/{id}';
const VIEWED = 'POST /me/pulse/courses/{id}/modules/{id}/viewed';
const QUIZ = 'POST /me/pulse/courses/{id}/modules/{id}/quiz';
const PAGE = 'POST /me/pulse/courses/{id}/modules/{id}/pages/{id}/viewed';

export const options = {
  setupTimeout: '600s',
  scenarios: {
    [SCENARIO]: { executor: 'ramping-vus', startVUs: 0, stages: stages(), gracefulRampDown: '10s' },
  },
  thresholds: thresholds(SCENARIO, [MODULE, VIEWED, QUIZ, PAGE]),
  summaryTrendStats: SUMMARY_STATS,
};

/**
 * Khóa chưa mở học phải qua bài kiểm tra đầu vào: cố ý nộp bài trống (điểm 0, chưa đạt) để được học tuần tự.
 * Việc này chạy một lần cho mỗi người dùng ở setup() và không tính vào số đo.
 */
function prepare(n) {
  const token = login(userEmail(n), n, undefined, { phase: 'setup' });
  if (!token) fail(`Không đăng nhập được ${userEmail(n)}: đã chạy seed.sql trên cơ sở dữ liệu đo tải chưa?`);
  const setupCall = (method, path, body) => call(method, path, token, n, 'setup', body);

  let course = data(setupCall('GET', '/me/pulse/overview')).courses.find((c) => c.code === COURSE_CODE);
  if (!course) fail(`Không có khóa ${COURSE_CODE} trong lộ trình của ${userEmail(n)}.`);

  if (!course.canWork) {
    const test = data(setupCall('GET', `/me/pulse/courses/${course.courseId}/skip-test`));
    const attempt = test.attempt || data(setupCall('POST', `/me/pulse/courses/${course.courseId}/skip-test/start`)).attempt;
    if (attempt) {
      setupCall('POST', `/me/pulse/courses/${course.courseId}/skip-test`, { attemptNo: attempt.attemptNo, answers: [] });
    }
    course = data(setupCall('GET', '/me/pulse/overview')).courses.find((c) => c.code === COURSE_CODE);
    if (!course.canWork) fail(`${userEmail(n)} vẫn chưa học được ${COURSE_CODE}: ${course.blockReason}`);
  }

  const detail = data(setupCall('GET', `/me/pulse/courses/${course.courseId}`));
  const moduleId = detail.modules[0].moduleId;
  return { n, token, courseId: course.courseId, moduleId };
}

export function setup() {
  const users = [];
  for (let n = 1; n <= VUS; n++) users.push(prepare(n));
  return { users };
}

export default function (ctx) {
  const u = ctx.users[(__VU - 1) % ctx.users.length];
  const base = `/me/pulse/courses/${u.courseId}/modules/${u.moduleId}`;
  const get = () => data(call('GET', base, u.token, u.n, MODULE));

  let module = get();
  if (!module) return;
  if (module.quizPassed) {
    // Đã đạt thì không còn gì để nộp; ghi lại để báo cáo biết bao nhiêu vòng không tạo tải ghi.
    alreadyPassed.add(1);
    sleep(1);
    return;
  }

  // Sau một lần chưa đạt, phải mở lại các trang của câu sai; chưa đọc mô đun thì phải đánh dấu đã xem.
  const pending = (module.review?.pages || []).filter((p) => !p.done);
  if (pending.length > 0) {
    for (const page of pending) call('POST', `${base}/pages/${page.lessonId}/viewed`, u.token, u.n, PAGE);
    module = get();
  } else if (!module.viewed) {
    call('POST', `${base}/viewed`, u.token, u.n, VIEWED);
    module = get();
  }
  if (!module || !module.quiz) {
    check(null, { 'có bộ câu hỏi để làm': () => false });
    return;
  }

  const answers = module.quiz.questions.map((q) => ({ questionId: q.questionId, optionId: q.options[0].optionId }));
  const res = call('POST', `${base}/quiz`, u.token, u.n, QUIZ, { attemptNo: module.quiz.attemptNo, answers });
  check(res, { 'nộp bài 200': (r) => r.status === 200 });
  if (res.status === 200) submissions.add(1);

  const wrong = data(res)?.wrong || [];
  const lessons = [...new Set(wrong.map((w) => w.lessonId).filter(Boolean))];
  for (const lessonId of lessons) call('POST', `${base}/pages/${lessonId}/viewed`, u.token, u.n, PAGE);
  sleep(1 + Math.random());
}

export function handleSummary(raw) {
  return summarize('module-quiz', SCENARIO, raw);
}
