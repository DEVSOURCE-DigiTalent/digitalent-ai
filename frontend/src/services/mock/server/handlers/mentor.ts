import { route } from '../router';
import { badRequest, conflict, notFound } from '../http';
import type { MentorItem, PlatformTrialItem } from '../../../trial-program.service';
import type { PulseDecision, PulseFinalReviewItem, PulseFinalReviewQueue, PulseSupportAction } from '../../../pulse.service';

const DAY_MS = 24 * 60 * 60 * 1000;

const MOCK_MENTORS: MentorItem[] = [
  {
    userId: 'mock-mentor',
    fullName: 'Mentor DigiTalent',
    email: 'mentor@digitalent.ai',
    status: 'ACTIVE',
    activeTrials: 2,
    createdAt: '2026-06-15T08:00:00Z',
  },
  {
    userId: 'mentor-minh',
    fullName: 'Lê Minh Tuấn',
    email: 'tuan.le@digitalent.ai',
    status: 'ACTIVE',
    activeTrials: 0,
    createdAt: '2026-08-01T08:30:00Z',
  },
  {
    userId: 'mentor-huong',
    fullName: 'Nguyễn Thu Hương',
    email: 'huong.nguyen@digitalent.ai',
    status: 'ACTIVE',
    activeTrials: 1,
    createdAt: '2026-09-10T09:00:00Z',
  },
  {
    userId: 'mentor-khanh',
    fullName: 'Phạm Quốc Khánh',
    email: 'khanh.pham@digitalent.ai',
    status: 'LOCKED',
    activeTrials: 0,
    createdAt: '2026-05-20T08:00:00Z',
  },
];

const MOCK_TRIALS: PlatformTrialItem[] = [
  {
    organizationId: 'org-phuongdong',
    organizationName: 'Công ty Cổ phần Logistics Phương Đông',
    stage: 'REQUESTED',
    testDeadline: new Date(Date.now() + 2 * DAY_MS).toISOString(),
    preferredReviewAt: new Date(Date.now() + 18 * 3600 * 1000).toISOString(),
    requestNote: 'Ưu tiên chấm trước nhóm Điều phối kho vận và Chăm sóc khách hàng.',
    requestedAt: new Date(Date.now() - 4 * 3600 * 1000).toISOString(),
    mentorUserId: null,
    mentorName: null,
    ownerName: 'Trần Hoàng Nam',
    ownerEmail: 'nam.tran@phuongdonglogistics.vn',
    startedAt: new Date(Date.now() - 5 * DAY_MS).toISOString(),
    participants: 10,
    submitted: 9,
    reviewed: 0,
  },
  {
    organizationId: 'org-acme',
    organizationName: 'DigiTalent AI Enterprise',
    stage: 'ASSIGNED',
    testDeadline: new Date(Date.now() + 3 * DAY_MS).toISOString(),
    preferredReviewAt: new Date(Date.now() + 5 * DAY_MS).toISOString(),
    requestNote: 'Đề nghị mentor hỗ trợ đánh giá kỹ phần phân tích dữ liệu số và an toàn thông tin.',
    requestedAt: new Date(Date.now() - 3 * DAY_MS).toISOString(),
    mentorUserId: 'mock-mentor',
    mentorName: 'Mentor DigiTalent',
    ownerName: 'Nguyễn Văn Chủ',
    ownerEmail: 'owner@digitalent.ai',
    startedAt: new Date(Date.now() - 6 * DAY_MS).toISOString(),
    participants: 5,
    submitted: 4,
    reviewed: 1,
  },
  {
    organizationId: 'org-vintech',
    organizationName: 'Tập đoàn Công nghệ VinTech Solutions',
    stage: 'ASSIGNED',
    testDeadline: new Date(Date.now() - DAY_MS).toISOString(),
    preferredReviewAt: new Date(Date.now() - 12 * 3600 * 1000).toISOString(),
    requestNote: 'Đội ngũ chuyển đổi số khối vận hành, cần hoàn tất báo cáo năng lực trước phiên họp tuần sau.',
    requestedAt: new Date(Date.now() - 4 * DAY_MS).toISOString(),
    mentorUserId: 'mentor-huong',
    mentorName: 'Nguyễn Thu Hương',
    ownerName: 'Trần Đại Diện',
    ownerEmail: 'owner@vintech.vn',
    startedAt: new Date(Date.now() - 7 * DAY_MS).toISOString(),
    participants: 8,
    submitted: 8,
    reviewed: 0,
  },
  {
    organizationId: 'org-eduglobal',
    organizationName: 'Công ty Cổ phần Giáo dục Số EduGlobal',
    stage: 'REPORTED',
    testDeadline: new Date(Date.now() - 10 * DAY_MS).toISOString(),
    preferredReviewAt: new Date(Date.now() - 8 * DAY_MS).toISOString(),
    requestNote: 'Đánh giá năng lực số cho đội ngũ giảng viên và nhân sự nội dung.',
    requestedAt: new Date(Date.now() - 14 * DAY_MS).toISOString(),
    reportPublishedAt: new Date(Date.now() - 6 * DAY_MS).toISOString(),
    mentorUserId: 'mock-mentor',
    mentorName: 'Mentor DigiTalent',
    ownerName: 'Phạm Giảng Viên',
    ownerEmail: 'owner@eduglobal.edu.vn',
    startedAt: new Date(Date.now() - 16 * DAY_MS).toISOString(),
    participants: 12,
    submitted: 12,
    reviewed: 12,
  },
  {
    organizationId: 'org-sao-viet',
    organizationName: 'Công ty TNHH Thương mại Sao Việt',
    stage: 'SETUP',
    testDeadline: new Date(Date.now() + 6 * DAY_MS).toISOString(),
    preferredReviewAt: null,
    requestNote: null,
    requestedAt: null,
    mentorUserId: null,
    mentorName: null,
    ownerName: 'Lê Thị Mai',
    ownerEmail: 'mai.le@saoviet.vn',
    startedAt: new Date(Date.now() - DAY_MS).toISOString(),
    participants: 6,
    submitted: 2,
    reviewed: 0,
  },
];

const CRITERIA = [
  { number: '01', title: 'Nguồn có thể truy vết', description: 'Xác định được nguồn hoặc bối cảnh của công việc.' },
  { number: '02', title: 'Hành động có thể kiểm tra', description: 'Người khác kiểm tra lại được thao tác hoặc phép tính.' },
  { number: '03', title: 'Kết luận có căn cứ', description: 'Kết luận và bước tiếp theo dựa trên minh chứng.' },
];

const MOCK_ITEMS: PulseFinalReviewItem[] = [
  {
    kind: 'FINAL',
    submissionId: 'sub-001',
    status: 'PENDING',
    employeeId: 'emp-an',
    employeeName: 'Nguyễn Văn An',
    organizationName: 'Công ty Cổ phần Thương mại Sao Việt',
    departmentName: 'Kỹ thuật Công nghệ',
    positionName: 'Trưởng nhóm Phát triển Frontend',
    courseId: 'crs-m1-f',
    courseCode: 'M1-F',
    courseTitle: 'Tìm kiếm và lưu trữ thông tin cơ bản',
    domainName: 'Khai thác dữ liệu và thông tin',
    tier: 1,
    attemptNo: 1,
    maxAttempts: 2,
    assignment: {
      title: 'Bài tập thực hành cấp Cơ bản: Đối chiếu nguồn dữ liệu bán hàng',
      promptHtml:
        '<p>Trích xuất báo cáo doanh thu tuần từ hệ thống bán hàng, đối chiếu với file sổ cái phòng kế toán và nêu bước xử lý phần chênh lệch.</p>',
      criteria: [
        'Đính kèm đủ đường dẫn hoặc tên hai tệp dữ liệu nguồn.',
        'Ghi rõ công thức hoặc bước đối chiếu hai bảng số liệu.',
        'Đề xuất bước xác minh tiếp theo với phòng kế toán.',
      ],
    },
    attempts: [
      {
        submissionId: 'sub-001',
        attemptNo: 1,
        submittedAt: '2026-11-01T15:30:00Z',
        evidenceText:
          'Nguồn: Bảng xuất doanh thu POS tuần 44 (pos_w44.xlsx) và Sổ cái tháng 10 (socai_t10.xlsx). Tôi đối chiếu cột Mã đơn bằng VLOOKUP và phát hiện 3 đơn chưa ghi nhận do đồng bộ trễ lúc 23:55 ngày 31/10. Kết luận: cập nhật lại đồng bộ chốt ngày và gửi biên bản cho kế toán trưởng duyệt.',
        choice: {
          score: 9,
          total: 10,
          passed: true,
          passMark: 7,
          items: [
            { number: 1, question: 'Bước đầu tiên khi kiểm tra chênh lệch số liệu là gì?', selected: 'Đối chiếu trực tiếp từ nguồn dữ liệu gốc', correct: 'Đối chiếu trực tiếp từ nguồn dữ liệu gốc', isCorrect: true },
            { number: 2, question: 'Quy tắc đặt tên phiên bản tài liệu nào giúp dễ truy vết?', selected: 'Tên tài liệu + ngày tạo + số phiên bản', correct: 'Tên tài liệu + ngày tạo + số phiên bản', isCorrect: true },
            { number: 3, question: 'Khi hai báo cáo khác tổng số, cần làm gì trước tiên?', selected: 'Tìm dòng giao dịch sai lệch ở file gốc', correct: 'Tìm dòng giao dịch sai lệch ở file gốc', isCorrect: true },
          ],
        },
      },
    ],
    aiHint: {
      checks: [true, true, true],
      summary: 'Bài nộp nêu rõ hai tệp nguồn, cách đối chiếu bằng VLOOKUP và hành động chốt ngày đồng bộ.',
    },
  },
  {
    kind: 'PRE_ASSESSMENT',
    submissionId: 'sub-pre-002',
    status: 'PENDING',
    employeeId: 'emp-mai',
    employeeName: 'Trần Thị Mai',
    organizationName: 'Tập đoàn Công nghệ VinTech Solutions',
    departmentName: 'Dữ liệu & Phân tích',
    positionName: 'Chuyên viên Phân tích Nghiệp vụ (BA)',
    courseId: 'crs-m4-i',
    courseCode: 'M4-I',
    courseTitle: 'An toàn thông tin trong công việc',
    domainName: 'An toàn',
    tier: 2,
    attemptNo: 1,
    maxAttempts: 1,
    attempts: [
      {
        submissionId: 'sub-pre-002',
        attemptNo: 1,
        submittedAt: '2026-11-02T08:45:00Z',
        evidenceText:
          'Nguồn: Quy trình phân loại dữ liệu khách hàng V2. Khi chia sẻ báo cáo có email và số điện thoại, tôi ẩn 4 ký tự giữa bằng hàm masking, thiết lập quyền chỉ xem cho nhóm trưởng trên thư mục SharePoint nội bộ và đặt hạn chia sẻ 7 ngày.',
        choice: { score: 9, total: 10, passed: true, passMark: 7 },
      },
    ],
    aiHint: {
      checks: [true, true, true],
      summary: 'Đạt 9/10 câu trắc nghiệm và mô tả rõ biện pháp che dữ liệu, giới hạn quyền truy cập.',
    },
  },
  {
    kind: 'FINAL',
    submissionId: 'sub-004',
    status: 'PENDING',
    employeeId: 'emp-linh',
    employeeName: 'Hoàng Ngọc Linh',
    organizationName: 'DigiTalent AI Enterprise',
    departmentName: 'Marketing & Truyền thông',
    positionName: 'Chuyên viên Nội dung Số',
    courseId: 'crs-m6-a',
    courseCode: 'M6-A',
    courseTitle: 'Ứng dụng AI nâng cao',
    domainName: 'Ứng dụng trí tuệ nhân tạo',
    tier: 3,
    attemptNo: 1,
    maxAttempts: 2,
    attempts: [
      {
        submissionId: 'sub-004',
        attemptNo: 1,
        submittedAt: '2026-11-03T10:15:00Z',
        evidenceText:
          'Nguồn: Bản ghi câu lệnh kiểm chứng tài liệu kỹ thuật Q4. Tôi yêu cầu mô hình trích dẫn đúng số bảng trong tài liệu gốc, phát hiện 1 số liệu không có trong nguồn nên đã loại bỏ trước khi bàn giao.',
        choice: { score: 8, total: 10, passed: true, passMark: 7 },
      },
    ],
    aiHint: {
      checks: [true, true, true],
      summary: 'Nêu rõ bước kiểm chứng thông tin do AI sinh so với tài liệu gốc trước khi bàn giao.',
    },
  },
  {
    kind: 'FINAL',
    submissionId: 'sub-003',
    status: 'FLAGGED',
    employeeId: 'emp-bao',
    employeeName: 'Phạm Quốc Bảo',
    organizationName: 'DigiTalent AI Enterprise',
    departmentName: 'Kỹ thuật Công nghệ',
    positionName: 'Lập trình viên Backend',
    courseId: 'crs-m2-i',
    courseCode: 'M2-I',
    courseTitle: 'Giao tiếp và cộng tác chuyên nghiệp',
    domainName: 'Giao tiếp và hợp tác trong môi trường số',
    tier: 2,
    attemptNo: 2,
    maxAttempts: 2,
    attempts: [
      {
        submissionId: 'sub-003-1',
        attemptNo: 1,
        submittedAt: '2026-10-25T11:00:00Z',
        evidenceText: 'Lần 1: Gửi tin nhắn thông báo chung trên nhóm chat sau khi deploy lỗi.',
        decision: 'NOT_YET',
        decisionReason: 'Thiếu đầu mối xác nhận xử lý và biên bản tổng hợp nguyên nhân.',
        reviewerName: 'Mentor DigiTalent',
        reviewedAt: '2026-10-26T09:00:00Z',
        choice: { score: 6, total: 10, passed: false, passMark: 7 },
      },
      {
        submissionId: 'sub-003',
        attemptNo: 2,
        submittedAt: '2026-10-30T17:00:00Z',
        evidenceText: 'Lần 2: Đã thêm người phụ trách nhưng chưa nêu nguồn log lỗi và các bước phối hợp trên Jira.',
        decision: 'NOT_YET',
        decisionReason: 'Vẫn thiếu liên kết phiếu xử lý và kiểm chứng kết quả.',
        reviewerName: 'Mentor DigiTalent',
        reviewedAt: '2026-10-31T08:30:00Z',
        choice: { score: 6, total: 10, passed: false, passMark: 7 },
      },
    ],
    aiHint: {
      checks: [false, false, false],
      summary: 'Hai lần nộp liên tiếp chưa đạt điểm trắc nghiệm tối thiểu và thiếu minh chứng phối hợp cụ thể.',
    },
  },
  {
    kind: 'FINAL',
    submissionId: 'sub-005',
    status: 'APPROVED',
    employeeId: 'emp-nam',
    employeeName: 'Lê Hải Nam',
    organizationName: 'Công ty Cổ phần Thương mại Sao Việt',
    departmentName: 'Vận hành Hệ thống',
    positionName: 'Chuyên viên Kiểm thử',
    courseId: 'crs-m5-f',
    courseCode: 'M5-F',
    courseTitle: 'Xử lý sự cố và tự học công nghệ',
    domainName: 'Giải quyết vấn đề',
    tier: 1,
    attemptNo: 1,
    maxAttempts: 2,
    attempts: [
      {
        submissionId: 'sub-005',
        attemptNo: 1,
        submittedAt: '2026-10-28T14:00:00Z',
        evidenceText:
          'Nguồn: Nhật ký lỗi máy in hóa đơn ngày 27/10. Tôi tách riêng lỗi kết nối mạng nội bộ khỏi lỗi driver bằng cách ping IP máy chủ in, cài lại bản driver chuẩn 2.4 và kiểm thử in 5 hóa đơn liên tiếp thành công.',
        decision: 'PASSED',
        decisionReason: 'Khoanh vùng nguyên nhân chính xác, thử nghiệm và xác nhận đầu ra rõ ràng.',
        reviewerName: 'Mentor DigiTalent',
        reviewedAt: '2026-10-29T09:15:00Z',
        choice: { score: 10, total: 10, passed: true, passMark: 7 },
      },
    ],
    aiHint: {
      checks: [true, true, true],
      summary: 'Đạt cả phần trắc nghiệm và mô tả đúng phương pháp xử lý sự cố.',
    },
  },
];

function isReviewedStatus(status: PulseFinalReviewItem['status']) {
  return status === 'APPROVED' || status === 'NOT_YET';
}

function buildQueue(includeReviewed: boolean): PulseFinalReviewQueue {
  const items = includeReviewed ? MOCK_ITEMS : MOCK_ITEMS.filter((i) => !isReviewedStatus(i.status));
  return {
    pendingCount: items.filter((i) => i.status === 'PENDING').length,
    preAssessmentCount: items.filter((i) => i.kind === 'PRE_ASSESSMENT' && i.status === 'PENDING').length,
    retryCount: items.filter((i) => i.status === 'RETRY_WAIT' || i.status === 'RETRY_READY').length,
    deadlineMissedCount: items.filter((i) => i.status === 'DEADLINE_MISSED').length,
    flaggedCount: items.filter((i) => i.status === 'FLAGGED').length,
    reviewedCount: MOCK_ITEMS.filter((i) => isReviewedStatus(i.status)).length,
    criteria: CRITERIA,
    items,
  };
}

// Register Mock Routes for Platform Admin Trial Management
const TRIAL_STAGE_ORDER: Record<PlatformTrialItem['stage'], number> = {
  REQUESTED: 0,
  ASSIGNED: 1,
  REPORTED: 2,
  SETUP: 3,
};

route(
  'GET',
  '/platform/trials',
  () => ({
    items: [...MOCK_TRIALS].sort((a, b) => TRIAL_STAGE_ORDER[a.stage] - TRIAL_STAGE_ORDER[b.stage]),
  }),
  { roles: ['PLATFORM_ADMIN'] },
);

route(
  'POST',
  '/platform/trials/auto-assign',
  () => {
    const assigned: { organizationId: string; organizationName: string; mentorUserId: string; mentorName: string }[] = [];
    let remaining = 0;
    for (const trial of MOCK_TRIALS.filter((t) => t.stage !== 'SETUP' && !t.mentorUserId && !t.converted)) {
      const load = (id: string) => MOCK_TRIALS.filter((t) => t.mentorUserId === id && !t.converted).length;
      const mentor = MOCK_MENTORS.filter((m) => m.status === 'ACTIVE' && load(m.userId) < 5).sort((a, b) => load(a.userId) - load(b.userId))[0];
      if (!mentor) { remaining += 1; continue; }
      trial.mentorUserId = mentor.userId;
      trial.mentorName = mentor.fullName;
      if (trial.stage === 'REQUESTED') trial.stage = 'ASSIGNED';
      assigned.push({ organizationId: trial.organizationId, organizationName: trial.organizationName, mentorUserId: mentor.userId, mentorName: mentor.fullName });
    }
    return { assigned, remaining };
  },
  { roles: ['PLATFORM_ADMIN'] },
);

route(
  'PUT',
  '/platform/trials/:organizationId/mentor',
  (ctx) => {
    const { organizationId } = ctx.params;
    const { mentorUserId } = ctx.body as { mentorUserId?: string };
    const trial = MOCK_TRIALS.find((t) => t.organizationId === organizationId);
    if (!trial) throw notFound('Không tìm thấy doanh nghiệp dùng thử.');
    if (trial.stage === 'SETUP') throw badRequest('Doanh nghiệp chưa gửi yêu cầu chấm.');
    if (trial.stage === 'REPORTED' && trial.mentorUserId) {
      throw badRequest('Kết quả đã được công bố, không đổi mentor.');
    }
    const mentor = MOCK_MENTORS.find((m) => m.userId === mentorUserId && m.status === 'ACTIVE');
    if (!mentor) throw badRequest('Chọn một mentor đang hoạt động.');
    trial.mentorUserId = mentor.userId;
    trial.mentorName = mentor.fullName;
    if (trial.stage === 'REQUESTED') trial.stage = 'ASSIGNED';
    return { success: true };
  },
  { roles: ['PLATFORM_ADMIN'] },
);

route(
  'GET',
  '/platform/mentors',
  () => ({
    items: MOCK_MENTORS.map((m) => ({
      ...m,
      activeTrials: MOCK_TRIALS.filter(
        (t) => t.mentorUserId === m.userId && t.stage !== 'REPORTED' && !t.reportPublishedAt,
      ).length,
    })),
  }),
  { roles: ['PLATFORM_ADMIN'] },
);

route(
  'POST',
  '/platform/mentors',
  (ctx) => {
    const body = ctx.body as { fullName?: string; email?: string; password?: string };
    const fullName = body.fullName?.trim() ?? '';
    const email = body.email?.trim().toLowerCase() ?? '';
    const password = body.password ?? '';
    if (fullName.length < 2) throw badRequest('Họ tên cần tối thiểu 2 ký tự.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Email không đúng định dạng.');
    if (password.length < 8 || password.length > 128) throw badRequest('Mật khẩu cần 8–128 ký tự.');
    if (MOCK_MENTORS.some((m) => m.email.toLowerCase() === email)) {
      throw conflict('Email này đã có tài khoản.');
    }
    const mentor: MentorItem = {
      userId: `mentor-${Date.now()}`,
      fullName,
      email,
      status: 'ACTIVE',
      activeTrials: 0,
      createdAt: new Date().toISOString(),
    };
    MOCK_MENTORS.unshift(mentor);
    return { mentor };
  },
  { roles: ['PLATFORM_ADMIN'] },
);

route('GET', '/pulse/final-reviews', (ctx) => {
  const raw = ctx.query?.includeReviewed;
  const includeReviewed = raw === 'true' || raw === '1';
  return buildQueue(includeReviewed);
}, { roles: ['MENTOR', 'PLATFORM_ADMIN', 'MANAGER'] });

route('POST', '/content-ai/final-reviews/:submissionId/analyze', (ctx) => {
  const queue = buildQueue(false);
  const items = queue.items.filter((item) =>
    item.submissionId === ctx.params.submissionId && item.status === 'PENDING' &&
    (!ctx.query?.organizationId || item.organizationId === ctx.query.organizationId));
  return { ...queue, items, pendingCount: items.length, totalCount: items.length };
}, { roles: ['MENTOR'] });

route('POST', '/pulse/final-reviews/:submissionId/decision', (ctx) => {
  const { submissionId } = ctx.params;
  const { decision, reason } = ctx.body as { decision: PulseDecision; reason: string };
  const item = MOCK_ITEMS.find((i) => i.submissionId === submissionId && i.kind === 'FINAL');
  const now = new Date();
  let nextStatus: 'APPROVED' | 'RETRY_WAIT' | 'FLAGGED' = 'APPROVED';
  if (decision !== 'PASSED') {
    nextStatus = item && item.attemptNo >= item.maxAttempts ? 'FLAGGED' : 'RETRY_WAIT';
  }
  if (item) {
    item.status = nextStatus;
    const latest = item.attempts[item.attempts.length - 1];
    if (latest) {
      latest.decision = decision;
      latest.decisionReason = reason;
      latest.reviewerName = 'Mentor DigiTalent';
      latest.reviewedAt = now.toISOString();
      if (nextStatus === 'RETRY_WAIT') {
        latest.retryOpensAt = new Date(now.getTime() + 48 * 3600_000).toISOString();
        latest.retryDueAt = new Date(now.getTime() + 9 * 86400_000).toISOString();
      }
    }
  }
  return {
    submissionId,
    decision,
    status: nextStatus,
    enrollmentStatus: nextStatus === 'APPROVED' ? 'COMPLETED' : 'IN_PROGRESS',
    retryOpensAt: nextStatus === 'RETRY_WAIT' ? new Date(now.getTime() + 48 * 3600_000).toISOString() : null,
    retryDueAt: nextStatus === 'RETRY_WAIT' ? new Date(now.getTime() + 9 * 86400_000).toISOString() : null,
  };
}, { roles: ['MENTOR', 'PLATFORM_ADMIN', 'MANAGER'] });

route('POST', '/pulse/final-reviews/pre-assessments/:preAssessmentId/decision', (ctx) => {
  const { preAssessmentId } = ctx.params;
  const { decision, reason } = ctx.body as { decision: PulseDecision; reason: string };
  const item = MOCK_ITEMS.find((i) => i.submissionId === preAssessmentId && i.kind === 'PRE_ASSESSMENT');
  const now = new Date().toISOString();
  const nextStatus = decision === 'PASSED' ? 'APPROVED' : 'NOT_YET';
  if (item) {
    item.status = nextStatus;
    const latest = item.attempts[item.attempts.length - 1];
    if (latest) {
      latest.decision = decision;
      latest.decisionReason = reason;
      latest.reviewerName = 'Mentor DigiTalent';
      latest.reviewedAt = now;
    }
  }
  return {
    preAssessmentId,
    decision,
    status: decision === 'PASSED' ? 'PASSED' : 'NOT_YET',
    enrollmentId: 'mock-enr-1',
  };
}, { roles: ['MENTOR', 'PLATFORM_ADMIN', 'MANAGER'] });

route('POST', '/pulse/final-reviews/:submissionId/support', (ctx) => {
  const { submissionId } = ctx.params;
  const { action, note } = ctx.body as { action: PulseSupportAction; note?: string | null };
  const now = new Date().toISOString();
  const item = MOCK_ITEMS.find((i) => i.submissionId === submissionId);
  if (item) {
    const latest = item.attempts[item.attempts.length - 1];
    if (latest) {
      latest.supportAction = action;
      latest.supportNote = note ?? null;
      latest.supportRecordedAt = now;
    }
  }
  return {
    submissionId,
    action,
    recordedAt: now,
  };
}, { roles: ['MENTOR', 'PLATFORM_ADMIN', 'MANAGER'] });
