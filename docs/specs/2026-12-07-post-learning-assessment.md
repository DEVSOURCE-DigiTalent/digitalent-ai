# Đánh giá sau học — đo sự thay đổi thật trong công việc sau khi học xong khóa

Ngày: 2026-12-07 · Trạng thái: **bước 1 đã duyệt (2026-12-08); G1 xong (2026-12-08); G1 đã duyệt, Q6, Q9–Q18, Q25 chốt theo ĐX (2026-12-09); G2 + G3 xong (2026-12-18, xem §20); G4–G6 xong (2026-12-19, xem §21)** ·
Nhánh G1: `feature/DT-post-learning-assessment-g1` · Nhánh G2 + G3: `feature/DT-post-learning-assessment-g2` ·
Schema theo từng giai đoạn: G1 = v3.19 (`docs/database/DigiTalent_AI_Canonical_v3_19.sql`, migration
`AddPostAssessmentCampaigns`); G2 + G3 = v3.20 (migration `AddPostAssessmentPapers`); G4 + G5 = v3.21 (migration `AddPostAssessmentGrading`); G6 không đổi schema. Số v3.16 để dành cho payOS (nhánh
`feature/DT-payos-course-checkout`, chưa merge vào `develop`); hai bản chạm vào các bảng khác nhau.

## 1. Bối cảnh

- Nhân viên học xong một khóa thì nhận chứng nhận, và mức năng lực của lĩnh vực đó được nâng lên bằng bậc của khóa.
- Hiện chưa có gì đo được việc người đó có **làm khác đi trong công việc** hay không.

Doanh nghiệp cần:

1. giao một bài đánh giá gắn với công việc thật, sau khi nhân viên học xong;
2. chấm bài theo tiêu chí của Khung năng lực số (Thông tư 02/2025);
3. so 3 mốc theo từng lĩnh vực / năng lực, đặt cạnh mức yêu cầu của vị trí:
   - khảo sát ban đầu;
   - sau khi học xong khóa;
   - sau bài đánh giá thực tế.

## 2. Hiện trạng đã kiểm tra

| # | Phát hiện | Hệ quả cho thiết kế |
|---|---|---|
| H1 | Module Task cũ có 7 use case (`Application/UseCases/Tasks/`) và 4 controller: `/tasks`, `/review-queue`, `/submissions`, `/me/tasks` (cùng `UseCases/Me/*MyTask*`). Còn mỏng: không kiểm tra hạn, không kiểm tra phạm vi người chấm, chấm được bài bất kỳ trong tổ chức, `counts_as_evidence` tự bật khi PASSED, không ghi `competency_evaluation_results` hay `competency_evidences`. | Viết lại thành module mới, dùng lại các bảng. Gỡ 4 controller cũ ở G2. |
| H2 | `CourseRevisionWriter` ghi **một dòng `practical_task_templates` cho mỗi lần ra phiên bản khóa học** (đề bài cuối khóa, `related_course_id`, `general_marking_criteria.track = "general"`). | Thêm cột `kind` để tách bài cuối khóa, task cũ và bài đánh giá sau học. Mọi truy vấn mới lọc theo `kind`. |
| H3 | Khi duyệt bài cuối khóa (`DecidePulseFinalUseCase`), hệ thống ghi `competency_evidences` với nguồn `MANUAL_OVERRIDE` và cập nhật `employee_competency_profiles`. `EmployeeDomainLevelsReader` tính mức hiện tại từ khảo sát, lượt học `COMPLETED` và minh chứng **`PRACTICAL_TASK`**. Mức của lĩnh vực = mức cao nhất của **bất kỳ** năng lực nào trong lĩnh vực đó. | Mốc "sau khóa" và mốc "sau đánh giá" tách được theo nguồn minh chứng. Cách gộp năng lực thành lĩnh vực là quyết định mở (Q4). |
| H4 | Màn MG-08..MG-12 (`lib/screens/enterprise/work.ts`) chỉ cho `MANAGER`, nhưng `withoutManager` lại đẩy manager về `/enterprise/team`, nên không ai vào được. Code cũ nằm ở `features/organization/pages/Owner{Tasks,NewTask,TaskDetail,ReviewDetail}Page`, `features/tasks/*`, `pulse-manager/pages/ManagerEvidencePage`, `services/task.service.ts` và mock `handlers/tasks`. `/enterprise/me/tasks` đã được chuyển hướng sang lộ trình. | Ở G1, MG-08..12 thành `RETIRED` và chuyển hướng sang màn mới. Ở G2 xóa code cũ. |
| H5 | `MANAGER` không có `task.evaluate`. Quyền này đang mở các thao tác quyết định bài cuối khóa (`PulseFinalReviewsController`). | Không cấp `task.evaluate` cho manager vì sẽ kéo theo quyền chấm bài cuối khóa. Dùng quyền mới `post_assessment.grade`. |
| H6 | Builder gọi dịch vụ theo chữ ký `(versionNo, courseId, moduleId)` và kiểu `CatalogModule` / `CatalogCourseDetail`. R&D dùng lại builder trong khung `.pulse-ui pa-console`. Nội dung chữ của `QuizEditor` gắn với "ôn tập". Builder sắp xếp bằng nút mũi tên (`moveBlock`); repo chưa có thư viện kéo thả. | Trình soạn bài mới dùng cùng khung và cùng mẫu menu "+". `QuizEditor` được bọc qua một adapter của `CourseBuilderServiceContext` và thêm prop `variant="assessment"`. Kéo thả dùng HTML5 gốc, kèm nút Lên/Xuống cho bàn phím; không thêm thư viện. |
| H7 | `ProctorController` luôn đòi toàn màn hình (`displaySurface: 'monitor'`) + camera + micro và luôn ghi nhật ký hành vi; `startSession` thì thay được. `proctoring_sessions.kind` ∈ PRE_ASSESSMENT / FINAL / TRIAL_ASSESSMENT, kèm CHECK `(kind = 'TRIAL_ASSESSMENT') = (course_id IS NULL)`. Các endpoint chunk `/me/pulse/proctoring/{sid}/…` dùng chung cho mọi phiên. | Thêm `kind = 'TASK_VIDEO'` và cột liên kết. Thêm tùy chọn `tracks` + `monitored` cho controller. |
| H8 | `IGeminiService.EvaluateTrialEssaysAsync(tier, title, prompt, answer)` không nhận rubric. | Viết hàm AI mới chấm theo từng mục rubric (§10). |
| H9 | Với mentor, `PulseReviewScope.ReviewableEmployees()` trả về **mọi nhân viên của mọi doanh nghiệp không còn dùng thử**. | Không dùng lại được. Thêm `PostAssessmentScope` riêng: mentor chỉ thấy đúng yêu cầu và đúng bài được phân công. |
| H10 | `EmployeeScope.VisibleEmployees()` của manager tính theo phòng ban họ phụ trách, nên có cả chính họ nếu họ thuộc phòng đó. | Loại trưởng phòng khỏi danh sách đủ điều kiện của phòng mình một cách tường minh. Trưởng phòng do owner đánh giá. |
| H11 | Các nơi đang đọc `task_evaluations` / `task_assignments`: `PulseOutcomeReader`, `MyTaskReader`, `GetEmployeeCapabilityUseCase`, `GetOrganizationOverviewUseCase`, `ReportUseCases`, `GetMyAchievementsUseCase`, `GetMyEvidenceTimelineUseCase`, **`AssistantDataReader` (chatbot)**. | Mọi nơi này phải bỏ qua bài chưa công bố, để nhân viên và chatbot không thấy điểm sớm. |
| H12 | Đã có `DocumentFormat.OpenXml` 3.5.1 (dùng cho Word), chưa có bộ ghi Excel. Đã có in PDF qua `print-html.ts`. | Viết bộ ghi `.xlsx` mới trong Infrastructure. |
| H13 | **Không tìm thấy** `.agents/FRONTEND_DESIGN_ORCHESTRATOR.md` và `AGENTS.md` trong repo (kể cả `.agents/`). | Cần anh/chị chỉ chỗ trước khi làm giao diện (Q1). |

## 3. Mục tiêu và ngoài phạm vi

**Mục tiêu.**

1. Owner tạo đợt đánh giá. Mỗi bộ phận tham gia nhận một nhiệm vụ, giao cho trưởng phòng.
2. Trưởng phòng soạn bài hoặc chọn bài, giao bài, theo dõi, chấm hoặc duyệt, rồi công bố.
3. Bài có các phần: trắc nghiệm, tự luận, video ghi hình. Các loại khác chỉ làm khi được duyệt (§16).
4. R&D và mentor hỗ trợ soạn bài và chấm. Mỗi bên chỉ thấy phần được giao.
5. Kết quả đạt và được tích "minh chứng" thì nâng mức hiện tại.
6. Báo cáo so 3 mốc với mức yêu cầu; xuất Excel và PDF.

**Ngoài phạm vi.**

- Tính phí mentor.
- Gửi video lên AI (Q22).
- Chấm lại sau khi đã công bố (Q21).
- Đánh giá owner.
- Cổng cá nhân `/personal/*`.

## 4. Vai trò × quyền

Thêm quyền mới (`Domain/Constants/Authorization/Permissions.cs` lớp `PostAssessment`, `RolePermissions.cs`, `hooks/use-permission.ts`):

| Quyền | OWNER | MANAGER | EMPLOYEE | RND | MENTOR | PLATFORM_ADMIN |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `post_assessment.campaign.manage` — tạo, sửa, mở, hủy, lưu trữ đợt; làm thay trưởng phòng | ✓ | | | | | |
| `post_assessment.campaign.read` — xem đợt (manager: chỉ đợt có nhiệm vụ của mình) | ✓ | ✓ | | | | |
| `post_assessment.task.manage` — nhận nhiệm vụ, chọn hoặc soạn bài, đặt hạn, chọn người chấm, giao, mở lại, hủy bài, duyệt, công bố | ✓ | ✓ | | | | |
| `post_assessment.paper.manage` — trình soạn bài (kiểm tra phạm vi theo bài) | ✓ | ✓ | | ✓ | ✓ | |
| `post_assessment.library.read` — thư viện bài mẫu của doanh nghiệp | ✓ | ✓ | | ✓ | | |
| `post_assessment.grade` — chấm các bài mình là người chấm | ✓ | ✓ | | ✓ | ✓ | |
| `post_assessment.support.request` — gửi yêu cầu R&D / mentor | ✓ | ✓ | | | | |
| `post_assessment.support.handle` — hàng đợi yêu cầu gửi tới mình | | | | ✓ | ✓ | |
| `post_assessment.report.read` — báo cáo đợt | ✓ | ✓ | | | | |
| `report.export` (đã có) — xuất `.xlsx` | ✓ | ✓ | | | | |
| `task.read`, `task.submit`, `task_attachment.download` (đã có) — làm bài của chính mình | | ✓ | ✓ | | | |
| `attempt.submit` (đã có) — endpoint ghi hình dùng chung `/me/pulse/proctoring/…` | | ✓ | ✓ | | | |
| `platform.assessment_support.manage` — phân công mentor | | | | | | ✓ |

- Các khóa `task.create|assign|evaluate|reopen|cancel`, `task_suggestion.generate` vẫn giữ trong ma trận RBAC (117 khóa), nhưng sau G2 không endpoint nào dùng.
- `DbSeeder` thêm các cặp mới khi khởi động Development, như mọi lần.

**Phạm vi dữ liệu** (ngoài phạm vi → 404). Class `Application/UseCases/PostAssessment/Common/PostAssessmentScope`:

| Vai trò | Thấy gì |
|---|---|
| OWNER | Mọi đợt, nhiệm vụ, bài, kết quả của tổ chức. |
| MANAGER | Các nhiệm vụ của bộ phận mà họ **đang** là trưởng phòng (`EmployeeScope.VisibleDepartments()`), và các bài của nhiệm vụ đó mà nhân viên vẫn nằm trong `VisibleEmployees()`. Bài của chính họ (do owner giao) họ chỉ thấy ở phía người làm bài. Thêm: các bài mà họ là người chấm hoặc người duyệt. |
| RND | Yêu cầu gửi tới R&D của tổ chức mình; bài mẫu trong thư viện; bài soạn theo yêu cầu mình nhận; bài mà họ là người chấm. Không thấy danh sách nhân viên, không thấy báo cáo. |
| MENTOR | Yêu cầu có `handler_user_id` là mình; thông tin đợt và tiêu chí của yêu cầu đó; bài soạn cho yêu cầu đó; bài mà họ là người chấm. Không gì khác của doanh nghiệp. |
| PLATFORM_ADMIN | Chỉ thông tin của yêu cầu mentor: tên doanh nghiệp, tên đợt, khung thời gian, loại hỗ trợ, lời nhắn, số bài. Không thấy dữ liệu nhân viên. |
| EMPLOYEE (và MANAGER khi là người học) | Chỉ bài được giao cho mình. Điểm chỉ hiện sau khi công bố. |

**Khóa bản dùng thử.** OW-48 là mục menu của owner không có `trial`, nên tự vào `TRIAL_LOCKED_SCREEN_IDS`. Các màn con vào theo `activeFor`. Server chặn thêm trong `PostAssessmentAccess.OrganizationAsync` (mọi use case gọi đầu tiên): tổ chức có `trial_workspaces` chưa chuyển gói và chưa có `course_orders` → 403 kèm `PostAssessmentAccess.TrialLockedMessage` (Q6).

## 5. Quy trình

1. **Owner tạo đợt** (OW-49), lưu ở trạng thái DRAFT. Đợt gồm:
   - tên, mục tiêu;
   - khóa học áp dụng (chọn nhanh "cả lĩnh vực ở mức X" = khóa của lĩnh vực đó ở mức X);
   - "hoàn thành từ ngày" (tùy chọn);
   - các bộ phận tham gia;
   - 4 mốc thời gian;
   - ngưỡng đạt (% điểm tổng);
   - tiêu chí: năng lực TT02 + mức cần đạt + mô tả rubric theo mức;
   - bài mẫu gắn sẵn (tùy chọn), kèm "bắt buộc dùng bài mẫu" hay không.

   Màn hiện trước số người đủ điều kiện ở từng bộ phận.
2. **Owner bấm "Mở đợt".**
   - Tạo một nhiệm vụ cho mỗi bộ phận tham gia, và **một nhiệm vụ "Các trưởng phòng" do owner tự làm**, chứa trưởng phòng của các bộ phận tham gia đã học xong khóa.
   - Nếu ngày bắt đầu còn ở tương lai thì đợt là SCHEDULED; đến ngày, job mở đợt.
   - Khi đợt mở: thông báo cho trưởng phòng.
   - Bộ phận chưa có trưởng phòng vào "Cần xử lý" của owner. Owner chọn trưởng phòng (đã có `useSetDepartmentManager`) hoặc bấm "Tôi làm thay".
3. **Trưởng phòng nhận nhiệm vụ** (MG-17): người làm bài → bài đánh giá → hạn và người chấm → giao.
   - Danh sách đủ điều kiện được tính sẵn; trưởng phòng bỏ chọn người không muốn giao.
   - Bài: dùng bài mẫu của đợt, chọn từ thư viện (hệ thống tạo bản sao), tự soạn, hoặc "Nhờ R&D soạn bài".
   - Hạn nộp ≤ hạn nộp của đợt; hạn chấm ≤ hạn chấm của đợt.
   - Người chấm mặc định là trưởng phòng, đổi được theo từng người (§8 R11).
   - Giao xong thì bài bị khóa sửa. Nhân viên nhận thông báo và thẻ "Việc tiếp theo".
4. **Nhân viên làm bài** (EM-18). Bài nháp lưu trên máy. Video được tải lên dần trong lúc ghi. Nộp một lần, trước hạn.
5. **Chấm** (SHR-09):
   - phần trắc nghiệm tự chấm;
   - tự luận: AI gợi ý điểm;
   - người chấm cho điểm theo từng mục rubric, mức đạt từng năng lực, kết luận, và tích "Tính là minh chứng năng lực";
   - bài do R&D hoặc mentor chấm phải được trưởng phòng duyệt.
6. **Công bố** (theo từng nhiệm vụ):
   - chỉ được khi mọi bài đã nộp đều chấm xong và không còn ai đang được nộp;
   - ghi minh chứng;
   - nhân viên xem được kết quả.
7. **Báo cáo** (OW-51 tab Báo cáo, MG-17 tab Báo cáo): biểu đồ, danh sách người cần hỗ trợ, xuất Excel và PDF.

## 6. Sơ đồ trạng thái

### 6.1 Đợt đánh giá (`post_assessment_campaigns.status`)

```mermaid
stateDiagram-v2
  [*] --> DRAFT : owner tạo
  DRAFT --> SCHEDULED : "Mở đợt", starts_at > now
  DRAFT --> OPEN : "Mở đợt", starts_at ≤ now
  SCHEDULED --> OPEN : job lúc starts_at
  OPEN --> CLOSED : mọi nhiệm vụ PUBLISHED / SKIPPED / CANCELLED
  SCHEDULED --> CANCELLED : owner hủy (lý do ≥ 10 ký tự)
  OPEN --> CANCELLED : owner hủy (lý do ≥ 10 ký tự)
  DRAFT --> ARCHIVED : bỏ bản nháp
  CLOSED --> ARCHIVED
  CANCELLED --> ARCHIVED
```

Quy tắc sửa:

- **DRAFT:** sửa được mọi thứ.
- **SCHEDULED / OPEN:**
  - tên và mục tiêu sửa được;
  - các hạn chỉ được lùi về sau, và không sớm hơn hạn mà các nhiệm vụ đã đặt;
  - thêm được bộ phận (tạo nhiệm vụ mới);
  - chỉ bỏ được bộ phận khi nhiệm vụ của nó chưa giao bài;
  - khóa học, tiêu chí, ngưỡng đạt bị khóa → 409 `CAMPAIGN_FIELD_LOCKED`;
  - đợt đã mở luôn giữ mục tiêu và ít nhất một bộ phận; bộ phận chỉ vào thêm khi hạn giao bài còn ở phía trước (R27);
  - bộ phận bỏ ra rồi thêm lại bắt đầu lại với trưởng phòng, dù trước đó chủ doanh nghiệp làm thay.
- **Mở đợt** kiểm tra lại những gì bản nháp trỏ tới: bộ phận đã lưu trữ hay năng lực đã rời Khung năng lực số thì không mở được (R28).
- **Đồng thời:** mở, sửa, hủy, lưu trữ, đổi người phụ trách, job mở đợt và lưu trữ bộ phận đều chạy trong transaction
  serializable và chạy lại khi có người khác ghi xen vào, nên hai thao tác cùng lúc không bao giờ cùng thành công trên dữ
  liệu cũ.
- **Hủy đợt:** hủy mọi bài chưa công bố, có thông báo, có audit.

### 6.2 Nhiệm vụ của bộ phận (`post_assessment_manager_tasks.status`)

```mermaid
stateDiagram-v2
  [*] --> WAITING : đợt SCHEDULED
  [*] --> OPEN : đợt OPEN (thông báo trưởng phòng)
  WAITING --> OPEN : đợt mở
  OPEN --> ASSIGNED : giao bài cho người đầu tiên
  ASSIGNED --> ASSIGNED : giao thêm (trước assign_due_at)
  OPEN --> SKIPPED : không còn ai đủ điều kiện / trưởng phòng xác nhận "không giao"
  ASSIGNED --> PUBLISHED : công bố kết quả
  WAITING --> CANCELLED : đợt hủy / bỏ bộ phận
  OPEN --> CANCELLED : đợt hủy / bỏ bộ phận
  ASSIGNED --> CANCELLED : đợt hủy
```

- Không lưu trạng thái "quá hạn giao" hay "đang chấm"; tính khi đọc (`flags`).
- Người phụ trách cũng không lưu: là trưởng phòng hiện tại của bộ phận, hoặc owner khi `handled_by_owner = true` hay khi nhiệm vụ là loại MANAGERS (Q10).

### 6.3 Bài của nhân viên (`task_assignments.status`, mở rộng)

```mermaid
stateDiagram-v2
  [*] --> ASSIGNED : giao bài
  ASSIGNED --> IN_PROGRESS : nhân viên bấm "Bắt đầu"
  ASSIGNED --> SUBMITTED : nộp (trước hạn / trong hạn mở lại)
  IN_PROGRESS --> SUBMITTED : nộp (trước hạn / trong hạn mở lại)
  SUBMITTED --> GRADED : phiếu chấm FINAL
  GRADED --> PASSED : công bố, kết luận Đạt
  GRADED --> FAILED : công bố, kết luận Chưa đạt
  ASSIGNED --> EXPIRED : công bố khi chưa nộp và đã quá hạn
  IN_PROGRESS --> EXPIRED : công bố khi chưa nộp và đã quá hạn
  ASSIGNED --> CANCELLED : trưởng phòng hủy (lý do) / đợt hủy
  IN_PROGRESS --> CANCELLED : trưởng phòng hủy (lý do) / đợt hủy
  SUBMITTED --> CANCELLED : đợt hủy
```

- "Quá hạn" = chưa nộp và `now > COALESCE(reopened_until, due_at)`. Không lưu, tính khi đọc.
- "Mở lại" ghi `reopened_until` (≤ hạn chấm của đợt), người mở và lý do; trạng thái không đổi.
- Trạng thái cũ `NEEDS_REVISION` chỉ còn cho dữ liệu của module cũ.

### 6.4 Phiếu chấm (`task_evaluations.status`, cột mới)

```mermaid
stateDiagram-v2
  [*] --> DRAFT : người chấm lưu
  DRAFT --> FINAL : "Hoàn tất chấm", người chấm = người duyệt
  DRAFT --> AWAITING_APPROVAL : "Hoàn tất chấm", R&D / mentor chấm
  AWAITING_APPROVAL --> FINAL : trưởng phòng / owner duyệt
  AWAITING_APPROVAL --> DRAFT : trả lại kèm ghi chú
  FINAL --> FINAL : công bố (ghi published_at, không sửa được nữa)
```

### 6.5 Yêu cầu hỗ trợ (`post_assessment_support_requests.status`)

```mermaid
stateDiagram-v2
  [*] --> OPEN : owner / trưởng phòng gửi
  OPEN --> ASSIGNED : (MENTOR) Platform Admin phân công
  ASSIGNED --> OPEN : mentor trả lại (ghi chú)
  OPEN --> IN_PROGRESS : (RND) một tài khoản R&D nhận
  ASSIGNED --> IN_PROGRESS : (MENTOR) mentor nhận
  IN_PROGRESS --> DONE : người nhận báo xong (kèm bài nếu là soạn bài)
  OPEN --> DECLINED : R&D / Platform Admin từ chối (lý do)
  ASSIGNED --> DECLINED : R&D / Platform Admin từ chối (lý do)
  OPEN --> CANCELLED : người gửi hủy
  ASSIGNED --> CANCELLED : người gửi hủy
  IN_PROGRESS --> CANCELLED : người gửi hủy
```

## 7. Mô hình dữ liệu

Viết vào SQL trước, rồi đến entity, configuration, `DbSet` (cả `AppDbContext` và `IApplicationDbContext`) và migration. Mọi FK đều `Restrict`. `created_at` / `updated_at` NOT NULL.

**Theo từng giai đoạn (Q7):** mỗi giai đoạn chỉ thêm bảng / cột nó dùng, trong một phiên bản SQL và một migration riêng.
G1 = v3.19: `post_assessment_campaigns`, `post_assessment_campaign_courses`, `post_assessment_campaign_departments`,
`post_assessment_criteria`, `post_assessment_manager_tasks` — bản SQL v3.19 là chuẩn, phác thảo dưới đây chỉ để đọc cả
mô hình. Những cột của các bảng đó mà G1 chưa dùng (`sample_template_id`, `sample_required` của đợt; `template_id`,
`due_at`, `review_due_at`, `default_reviewer_user_id`, `first_assigned_at`, `published_*` của nhiệm vụ) và mọi thay đổi ở
§7.1 (kể cả backfill `kind`) thêm từ G2.

### 7.1 Bảng đã có — mở rộng

| Bảng | Thay đổi |
|---|---|
| `practical_task_templates` = "bài đánh giá" | + `kind varchar(20) NOT NULL` ∈ `COURSE_FINAL` / `PRACTICAL` / `POST_ASSESSMENT`. Backfill: có `related_course_id` và `general_marking_criteria->>'track' = 'general'` → `COURSE_FINAL`, còn lại → `PRACTICAL`. `CourseRevisionWriter` ghi `COURSE_FINAL`.<br>+ `campaign_id uuid NULL` (bài mẫu của đợt).<br>+ `manager_task_id uuid NULL` (bài của một nhiệm vụ).<br>+ `support_request_id uuid NULL` (soạn theo yêu cầu).<br>+ `in_library boolean NOT NULL DEFAULT false`.<br>+ `copied_from_template_id uuid NULL` (tự tham chiếu).<br>+ `locked_at timestamptz NULL` (đã giao thì không sửa).<br>CHECK: `kind = 'POST_ASSESSMENT' OR (campaign_id, manager_task_id, support_request_id IS NULL AND NOT in_library)`. |
| `practical_task_targets` = tiêu chí của một bài | Giữ nguyên. Bài của đợt sao chép tiêu chí của đợt vào đây, nên bài tự đủ thông tin. `rubric_criteria` = mô tả theo mức. |
| `task_assignments` | + `campaign_id`, `manager_task_id` (cùng có hoặc cùng NULL).<br>+ `final_approver_user_id uuid NULL`.<br>+ `started_at`.<br>+ `reopened_until`, `reopened_by_user_id`, `reopen_reason varchar(500)`.<br>+ `published_at`.<br>+ `cancel_reason varchar(500)`.<br>CHECK status thêm `IN_PROGRESS`, `GRADED`, `EXPIRED`.<br>Unique một phần `(campaign_id, employee_id) WHERE campaign_id IS NOT NULL AND status <> 'CANCELLED'`.<br>CHECK `reopened_until IS NULL OR due_at IS NULL OR reopened_until > due_at`. |
| `task_submissions` | Giữ nguyên. Mỗi bài nộp một lần, `version_no = 1`. |
| `task_evaluations` | + `status varchar(20) NOT NULL DEFAULT 'FINAL'` ∈ DRAFT / AWAITING_APPROVAL / FINAL.<br>`verdict` cho phép NULL, kèm CHECK `status = 'DRAFT' OR verdict IS NOT NULL`.<br>+ `approved_by_user_id`, `approved_at`, `return_note text`, `published_at`.<br>Giữ CHECK `counts_as_evidence → PASSED`. |
| `competency_evaluation_results` | + `achieved_level smallint NULL`, CHECK 0..3 (0 = chưa đạt Cơ bản). `score` = % điểm của tiêu chí. `level_confirming` / `confirmed_level` chỉ đặt khi bài được tính minh chứng (theo CHECK sẵn có). |
| `competency_evidences` | Không đổi schema. Khi công bố ghi `source_type = 'PRACTICAL_TASK'`, `CONFIRMED`, `is_level_confirming`, có `competency_evaluation_result_id` (theo CHECK sẵn có). |
| `proctoring_sessions` | + `task_assignment_id uuid NULL`, `section_id uuid NULL`, `monitored boolean NOT NULL DEFAULT true`.<br>`kind` thêm `TASK_VIDEO`.<br>CHECK `(kind IN ('TRIAL_ASSESSMENT','TASK_VIDEO')) = (course_id IS NULL)` và `(kind = 'TASK_VIDEO') = (task_assignment_id IS NOT NULL AND section_id IS NOT NULL)`. |
| `proctoring_behavior_reports` | + `task_submission_id uuid NULL`. CHECK: không có cả `final_submission_id` lẫn `task_submission_id`. |
| `question_banks` / `questions` / `question_options` | Không đổi. Câu tự soạn nằm trong một ngân hàng `Bài đánh giá sau học` của tổ chức, tạo khi dùng lần đầu. Câu lấy từ khóa học được **tham chiếu** (phiên bản khóa học không đổi được). |

### 7.2 Bảng mới

```sql
CREATE TABLE post_assessment_campaigns (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name varchar(200) NOT NULL,
  objective text NOT NULL,
  status varchar(20) NOT NULL,              -- DRAFT/SCHEDULED/OPEN/CLOSED/CANCELLED/ARCHIVED
  completed_from date,                      -- chỉ người hoàn thành khóa từ ngày này
  starts_at timestamptz NOT NULL,           -- trưởng phòng nhận nhiệm vụ
  assign_due_at timestamptz NOT NULL,       -- hạn trưởng phòng giao bài
  submit_due_at timestamptz NOT NULL,       -- hạn nộp muộn nhất
  review_due_at timestamptz NOT NULL,       -- hạn chấm xong
  pass_percent smallint NOT NULL,           -- ngưỡng đạt, % điểm tổng
  sample_template_id uuid REFERENCES practical_task_templates(id),
  sample_required boolean NOT NULL DEFAULT false, -- trưởng phòng phải dùng nguyên bài mẫu
  created_by_user_id uuid NOT NULL REFERENCES users(id),
  opened_at timestamptz, closed_at timestamptz, cancelled_at timestamptz,
  cancel_reason varchar(500),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  CHECK (status IN ('DRAFT','SCHEDULED','OPEN','CLOSED','CANCELLED','ARCHIVED')),
  CHECK (starts_at < assign_due_at AND assign_due_at < submit_due_at AND submit_due_at < review_due_at),
  CHECK (pass_percent BETWEEN 1 AND 100),
  CHECK (NOT sample_required OR sample_template_id IS NOT NULL),
  CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL))
);

CREATE TABLE post_assessment_campaign_courses (   -- khóa học áp dụng (mã chuẩn, mọi phiên bản)
  campaign_id uuid NOT NULL REFERENCES post_assessment_campaigns(id),
  course_code varchar(20) NOT NULL,
  category_id uuid NOT NULL REFERENCES competency_categories(id),
  tier smallint NOT NULL CHECK (tier BETWEEN 1 AND 3),
  PRIMARY KEY (campaign_id, course_code)
);

CREATE TABLE post_assessment_campaign_departments ( -- bộ phận tham gia
  campaign_id uuid NOT NULL REFERENCES post_assessment_campaigns(id),
  department_id uuid NOT NULL REFERENCES departments(id),
  PRIMARY KEY (campaign_id, department_id)
);

CREATE TABLE post_assessment_criteria (           -- tiêu chí của đợt
  id uuid PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES post_assessment_campaigns(id),
  competency_id uuid NOT NULL REFERENCES competencies(id),
  target_level smallint NOT NULL CHECK (target_level BETWEEN 1 AND 3),
  rubric jsonb NOT NULL,                    -- {"levels":[{"level":1,"description":"…"},…], "guidance":"…"}
  sort_order integer NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  UNIQUE (campaign_id, competency_id)
);

CREATE TABLE post_assessment_manager_tasks (
  id uuid PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES post_assessment_campaigns(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  kind varchar(20) NOT NULL,                -- DEPARTMENT / MANAGERS
  department_id uuid REFERENCES departments(id),
  handled_by_owner boolean NOT NULL DEFAULT false,  -- owner làm thay
  status varchar(20) NOT NULL,              -- WAITING/OPEN/ASSIGNED/SKIPPED/PUBLISHED/CANCELLED
  opened_at timestamptz,                    -- người phụ trách nhận nhiệm vụ (G1)
  template_id uuid REFERENCES practical_task_templates(id),  -- bài đang dùng
  due_at timestamptz,                       -- hạn nộp của nhiệm vụ
  review_due_at timestamptz,                -- hạn chấm của nhiệm vụ
  default_reviewer_user_id uuid REFERENCES users(id),
  first_assigned_at timestamptz,
  published_at timestamptz, published_by_user_id uuid REFERENCES users(id),
  skip_reason varchar(500),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  CHECK (kind IN ('DEPARTMENT','MANAGERS')),
  CHECK ((kind = 'DEPARTMENT') = (department_id IS NOT NULL)),
  CHECK (status IN ('WAITING','OPEN','ASSIGNED','SKIPPED','PUBLISHED','CANCELLED')),
  CHECK (due_at IS NULL OR review_due_at IS NULL OR due_at < review_due_at),
  CHECK ((status = 'PUBLISHED') = (published_at IS NOT NULL))
);
-- unique (campaign_id, department_id) WHERE kind = 'DEPARTMENT'; unique (campaign_id) WHERE kind = 'MANAGERS'

CREATE TABLE practical_task_sections (            -- phần của bài
  id uuid PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES practical_task_templates(id),
  kind varchar(20) NOT NULL,                -- MULTIPLE_CHOICE / ESSAY / VIDEO (G7 thêm loại khi được duyệt)
  title varchar(200) NOT NULL,
  prompt text NOT NULL,                     -- HTML đã làm sạch (IHtmlContentSanitizer)
  settings jsonb NOT NULL,                  -- VIDEO: {"tracks":["CAMERA","SCREEN"],"maxMinutes":10,"monitored":false}
  max_points numeric(6,2) NOT NULL CHECK (max_points >= 0),
  sort_order integer NOT NULL,
  status varchar(20) NOT NULL,              -- ACTIVE / ARCHIVED
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  CHECK (kind IN ('MULTIPLE_CHOICE','ESSAY','VIDEO')),
  CHECK (status IN ('ACTIVE','ARCHIVED'))
);

CREATE TABLE practical_task_section_questions (   -- câu trắc nghiệm của một phần
  section_id uuid NOT NULL REFERENCES practical_task_sections(id),
  question_id uuid NOT NULL REFERENCES questions(id),
  competency_id uuid NOT NULL REFERENCES competencies(id),   -- tiêu chí mà câu đo
  points numeric(5,2) NOT NULL CHECK (points > 0),
  sort_order integer NOT NULL,
  PRIMARY KEY (section_id, question_id)
);

CREATE TABLE practical_task_rubric_items (        -- mục chấm của phần tự luận / video
  id uuid PRIMARY KEY,
  section_id uuid NOT NULL REFERENCES practical_task_sections(id),
  competency_id uuid NOT NULL REFERENCES competencies(id),
  title varchar(200) NOT NULL,
  description text NOT NULL,                -- thế nào là đủ điểm
  max_points numeric(5,2) NOT NULL CHECK (max_points > 0),
  sort_order integer NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);

CREATE TABLE task_section_responses (             -- câu trả lời theo phần
  id uuid PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES task_submissions(id),
  section_id uuid NOT NULL REFERENCES practical_task_sections(id),
  answer_html text,                         -- ESSAY (đã làm sạch)
  recording_session_id uuid REFERENCES proctoring_sessions(id),  -- VIDEO
  auto_points numeric(6,2),                 -- MULTIPLE_CHOICE (máy chấm)
  max_points numeric(6,2) NOT NULL,
  ai_review jsonb, ai_model varchar(100), ai_reviewed_at timestamptz, ai_input_hash varchar(64),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  UNIQUE (submission_id, section_id)
);

CREATE TABLE task_choice_answers (
  response_id uuid NOT NULL REFERENCES task_section_responses(id),
  question_id uuid NOT NULL REFERENCES questions(id),
  option_id uuid REFERENCES question_options(id),  -- NULL = bỏ trống
  is_correct boolean NOT NULL,
  points numeric(5,2) NOT NULL CHECK (points >= 0),
  PRIMARY KEY (response_id, question_id)
);

CREATE TABLE task_rubric_scores (                 -- điểm theo mục rubric
  evaluation_id uuid NOT NULL REFERENCES task_evaluations(id),
  rubric_item_id uuid NOT NULL REFERENCES practical_task_rubric_items(id),
  points numeric(5,2) NOT NULL CHECK (points >= 0),  -- ≤ max_points: kiểm ở server
  ai_points numeric(5,2),                   -- AI gợi ý lúc chấm (để đối chiếu)
  comment text,
  PRIMARY KEY (evaluation_id, rubric_item_id)
);

CREATE TABLE post_assessment_support_requests (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  campaign_id uuid NOT NULL REFERENCES post_assessment_campaigns(id),
  manager_task_id uuid REFERENCES post_assessment_manager_tasks(id),  -- NULL = cả đợt
  target varchar(10) NOT NULL,              -- RND / MENTOR
  wants_compose boolean NOT NULL, wants_grading boolean NOT NULL,
  message text NOT NULL,
  status varchar(20) NOT NULL,              -- OPEN/ASSIGNED/IN_PROGRESS/DONE/DECLINED/CANCELLED
  requested_by_user_id uuid NOT NULL REFERENCES users(id),
  handler_user_id uuid REFERENCES users(id),     -- R&D đã nhận / mentor được phân công
  assigned_by_user_id uuid REFERENCES users(id), -- Platform Admin
  assigned_at timestamptz, accepted_at timestamptz, resolved_at timestamptz,
  resolution_note varchar(1000),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  CHECK (target IN ('RND','MENTOR')),
  CHECK (wants_compose OR wants_grading),
  CHECK (status IN ('OPEN','ASSIGNED','IN_PROGRESS','DONE','DECLINED','CANCELLED')),
  CHECK (target = 'MENTOR' OR status <> 'ASSIGNED'),
  CHECK (status NOT IN ('ASSIGNED','IN_PROGRESS','DONE') OR handler_user_id IS NOT NULL)
);
-- unique một phần: một yêu cầu đang mở cho mỗi (campaign_id, COALESCE(manager_task_id, …), target)
```

Chỉ mục: `post_assessment_manager_tasks (campaign_id, status)`, `task_assignments (manager_task_id, status)`, `task_assignments (reviewer_user_id, status)`, `post_assessment_support_requests (target, status)`, `post_assessment_support_requests (handler_user_id, status)`.

### 7.3 Hằng số

- `Statuses.PostAssessmentCampaign` / `.ManagerTask` / `.Evaluation` / `.SupportRequest` / `.SectionKind`.
- Mở rộng `Statuses.TaskAssignment`.
- `Domain/Constants/PostAssessment.cs`: giới hạn (tối đa 20 phần mỗi bài, 100 câu, 20 mục rubric mỗi phần, video 1–30 phút), mã thông báo, mã audit.

## 8. Quy tắc nghiệp vụ và mã lỗi (chặn ở server)

| # | Tình huống | Kết quả |
|---|---|---|
| R1 | Thứ tự các mốc sai (bắt đầu < hạn giao < hạn nộp < hạn chấm), hoặc mở đợt khi `submit_due_at` đã qua | 400 `CAMPAIGN_DATES_INVALID` |
| R2 | Đợt không có khóa học, không có bộ phận, hay không có tiêu chí | 400 `CAMPAIGN_INCOMPLETE` (kèm trường thiếu) |
| R3 | Tiêu chí không phải năng lực của Khung năng lực số đang dùng, hoặc một năng lực có hai tiêu chí. **Không** ràng buộc mức hay lĩnh vực của tiêu chí với khóa học: mức và nội dung bài do doanh nghiệp quyết định (Q4, Q8) | 400 `CRITERION_INVALID` / `CRITERION_DUPLICATE` |
| R4 | Sửa khóa học, tiêu chí hay ngưỡng đạt khi đợt đã mở | 409 `CAMPAIGN_FIELD_LOCKED` |
| R5 | Hạn của nhiệm vụ nằm ngoài khung của đợt (`due_at > submit_due_at`, `review_due_at > campaign.review_due_at`, hoặc hạn nộp đã qua) | 400 `TASK_DUE_OUTSIDE_CAMPAIGN` |
| R6 | Giao bài sau `assign_due_at`, hoặc khi đợt không ở OPEN | 409 `ASSIGN_WINDOW_CLOSED` / `CAMPAIGN_NOT_OPEN` |
| R7 | Giao cho người không thuộc bộ phận của nhiệm vụ (hoặc nhiệm vụ MANAGERS mà người đó không còn là trưởng phòng) | 400 `EMPLOYEE_NOT_IN_DEPARTMENT` |
| R8 | Giao cho người chưa học xong khóa nào của đợt (Q2: ít nhất một khóa; Q3: lượt học có `completed_at`, kể cả lượt bị hủy sau đó) hoặc hoàn thành trước `completed_from` | 400 `COURSE_NOT_COMPLETED` |
| R9 | Trưởng phòng tự giao bài cho chính mình hoặc tự đánh giá mình | 400 `SELF_ASSESSMENT` |
| R10 | Giao trùng một người trong cùng đợt | 409 `DUPLICATE_ASSIGNMENT` |
| R11a | Người chấm là chính người làm bài | 400 `SELF_REVIEW` |
| R11b | Người chấm không phải: trưởng phòng hiện tại, owner, R&D đã nhận yêu cầu chấm của nhiệm vụ, hay mentor được phân công cho nhiệm vụ | 400 `REVIEWER_NOT_ALLOWED` |
| R12 | Giao bài khi bài chưa đủ: không có phần nào; phần trắc nghiệm không có câu hoặc có câu không đúng 1 đáp án; tự luận / video thiếu đề hoặc thiếu mục rubric; có tiêu chí của đợt không được câu hay mục nào đo; câu hay mục đo năng lực ngoài tiêu chí | 400 `PAPER_INCOMPLETE` / `CRITERION_NOT_COVERED` |
| R13 | Sửa bài đã giao (`locked_at`) | 409 `PAPER_LOCKED` (sao chép để sửa) |
| R14 | Đợt "bắt buộc dùng bài mẫu" mà trưởng phòng đổi hoặc sửa bài | 409 `SAMPLE_REQUIRED` |
| R15 | Nộp sau hạn khi chưa được mở lại; nộp bài đã nộp / đã hủy | 409 `SUBMISSION_CLOSED` / `ALREADY_SUBMITTED` |
| R16 | Nộp thiếu: tự luận rỗng; phần video không có bản ghi đã kết thúc, có ít nhất một chunk, thuộc đúng bài và đúng phần | 400 `ANSWER_MISSING` / `RECORDING_REQUIRED` |
| R17 | Mở lại cho bài đã nộp; hạn mở lại không sau hạn cũ hoặc vượt hạn chấm của đợt | 400 `REOPEN_INVALID` |
| R18 | Chấm điểm vượt `max_points`; mức đạt ngoài 0..mức cần đạt; tích minh chứng khi kết luận không phải Đạt | 400 `SCORE_OUT_OF_RANGE` / `LEVEL_OUT_OF_RANGE` / `EVIDENCE_REQUIRES_PASS` |
| R19 | Chấm hoặc duyệt khi mình không phải người chấm / người duyệt; mentor chưa được phân công | 404 (ngoài phạm vi) |
| R20 | Công bố khi còn bài đã nộp chưa FINAL, hoặc còn người chưa nộp mà vẫn trong hạn (kể cả hạn mở lại) | 409 `RESULTS_NOT_READY` (kèm số lượng) |
| R21 | Sửa phiếu chấm sau khi công bố | 409 `RESULTS_PUBLISHED` |
| R22 | Gửi yêu cầu R&D khi doanh nghiệp không có R&D phụ trách (`CourseUpdateDeciders` ≠ RND); gửi trùng yêu cầu đang mở | 409 `RND_NOT_AVAILABLE` / `SUPPORT_REQUEST_OPEN` |
| R23 | Phân công người không phải mentor đang hoạt động | 400 `MENTOR_INVALID` |
| R24 | Doanh nghiệp đang dùng thử, chưa mua khóa | 403 + `PostAssessmentAccess.TrialLockedMessage` (403 không mang mã riêng) |
| R25 | Tên trùng với một đợt còn dùng (bản nháp, chờ mở, đang chạy), không phân biệt hoa thường, khoảng trắng, cách gõ dấu. Đợt đóng, hủy, lưu trữ trả lại tên | 409 `CAMPAIGN_NAME_TAKEN` |
| R26 | Lưu từ một trang cũ: `expectedUpdatedAt` gửi kèm khác bản đang lưu (không gửi thì không kiểm tra) | 409 `CAMPAIGN_CHANGED` |
| R27 | Đợt đã mở: xóa mục tiêu, bỏ hết bộ phận / thêm bộ phận khi hạn giao bài đã qua | 400 `CAMPAIGN_INCOMPLETE` / `CAMPAIGN_DATES_INVALID` |
| R28 | Mở đợt có bộ phận đã lưu trữ / có tiêu chí không còn trong Khung năng lực số | 400 `DEPARTMENT_INVALID` / `CRITERION_INVALID` |
| R29 | Lưu trữ bộ phận đang có nhiệm vụ của một đợt chờ mở hoặc đang chạy | 409 `DEPARTMENT_IN_ASSESSMENT` |
| R30 | Thao tác sai trạng thái: mở đợt không phải bản nháp / sửa, hủy đợt đã kết thúc / lưu trữ đợt đang chạy / lưu trữ hai lần | 409 `CAMPAIGN_NOT_DRAFT` / `CAMPAIGN_NOT_EDITABLE`, `CAMPAIGN_NOT_OPEN` / `CAMPAIGN_RUNNING` / `CAMPAIGN_ARCHIVED` |
| R31 | Trả nhiệm vụ cho bộ phận chưa có trưởng phòng, hoặc tài khoản trưởng phòng bị khóa (khóa tạm vì sai mật khẩu không tính) / đổi người phụ trách của nhiệm vụ MANAGERS, đã hủy, đã công bố | 409 `NO_DEPARTMENT_MANAGER` / `TASK_NOT_ACTIVE` |
| R32 | Dữ liệu gửi lên không dùng được: tên, mục tiêu, lý do không có chữ hay số nào; tên nhiều dòng; ký tự điều khiển; ngày ngoài 2000–2100; danh sách null; thiếu `byOwner`; bộ lọc trạng thái lạ; trang ngoài 1–100 000 | 400, lý do trong `errors[].message` |
| R33 | Chọn trưởng phòng là người có tài khoản bị khóa không thời hạn hoặc ngừng hoạt động (trưởng phòng chưa thay được, nên bộ phận sẽ kẹt với người không đăng nhập được). Áp dụng ở mọi nơi chọn trưởng phòng | 400 `MANAGER_ACCOUNT_LOCKED` |

Lỗi theo dạng sẵn có: `BadRequestException` / `ConflictException` kèm mã trong `errors[].message`.

## 9. Ba mốc năng lực và mức yêu cầu

Cho nhân viên `e`, lĩnh vực `d` (một trong 6 lĩnh vực), và đợt có tiêu chí thuộc `d`:

| Mốc | Cách tính | Nguồn |
|---|---|---|
| **Khảo sát** | `Baseline[(e, d)]`; không có thì để trống | `EmployeeDomainLevelsReader` (không đổi) |
| **Sau khóa** | max(khảo sát ?? 0, bậc cao nhất của các khóa thuộc `d` mà `e` đã hoàn thành **trước lúc chấm xong**). Không tính minh chứng thực tế, cũng không tính minh chứng của chính đợt này. | Hàm mới trong reader: thêm từ điển `Learned` (khảo sát + khóa), không đổi `Current` |
| **Sau đánh giá** | Người chấm ghi mức đạt cho từng tiêu chí và chốt mức của lĩnh vực `d` (Q4: doanh nghiệp quyết định mức; màn chấm gợi ý mức thấp nhất của các tiêu chí thuộc `d`). Hiện **cả khi thấp hơn mốc "sau khóa"**: đây là số đo, không hạ mức hiện tại; biểu đồ C6 chỉ ra chỗ giảm, việc xử lý do doanh nghiệp (Q5). | `competency_evaluation_results.achieved_level` |
| **Yêu cầu** | Mức vị trí đặt ở Khung năng lực số, nếu không có thì theo chuẩn vị trí | `PositionTargetsReader` |
| **Hiện tại** (không đổi) | Chỉ tăng khi bài **Đạt + được tích minh chứng + đã công bố**: ghi `competency_evidences` PRACTICAL_TASK → reader nâng mức. Không bao giờ hạ. | Có sẵn |

## 10. AI

| Việc | Hàm | Gửi gì | Không gửi |
|---|---|---|---|
| Gợi ý nội dung bài (G2) | `IGeminiService.SuggestAssessmentPaperAsync` + bản stream `POST /content-ai/assessment/suggest/stream` (theo mẫu `StreamModuleSuggestionUseCase`) | Mã và tên khóa, tên mô đun, kết quả đầu ra của khóa; tiêu chí (năng lực + mức); yêu cầu của thông tư ở các bậc của mức đó (`ContentAiCirculars`); các loại phần muốn có | Không có dữ liệu nhân viên |
| Gợi ý điểm tự luận (G4) | `IGeminiService.EvaluateAssessmentAnswersAsync` | Đề bài, các mục rubric (tiêu đề, mô tả, điểm tối đa), mức cần đạt, câu trả lời | Tên, email, mã nhân viên, bộ phận, vị trí, tên doanh nghiệp. Trước khi gửi, server thay tên / email / mã nhân viên của người làm bài trong câu trả lời bằng `[Người làm bài]` (Q23) |
| Gợi ý điểm video | **Không làm ở G4** (Q22) | — | — |

Quy tắc chung:

- Không có key → `AI_NOT_CONFIGURED`; AI lỗi hoặc không trả lời → `AI_UNAVAILABLE`.
- Chỉ giữ điểm gợi ý cho đúng các mục rubric đã gửi, trong khoảng 0..max.
- Bỏ mục không khớp; không còn mục nào thì trả `AI_UNAVAILABLE`.
- Không bao giờ điền điểm thay người chấm. Gợi ý hiện cạnh ô điểm với nhãn "AI gợi ý · cần kiểm tra".
- Gợi ý được lưu trong `task_section_responses.ai_review`, dùng lại khi `ai_input_hash` không đổi.
- Model và key theo `IGeminiService` sẵn có. nginx: đường `/api/v1/post-assessments/grading/*/ai-review` cho 150 s.

## 11. Ghi hình (phần Video)

- **Cấu hình mỗi phần:**
  - nguồn ghi: Camera / Màn hình / Cả hai; luôn có micro;
  - thời lượng tối đa: mặc định 10 phút, 1–30 (Q12);
  - "Bật giám sát": mặc định **tắt**.
- **`ProctorController` thêm `ProctorOptions`:**
  - `tracks`: những luồng phải bật; khóa bài chỉ theo luồng đó;
  - `monitored`: false → không ghi nhật ký rời trang, sao chép, khuôn mặt, nhàn rỗi, màn hình phụ; không đọc cảnh báo bằng giọng; cho chọn cửa sổ hay thẻ thay vì cả màn hình;
  - `maxDurationMs`: đến giới hạn thì tự dừng.

  Bài thi cuối khóa giữ mặc định hiện tại, không đổi hành vi.
- **Phiên ghi:** mở bằng `POST /me/post-assessments/{assignmentId}/sections/{sectionId}/recording`, tạo `proctoring_sessions` loại `TASK_VIDEO` (`course_id` NULL, `monitored` theo phần). Chunk, kết thúc đoạn và sự kiện đi qua các endpoint `/me/pulse/proctoring/{sid}/…` sẵn có. Khi `monitored = false`, endpoint sự kiện trả 409.
- **Ghi lại:** được ghi lại trước khi nộp. Phiên cũ chuyển ABANDONED; khi nộp chỉ giữ phiên cuối cùng.
- **Khi chấm:** người chấm xem bằng `RecordingPlayer`, link ký HMAC như hiện nay.
- **Khi có giám sát:** lúc nộp tạo `proctoring_behavior_reports` kèm `task_submission_id`, qua hàng đợi phân tích sẵn có.
- **Không bao giờ làm giả video:** không có bản ghi thì không nộp được (R16).

## 12. API

Tiền tố `api/v1`. Mọi action đều có `[HasPermission]`. Use case đặt trong `Application/UseCases/PostAssessment/<Feature>/`.

**Đợt** — `PostAssessmentCampaignsController` `post-assessments/campaigns`:

| Phương thức + đường | Quyền | Việc |
|---|---|---|
| `GET /` `?status&search&page` | campaign.read | Danh sách + `needsAttention` (owner) |
| `GET /{id}` | campaign.read | Chi tiết + tiến độ từng nhiệm vụ (manager: chỉ nhiệm vụ của mình) |
| `POST /eligibility-preview` | campaign.manage | Khóa, bộ phận, `completedFrom` → số người đủ điều kiện theo bộ phận (cả trưởng phòng) |
| `POST /` · `PUT /{id}` | campaign.manage | Tạo DRAFT · sửa (theo §6.1); `PUT` nhận thêm `expectedUpdatedAt` (R26) |
| `POST /{id}/open` · `/cancel {reason}` · `/archive` | campaign.manage | Theo sơ đồ 6.1 |
| `PUT /{id}/tasks/{taskId}/handler {byOwner}` | campaign.manage | Owner làm thay / trả lại cho trưởng phòng (`byOwner` bắt buộc) |

**Nhiệm vụ** — `PostAssessmentTasksController` `post-assessments/tasks`:

| Phương thức + đường | Quyền | Việc |
|---|---|---|
| `GET /mine` | task.manage | Nhiệm vụ mình phụ trách (owner: cả nhiệm vụ MANAGERS và nhiệm vụ làm thay) |
| `GET /{taskId}` | task.manage | Người đủ điều kiện (gợi ý chọn, lý do loại), bài, hạn, người chấm có thể chọn, tiến độ từng người |
| `PUT /{taskId}/paper {templateId \| "new" \| "sample"}` | task.manage | Gắn bài: sao chép từ thư viện, tạo bài mới, hoặc dùng bài mẫu |
| `PUT /{taskId}/plan {dueAt, reviewDueAt, defaultReviewerUserId}` | task.manage | R5, R11 |
| `POST /{taskId}/assign {employees:[{employeeId, reviewerUserId?}]}` | task.manage | R6–R12; khóa bài; thông báo |
| `POST /{taskId}/skip {reason}` | task.manage | → SKIPPED |
| `POST /{taskId}/assignments/{aid}/reopen {until, reason}` · `/cancel {reason}` · `PUT …/reviewer {userId}` | task.manage | R17, R11 |
| `POST /{taskId}/publish` | task.manage | R20; ghi minh chứng; thông báo |

**Bài đánh giá** — `PostAssessmentPapersController` `post-assessments/papers`:

| Phương thức + đường | Quyền | Việc |
|---|---|---|
| `GET /library?courseCode&search` | library.read | Thư viện |
| `GET /{id}` · `GET /{id}/preview` | paper.manage | Bài (trả về cả bài sau mỗi lần sửa, như `useCourseEdit`) · bản nhân viên thấy (không có đáp án) |
| `POST /` `{inLibrary, relatedCourseCode?, taskId?, supportRequestId?}` · `PUT /{id}` · `POST /{id}/copy` · `POST /{id}/archive` | paper.manage | R13, R14 |
| `POST /{id}/sections {kind, position}` · `PUT /{id}/sections/{sid}` · `POST …/{sid}/move {toIndex}` · `POST …/{sid}/archive` | paper.manage | Phần; `PUT` nhận cả rubric |
| `POST …/{sid}/questions` · `PUT …/questions/{qid}` · `POST …/questions/{qid}/remove` · `POST …/questions/import {questionIds}` | paper.manage | Câu tự soạn / lấy từ ngân hàng khóa |
| `GET /course-questions?courseCode&competencyId` | paper.manage | Duyệt ngân hàng câu của khóa (câu ôn tập + câu cuối khóa của phiên bản đang dùng) |
| `POST /content-ai/assessment/suggest/stream` | paper.manage | §10 |

**Nhân viên** — `MyPostAssessmentsController` `me/post-assessments`:

| Phương thức + đường | Quyền | Việc |
|---|---|---|
| `GET /` · `GET /{aid}` | task.read | Danh sách · bài (không có đáp án), hạn, trạng thái, kết quả nếu đã công bố |
| `POST /{aid}/start` | task.submit | → IN_PROGRESS |
| `POST /{aid}/sections/{sid}/recording` | task.submit | Mở phiên `TASK_VIDEO` |
| `POST /{aid}/submit {sections:[…]}` | task.submit | R15, R16; chấm trắc nghiệm; thông báo người chấm |

**Chấm** — `PostAssessmentGradingController` `post-assessments/grading`:

| Phương thức + đường | Quyền | Việc |
|---|---|---|
| `GET /queue?status` | grade | Bài mình chấm hoặc duyệt |
| `GET /{aid}` | grade | Bài nộp, bản ghi (link ký), báo cáo hành vi, rubric, phiếu chấm, gợi ý AI đã lưu |
| `POST /{aid}/ai-review {sectionId}` | grade | §10 |
| `PUT /{aid}/evaluation` · `POST /{aid}/evaluation/complete` | grade | Lưu nháp · hoàn tất (R18) |
| `POST /{aid}/evaluation/approve` · `/return {note}` | task.manage | Người duyệt |

**Hỗ trợ** — `PostAssessmentSupportController` `post-assessments/support-requests`:

| Phương thức + đường | Quyền | Việc |
|---|---|---|
| `POST /` · `POST /{id}/cancel` | support.request | R22 |
| `GET /` | support.request hoặc support.handle | Người gửi: của mình · R&D: hàng đợi RND của tổ chức · mentor: được phân công cho mình |
| `POST /{id}/accept` · `/complete {templateId?, note}` · `/return {note}` · `/decline {reason}` | support.handle | Theo §6.5 |

**Platform** — `PlatformAssessmentSupportController` `platform/assessment-support`:

| Phương thức + đường | Quyền | Việc |
|---|---|---|
| `GET /` | platform.assessment_support.manage | Danh sách yêu cầu mentor |
| `PUT /{id}/mentor {mentorUserId}` · `POST /{id}/decline {reason}` | platform.assessment_support.manage | Phân công / từ chối; audit |

**Báo cáo** — trong `PostAssessmentCampaignsController`:

| Phương thức + đường | Quyền | Việc |
|---|---|---|
| `GET /{id}/report?departmentId&positionId&categoryId&includeUnpublished` | report.read | Số liệu các biểu đồ (§14), trong phạm vi người xem |
| `GET /{id}/report/people?…&chart&key` | report.read | Danh sách người khi bấm vào biểu đồ |
| `GET /{id}/report.xlsx?…` | report.read + report.export | §15 |

**Gỡ ở G2:** `TasksController`, `ReviewQueueController`, `SubmissionsController`, `MyTasksController` cùng các use case `Tasks/*` và `Me/*MyTask*`. Dữ liệu cũ (kind `PRACTICAL`) vẫn được đọc ở những nơi đang hiện lịch sử.

## 13. Màn hình

| Mã | Đường dẫn | Vai trò | Nội dung |
|---|---|---|---|
| OW-48 | `/enterprise/post-assessments` | OWNER | Mục menu "Đánh giá sau học", ngay sau "Khoảng trống năng lực". Gồm: dải "Cần xử lý" (bộ phận chưa có trưởng phòng, quá hạn giao, người chấm không còn hoạt động, yêu cầu hỗ trợ bị từ chối hoặc trả lại) và danh sách đợt (trạng thái, khung thời gian, tiến độ). |
| OW-49 | `/enterprise/post-assessments/new` | OWNER | Tạo đợt, 4 bước: Thông tin → Khóa & đối tượng (đếm theo bộ phận) → Thời gian & tiêu chí → Bài mẫu & xem lại. |
| OW-50 | `/enterprise/post-assessments/:id/edit` | OWNER | Sửa (theo §6.1). |
| OW-51 | `/enterprise/post-assessments/:id` | OWNER | Các tab: Tiến độ (theo bộ phận) / Báo cáo / Trưởng phòng (nhiệm vụ MANAGERS) / Hỗ trợ. |
| OW-52 | `/enterprise/post-assessments/:id/tasks/:taskId` | OWNER | Nhiệm vụ owner làm thay hoặc nhiệm vụ MANAGERS (cùng component với MG-17). |
| MG-15 | `/enterprise/team/assessments` | MANAGER | Mục menu "Đánh giá sau học", ngay sau "Kết quả bài làm". Tab "Nhiệm vụ" và tab "Cần chấm / cần duyệt". |
| MG-17 | `/enterprise/team/assessments/:taskId` | MANAGER | 4 bước (Người làm bài → Bài đánh giá → Hạn & người chấm → Giao), sau đó theo dõi từng người, mở lại, hủy, công bố; tab Báo cáo của bộ phận. |
| MG-08..MG-12 | (cũ) | — | `RETIRED`; `legacy-redirects` → MG-15. (MG-16 đã thuộc Report Studio nên trang nhiệm vụ của trưởng phòng là MG-17.) |
| SHR-07 | `/enterprise/assessment-library` | OWNER, MANAGER, RND | Thư viện bài mẫu theo khóa (cây 6 lĩnh vực × 3 mức như RD-01). |
| SHR-08 | `/enterprise/assessment-papers/:paperId` | OWNER, MANAGER, RND | Trình soạn bài (§13.1); quay lại nơi đã mở (`backState`). |
| SHR-09 | `/enterprise/assessment-grading/:assignmentId` | OWNER, MANAGER, RND | Bàn chấm. |
| RD-02 | `/enterprise/rnd/assessments` | RND | Tab "Yêu cầu gửi tới R&D", "Thư viện bài mẫu", "Bài cần chấm". |
| EM-17 | `/enterprise/me/assessments` | EMPLOYEE, MANAGER | Mục "Bài đánh giá" trên header Pulse: cần làm / đã nộp / có kết quả. |
| EM-18 | `/enterprise/me/assessments/:assignmentId` | EMPLOYEE, MANAGER | Làm bài; ẩn header như trang thi. |
| EM-19 | `/enterprise/me/assessments/:assignmentId/result` | EMPLOYEE, MANAGER | Kết quả đã công bố. |
| EM-01 | (có sẵn) | | "Việc tiếp theo": bài đánh giá chưa nộp đứng trước khóa học (Q16). |
| MT-08 | `/mentor/assessment-support` | MENTOR | Yêu cầu được phân công + bài cần chấm. |
| MT-09 | `/mentor/assessment-support/grading/:assignmentId` | MENTOR | Bàn chấm (cùng component với SHR-09). |
| MT-10 | `/mentor/assessment-papers/:paperId` | MENTOR | Trình soạn bài (cùng component với SHR-08). |
| PA-20 | `/platform/assessment-support` | PLATFORM_ADMIN | "Hỗ trợ đánh giá": yêu cầu mentor của các doanh nghiệp, phân công như PA-14. |

**Chung cho mọi màn:**

- Mỗi màn là một mục trong `lib/screens/*`, trang khai báo bằng `lazyPage`.
- Dữ liệu qua `services/post-assessment.service.ts` + `hooks/use-post-assessments.ts` (TanStack Query).
- Bài nháp: `exam-draft`-like `lib/assessment-draft.ts`, localStorage `dt-assessment-draft:v1:{user}:{assignmentId}`.
- Mock: `services/mock/server/handlers/post-assessments.ts` với dữ liệu demo tự nhất quán. Mock không có video (như bộ phụ đề) và không có AI: trả `AI_NOT_CONFIGURED`.
- Toàn bộ chữ tiếng Việt.

### 13.1 Trình soạn bài (G2)

- **Khung:** giống course builder, trong `.pulse-ui pa-console` như RD-01.
  - Cột trái: danh sách phần, kéo để đổi chỗ, có nút Lên/Xuống.
  - Giữa: phần đang mở.
  - Nút "+" giữa hai phần mở menu loại phần.
  - Đầu trang: tên bài, lời dặn, tiêu chí (chỉ đọc nếu là bài của đợt), tổng điểm, "Xem như nhân viên", "Gợi ý bằng AI".
- **Trắc nghiệm:**
  - dùng lại `QuizEditor` qua `CourseBuilderServiceContext.Provider`, với một adapter đổi `addQuestion` / `updateQuestion` / `removeQuestion` sang endpoint của bài, và đổi phần thành dạng `CatalogModule`;
  - thêm prop `variant="assessment"` để bỏ chữ "ôn tập";
  - nút "Lấy từ ngân hàng câu hỏi của khóa" (lọc theo năng lực);
  - mỗi câu gắn một tiêu chí, có điểm.
- **Tự luận:** đề bằng `RichTextEditor`, bảng mục rubric (tiêu chí năng lực, mô tả, điểm tối đa).
- **Video:** đề, nguồn ghi, thời lượng, công tắc "Bật giám sát" (tắt sẵn), bảng mục rubric.
- **Xem như nhân viên:** dựng đúng component của EM-18 ở chế độ `preview`: không ghi hình, không nộp.

## 14. Báo cáo — cách tính từng biểu đồ

**Tập dữ liệu chung:**

- Bài của đợt khác `CANCELLED`, nằm trong phạm vi người xem (owner: cả công ty; manager: bộ phận mình), sau khi áp bộ lọc bộ phận / vị trí / lĩnh vực.
- Bài có kết quả = phiếu chấm `FINAL`. Mặc định chỉ tính bài đã công bố; công tắc "Gồm kết quả chưa công bố" chỉ owner và manager thấy.
- Mỗi biểu đồ ghi rõ N.
- Không có dữ liệu thì hiện trạng thái trống, **không vẽ số giả**.
- Màu dùng lại bộ màu của OW-21 (khảo sát `#c27803`, hiện tại `#2563d6`, yêu cầu `#e04f7d`). Màu mới kiểm bằng validator của skill dataviz ở G6, cả giao diện sáng lẫn tối.

| # | Biểu đồ | Cách tính | Dạng đề xuất | Bấm vào |
|---|---|---|---|---|
| C1 | Tiến độ đợt theo bộ phận | Mỗi nhiệm vụ (bộ phận, và "Trưởng phòng"): **đủ điều kiện** (tính lúc đọc) → **đã giao** → **đã nộp** (SUBMITTED / GRADED / PASSED / FAILED) → **đã chấm** (phiếu FINAL) → **đạt** (verdict PASSED). Kèm số "quá hạn chưa nộp". | Mỗi bộ phận một hàng, thanh lồng 4 nấc theo tỷ lệ trên "đã giao", có số ở cuối hàng | Một nấc của một bộ phận → danh sách người ở nấc đó |
| C2 | Trước – sau theo lĩnh vực | Mỗi lĩnh vực có tiêu chí: trung bình (0–3) của **khảo sát** (chỉ người có khảo sát, ghi n), **sau khóa**, **sau đánh giá** (§9) trên những người có kết quả; cộng trung bình **mức yêu cầu**. Thêm tỷ lệ người đạt mức yêu cầu ở từng mốc. | Mỗi lĩnh vực một hàng, 3 điểm nối nhau trên thang Cơ bản → Nâng cao, vạch đứt là mức yêu cầu; có bảng cho trình đọc màn hình | Một lĩnh vực → từng người với 3 mốc và mức yêu cầu |
| C3 | Phân bố điểm | `overall_score` của phiếu FINAL, 10 khoảng (0–9 … 90–100). Mỗi cột tách Đạt / Chưa đạt; vạch dọc ở ngưỡng đạt. Bài "Không nộp" không vào biểu đồ, chỉ ghi số. | Biểu đồ cột | Một cột → người trong khoảng điểm đó |
| C4 | Điểm trung bình theo tiêu chí | Mỗi tiêu chí: trung bình `competency_evaluation_results.score` (%) và tỷ lệ người có `achieved_level ≥ target_level` | Thanh ngang xếp từ thấp lên, vạch ngưỡng | Một tiêu chí → người chưa đạt mức |
| C5 | Người cần hỗ trợ | Một trong các điều kiện: kết luận Chưa đạt; có tiêu chí `achieved_level < target_level`; EXPIRED (không nộp); (nếu có giám sát) báo cáo hành vi mức HIGH. Xếp theo số tiêu chí thiếu, giảm dần, rồi theo điểm, tăng dần. | Danh sách: tên, bộ phận, vị trí, tiêu chí thiếu ("Dữ liệu 3.2: Cơ bản → cần Trung cấp"), điểm, trạng thái | Một người → bảng người (3 mốc theo lĩnh vực, bài làm, phiếu chấm) |
| C6 | Sau khóa và sau đánh giá (Q5) | Mỗi người × lĩnh vực có kết quả: so mốc **sau khóa** với mốc **sau đánh giá** (§9) → cao hơn / bằng / thấp hơn. Theo lĩnh vực: số người ở mỗi nhóm và chênh lệch trung bình. Không hạ mức hiện tại, không gợi ý hành động: doanh nghiệp tự quyết. | Mỗi lĩnh vực một hàng: hai điểm (sau khóa → sau đánh giá) nối bằng mũi tên, nhóm "thấp hơn" tô nổi; cột số người theo nhóm; bảng cho trình đọc màn hình | Một lĩnh vực hoặc nhóm "thấp hơn" → danh sách người với hai mốc |

## 15. Xuất báo cáo

**Excel** (sinh ở server bằng `IAssessmentReportWorkbookWriter` → `Infrastructure/Documents/AssessmentReportWorkbookWriter`, OpenXml `SpreadsheetDocument`):

- Tên file `danh-gia-sau-hoc_{ten-dot}_{yyyyMMdd-HHmm}.xlsx`.
- Dòng tiêu đề được cố định và có bộ lọc.
- Ô bắt đầu bằng `= + - @` được thêm `'` để chặn chèn công thức.
- Mức ghi bằng chữ: Chưa đạt Cơ bản / Cơ bản / Trung cấp / Nâng cao; ô trống = chưa có dữ liệu.
- Không có số điện thoại, không có email.

| Sheet | Cột |
|---|---|
| **Thông tin** | Tên đợt · Mục tiêu · Khóa học áp dụng · Hoàn thành từ · Bộ phận tham gia · Bắt đầu · Hạn giao · Hạn nộp · Hạn chấm · Ngưỡng đạt · Tiêu chí (năng lực — mức) · **Phạm vi xuất** (Toàn công ty / Bộ phận …) · **Bộ lọc đang dùng** · Gồm kết quả chưa công bố (Có/Không) · **Ngày xuất** (giờ Việt Nam) · Người xuất |
| **Tiến độ bộ phận** | Bộ phận · Người phụ trách · Đủ điều kiện · Đã giao · Đã nộp · Quá hạn chưa nộp · Đã chấm · Đạt · Chưa đạt · Không nộp · Ngày công bố |
| **Kết quả nhân viên** | Mã NV · Họ tên · Bộ phận · Vị trí · Khóa đã hoàn thành (tên – ngày) · Bài đánh giá · Người giao · Người chấm · Người duyệt · Hạn nộp · Mở lại đến · Ngày nộp · Trạng thái · Điểm tổng (%) · Ngưỡng đạt · Kết luận · Tính là minh chứng · Ngày công bố · rồi mỗi tiêu chí 3 cột: `{mã năng lực} Điểm (%)` · `{mã} Mức cần đạt` · `{mã} Mức đạt` |
| **Theo lĩnh vực** | Mã NV · Họ tên · Bộ phận · Vị trí · Lĩnh vực · Mức khảo sát · Mức sau khóa · Mức sau đánh giá · Mức yêu cầu của vị trí · Còn thiếu (số mức) |
| **Theo tiêu chí** | Mã năng lực · Tên năng lực · Lĩnh vực · Mức cần đạt · Số bài đã chấm · Điểm TB (%) · Số người đạt mức · Tỷ lệ đạt |

**PDF:**

- In từ trình duyệt qua khung ẩn bằng `features/platform/circulars/print-html.ts` (chuyển sang `lib/` để dùng chung), như `lib/circular-print.ts`.
- Trang đầu ghi: tên đợt, phạm vi, bộ lọc, ngày xuất.
- Sau đó các biểu đồ (SVG nhúng thẳng) và bảng C5.

## 16. Thông báo và audit

**Thông báo** (bảng `notifications`, đẩy SignalR qua `INotificationSender` sau commit; `related_entity_type` = `post_assessment_*`):

| Mã | Người nhận | Lúc gửi |
|---|---|---|
| `POST_ASSESSMENT_TASK_RECEIVED` | Trưởng phòng / owner | Đợt mở; trưởng phòng đổi; owner trả việc |
| `POST_ASSESSMENT_NEEDS_MANAGER` | Owner | Đợt mở mà bộ phận chưa có trưởng phòng, hoặc tài khoản trưởng phòng bị khóa |
| `POST_ASSESSMENT_TASK_WITHDRAWN` | Trưởng phòng | Nhiệm vụ đang mở không còn của mình: owner làm thay, hoặc bộ phận bị bỏ khỏi đợt |
| `POST_ASSESSMENT_ASSIGNED` | Nhân viên | Được giao bài |
| `POST_ASSESSMENT_REOPENED` | Nhân viên | Được mở lại hạn |
| `POST_ASSESSMENT_SUBMITTED` | Người chấm | Nhân viên nộp |
| `POST_ASSESSMENT_APPROVAL_NEEDED` | Người duyệt | R&D / mentor chấm xong |
| `POST_ASSESSMENT_RETURNED` | Người chấm | Bị trả lại |
| `POST_ASSESSMENT_PUBLISHED` | Nhân viên | Kết quả đã công bố |
| `POST_ASSESSMENT_SUPPORT_REQUESTED` | Tài khoản R&D (RND) / Platform Admin (MENTOR) | Có yêu cầu mới |
| `POST_ASSESSMENT_SUPPORT_ASSIGNED` | Mentor | Được phân công |
| `POST_ASSESSMENT_SUPPORT_UPDATED` | Người gửi | Yêu cầu được nhận, xong, trả lại hay bị từ chối |
| `POST_ASSESSMENT_DUE_SOON` (Q15) | Trưởng phòng / nhân viên / người chấm | 2 ngày trước hạn giao / hạn nộp / hạn chấm |

**Job.** `PostAssessmentBackgroundService` chạy mỗi giờ:

- SCHEDULED → OPEN;
- gửi nhắc hạn;
- đóng đợt khi mọi nhiệm vụ đã xong.

**Audit** (ghi sau lần save chính):

- `POST_ASSESSMENT_CAMPAIGN_OPENED` / `_CANCELLED` / `_ARCHIVED`
- `POST_ASSESSMENT_HANDLER_CHANGED`
- `POST_ASSESSMENT_ASSIGNED`, `POST_ASSESSMENT_REOPENED` (lý do), `POST_ASSESSMENT_ASSIGNMENT_CANCELLED` (lý do)
- `POST_ASSESSMENT_EVALUATION_APPROVED`
- `POST_ASSESSMENT_PUBLISHED` (số bài, số minh chứng)
- `POST_ASSESSMENT_MENTOR_ASSIGNED`

## 17. Các giai đoạn

Mỗi giai đoạn: chạy được, có test, một commit riêng (conventional commits, không có dòng Co-Authored-By). Trước khi báo xong mỗi giai đoạn phải đạt:

- `dotnet build` sạch, `tsc -b` sạch;
- `dotnet test` và `npm test` xanh;
- kiểm tra bằng Playwright ở desktop và mobile, giao diện sáng và tối, cho các màn của giai đoạn đó.

| GĐ | Backend | Frontend | Test chính |
|---|---|---|---|
| **G1** Đợt + nhiệm vụ | SQL v3.19 (5 bảng của G1), entity, configuration, DbSet, migration `AddPostAssessmentCampaigns`; quyền, status; `PostAssessmentScope`, `PostAssessmentEligibility`; API đợt + `GET /tasks/mine`, `GET /tasks/{id}` (danh sách đủ điều kiện, chưa giao); job mở đợt; thông báo R1–R4, `TASK_RECEIVED`, `NEEDS_MANAGER`; chặn dùng thử | OW-48, OW-49/50, OW-51 (tab Tiến độ), OW-52 (chỉ xem), MG-15, MG-17 bước 1; mục menu; khóa dùng thử; MG-08..12 → RETIRED + chuyển hướng; mock | Use case + phạm vi (manager khác bộ phận → 404, trưởng phòng bị loại khỏi phòng mình, đủ điều kiện theo khóa / ngày / bộ phận); CHECK, unique chạy trên PostgreSQL; Vitest: logic đủ điều kiện, wizard, sitemap |
| **G2** Soạn bài + thư viện + giao | SQL v3.20 (§7.1 + bảng của bài, backfill `kind`); API bài + phần + câu + rubric + ngân hàng khóa; AI gợi ý (stream); plan, assign, skip, reviewer; R5–R14; gỡ 4 controller cũ và use case cũ; các reader ở H11 lọc theo `kind` | SHR-07, SHR-08 (QuizEditor adapter, kéo thả, xem trước), MG-17 bước 2–4, OW-52; xóa trang, dịch vụ, mock của task cũ | Validator bài; khóa bài; R7–R11; AI không key → `AI_NOT_CONFIGURED`; Vitest: adapter, sắp xếp, kiểm bài đủ |
| **G3** Làm bài + nộp | Start, recording `TASK_VIDEO`, submit (chấm trắc nghiệm), reopen, cancel; R15–R17; nhắc hạn (nếu Q15 đồng ý); EM-01 next step | EM-17, EM-18 (nháp, ghi hình theo `tracks` / `monitored` / thời lượng, khóa khi quá hạn), EM-19 (rỗng khi chưa công bố); `ProctorOptions` mới (bài thi cuối khóa giữ nguyên) | Hạn nộp / mở lại; video thiếu bản ghi; không lộ đáp án; CHECK `proctoring_sessions` trên PostgreSQL; Vitest: nháp, controller với `tracks` |
| **G4** Chấm + công bố | Bàn chấm, phiếu nháp / hoàn tất / duyệt / trả lại, AI tự luận (ẩn danh), `competency_evaluation_results`, công bố → minh chứng + `employee_competency_profiles`, reader `Learned`; báo cáo hành vi cho video có giám sát; R18–R21 | SHR-09 / bàn chấm dùng chung, hàng đợi MG-15, EM-19 | Tự chấm, chưa chấm hết mà công bố, sửa sau công bố, minh chứng nâng mức, nhân viên / chatbot không thấy điểm chưa công bố |
| **G5** R&D + mentor | Yêu cầu hỗ trợ, phân công, phạm vi mentor / R&D, người chấm R&D / mentor, duyệt cuối; R22–R23 | RD-02, MT-08..10, PA-20, nút "Nhờ R&D soạn bài" / "Mời R&D chấm" / "Yêu cầu mentor hỗ trợ" | Mentor chưa phân công → 404; mentor không thấy nhân viên khác; R&D tắt → 409 |
| **G6** Báo cáo + xuất | API báo cáo, danh sách người, `.xlsx` | Tab Báo cáo OW-51 / MG-17 (C1–C6, bấm để xem người), in PDF; skill dataviz + validator | Số liệu khớp dữ liệu mẫu, phạm vi manager, file Excel mở được (đọc lại bằng OpenXml), có ngày xuất / bộ lọc |
| **G7** Loại bài đề xuất | Chỉ phần được duyệt (§18), schema v3.20 nếu cần | | |

G2 và G3 đã làm chung theo thiết kế khối ở §20; những chỗ khác với bảng trên ghi ở §20.6. G4–G6: §21, khác biệt ở §21.7.

**Bước 3 (tài liệu):** một đoạn mô tả trong CLAUDE.md (theo cách các tính năng khác đang viết), `docs/BE1_API_GUIDE.md`, và cập nhật spec này theo những gì đã làm.

## 18. Đề xuất thêm (G7, chỉ làm phần được duyệt)

| Loại | Thiết kế gọn | Schema |
|---|---|---|
| **Sản phẩm công việc thật** (`WORK_PRODUCT`) | File (≤ 5 file, ≤ 50 MB mỗi file, qua `file_objects`) hoặc link http(s), kèm 2 ô bắt buộc: "Đã áp dụng vào việc gì", "Kết quả ra sao". Chấm theo rubric; AI gợi ý chỉ từ 2 ô chữ. | + kind; `task_submission_files.section_id`; `task_section_responses.answer_url`, `applied_to`, `outcome` |
| **Tình huống thực tế** (`SCENARIO`) | Một tình huống + câu chọn cách xử lý (chấm máy) + ô giải thích (chấm rubric, AI gợi ý) | + kind; dùng câu hỏi + `answer_html` |
| **Quan sát của quản lý** (`OBSERVATION`) | Danh sách hành vi + thang (Chưa thấy / Đôi khi / Thường xuyên), quản lý chấm sau `observe_days` ngày; nhân viên không nộp gì, bài tự sang "đã nộp" khi đủ ngày. Người quan sát phải là trưởng phòng, không được là R&D / mentor. | + kind; `settings.observeDays`; điểm theo mục rubric |
| **Tự đánh giá trước / sau** (`SELF_RATING`) | Nhân viên tự chấm mức tự tin 1–5 cho mỗi tiêu chí ở đầu và cuối bài; báo cáo thêm biểu đồ "tự chấm và người chấm" | + kind; `task_self_ratings (submission_id, competency_id, phase, rating)` |
| **Đợt tự động "sau N ngày học xong"** | Đợt có `auto_after_days` (7–90). Ai hoàn thành khóa trong khung của đợt thì được tự thêm vào nhiệm vụ của bộ phận sau N ngày, dùng bài, người chấm và hạn mặc định (hạn = ngày thêm + `auto_due_days`); trưởng phòng được báo. Cần đã có bài và người chấm mặc định, nếu không thì vào "Cần xử lý". | + `post_assessment_campaigns.auto_after_days`, `auto_due_days` |

## 19. Quyết định còn mở

Mỗi câu có phương án tôi đề xuất (**ĐX**). Anh/chị chỉ cần trả lời "theo ĐX" hoặc chọn phương án khác cho từng số.

**Đã chốt (2026-12-08)**

| # | Quyết định |
|---|---|
| Q1 | Bỏ qua hai file hướng dẫn thiết kế. Dùng CLAUDE.md + `frontend/DEVELOPER_GUIDE.md` + skill dataviz; vẫn kiểm Playwright desktop / mobile × sáng / tối. |
| Q2 | Không cần học xong tất cả: đủ điều kiện khi đã hoàn thành **ít nhất một** khóa của đợt. |
| Q3 | Vẫn tính: lượt học có `completed_at` ở bất kỳ phiên bản nào của mã khóa, kể cả lượt bị hủy sau đó. |
| Q4 | Mức độ và nội dung đề bài do doanh nghiệp quyết định: không ràng buộc tiêu chí với bậc / lĩnh vực của khóa (R3); người chấm chốt mức của lĩnh vực (§9). |
| Q5 | Không tự hạ mức. Báo cáo có biểu đồ so sánh cụ thể (C6); hành động thế nào do doanh nghiệp. |
| Q7 | Schema theo từng giai đoạn (§7): G1 = v3.19. |
| Q8 | Theo Q4: mức cần đạt không bị giới hạn bởi bậc của khóa. |
| Q22 | Tạm thời không: AI không gợi ý điểm cho video. |

**Chốt theo ĐX (2026-12-09):** Q6 (khóa khi dùng thử như các màn đang khóa; server 403 `TrialLockedMessage`), Q25 (owner không là người được đánh giá), và toàn bộ Q9–Q18 ở bảng dưới.

**Trước G2–G3 — đã chốt theo ĐX (2026-12-09)**

| # | Câu hỏi | ĐX |
|---|---|---|
| Q9 | Có "yêu cầu làm lại" sau khi chấm không? | Không. Mỗi bài nộp một lần; trưởng phòng chỉ mở lại hạn cho người chưa nộp |
| Q10 | Trưởng phòng đổi giữa đợt thì sao? | Nhiệm vụ theo trưởng phòng hiện tại. Bài chưa chấm xong mà người chấm là trưởng phòng cũ thì tự chuyển cho trưởng phòng mới |
| Q11 | Nhân viên đổi bộ phận giữa đợt thì sao? | Bài chưa công bố chuyển sang nhiệm vụ của bộ phận mới nếu bộ phận đó tham gia đợt; nếu không, owner tiếp quản. Trưởng phòng cũ không còn thấy (đúng `EmployeeScope`) |
| Q12 | Video không giám sát: cho chọn cửa sổ / thẻ, được ghi lại trước khi nộp, dài 10 phút (1–30)? | Đồng ý cả ba |
| Q13 | Ai được làm người chấm? | Trưởng phòng (mặc định), owner, R&D đã nhận yêu cầu chấm, mentor được phân công. Không chọn trưởng phòng khác |
| Q14 | R&D chấm: phải qua yêu cầu không? | Phải. Trưởng phòng gửi "Mời R&D chấm", một tài khoản R&D nhận, rồi trưởng phòng chọn người nào R&D chấm |
| Q15 | Có tự nhắc hạn (2 ngày trước hạn giao / nộp / chấm) không? | Có, làm ở G3 |
| Q16 | Trên EM-01, bài đánh giá đứng ở đâu trong "Việc tiếp theo"? | Đứng đầu khi chưa nộp. Khóa học tiếp theo lùi xuống |
| Q17 | Bài có giới hạn thời gian làm (phút) như bài thi không? | Không. Chỉ có hạn nộp; video có giới hạn độ dài |
| Q18 | Hạn tính đến lúc nào? | 23:59 giờ Việt Nam của ngày chọn; ngày bắt đầu từ 00:00 |

**Cần chốt trước G4–G5**

| # | Câu hỏi | ĐX |
|---|---|---|
| Q19 | Ô "Tính là minh chứng năng lực" có tích sẵn khi kết luận Đạt không? | Tích sẵn, người chấm bỏ được. Với bài R&D / mentor chấm, người duyệt xác nhận lại khi duyệt |
| Q20 | Công bố theo từng bộ phận, từng người hay cả đợt? Người không nộp được ghi thế nào? | Theo từng nhiệm vụ (bộ phận), một lần. Người không nộp → "Không nộp" (EXPIRED): không vào phân bố điểm, có trong "Cần hỗ trợ" |
| Q21 | Có sửa kết quả sau khi công bố không? | Chưa làm trong G4. Nếu cần: owner mở lại phiếu chấm với lý do ≥ 10 ký tự, ghi audit, minh chứng cũ bị thay |
| Q23 | Tự luận có thể chứa tên người / công ty. Lọc thế nào trước khi gửi AI? | Server thay họ tên, email, mã nhân viên của người làm bài bằng `[Người làm bài]`; không gửi tên doanh nghiệp, bộ phận, vị trí |
| Q24 | Sau công bố, nhân viên xem được gì? | Điểm từng phần, nhận xét, mức từng năng lực, kết luận. **Không** hiện đáp án đúng của trắc nghiệm (để dùng lại bài) |
| Q25 | Owner có là người được đánh giá không? | Không |
| Q26 | Mentor còn xem lại bài sau khi xong yêu cầu không? Platform Admin thấy gì? | Mentor còn xem (không sửa) đến khi đợt đóng. Admin chỉ thấy thông tin của yêu cầu, không thấy dữ liệu nhân viên |
| Q27 | Đợt có bài mẫu: trưởng phòng được sửa không? | Được sao chép rồi sửa, trừ khi owner bật "Bắt buộc dùng bài mẫu" (R14) |

**Q28 (G7):** chọn những loại ở §18 sẽ làm (có thể không chọn loại nào).

## 20. Đã làm ở G2 + G3 (2026-12-18)

Khi bắt đầu G2, yêu cầu được mở rộng: ngoài trắc nghiệm và tự luận, doanh nghiệp cần bài nộp file Word / PDF, video thuyết trình của từng người, tình huống qua audio và tình huống qua video, ghép thành bài theo **khối**. Soạn + giao (G2) và làm + nộp (G3) làm chung trên nhánh `feature/DT-post-learning-assessment-g2`, schema v3.20 (`docs/database/DigiTalent_AI_Canonical_v3_20.sql`, migration `AddPostAssessmentPapers`).

### 20.1 Bài = các khối

Một bài có 1–20 khối, kéo lên / xuống được; bỏ một khối thì khối đó thành ARCHIVED và có "Hoàn tác".

| Khối (`practical_task_sections.kind`) | Người soạn đưa vào | Nhân viên trả lời | Chấm |
|---|---|---|---|
| Trắc nghiệm `MULTIPLE_CHOICE` | Câu tự soạn, hoặc chép từ câu ôn tập của các khóa trong đợt (không lấy câu thi cuối khóa; trưởng phòng chưa học xong khóa thì không thấy đáp án). 2–6 phương án, một đáp án đúng. Mỗi câu có điểm và đo một tiêu chí của đợt | Chọn đáp án, phải trả lời hết | Máy chấm khi nộp (`auto_points`) |
| Tự luận `ESSAY` | Đề | Chữ, ≤ 20 000 ký tự | Người chấm, theo bảng điểm |
| Nộp file `FILE_UPLOAD` | Đề, loại file nhận (Word, PDF, Excel, PowerPoint, ảnh), số file 1–5 (mặc định 3), file mẫu nếu muốn | File, ≤ 50 MB mỗi file | Người chấm |
| Video thuyết trình `VIDEO_PRESENTATION` | Đề, quay camera / màn hình / cả hai, dài 1–30 phút (mặc định 5), có cho tải video sẵn có lên không | Quay ngay trong trang, được quay lại trước khi nộp; hoặc tải video lên (≤ 500 MB) | Người chấm |
| Tình huống audio `AUDIO_SCENARIO` | Đề + audio bắt buộc (tải lên hoặc ghi âm ngay trong trang, ≤ 50 MB) | Chữ hoặc giọng nói (mặc định 3 phút) | Người chấm |
| Tình huống video `VIDEO_SCENARIO` | Đề + video bắt buộc (≤ 500 MB) | Chữ, giọng nói hoặc video quay bằng camera | Người chấm |

- Khối do người chấm có **bảng điểm** (`practical_task_rubric_items`): mỗi mục có tên, mô tả "thế nào là đủ điểm", điểm tối đa và một tiêu chí của đợt.
- **Bài đủ để giao** khi: có ít nhất một khối; khối nào cũng có đề; trắc nghiệm có câu; tình huống có audio / video; khối do người chấm có bảng điểm; mọi tiêu chí của đợt được ít nhất một câu hoặc một mục đo. Thiếu gì thì trang soạn liệt kê và bấm vào là tới chỗ sửa (`PaperChecker`: `NO_SECTION`, `PROMPT_MISSING`, `QUESTION_MISSING`, `QUESTION_INVALID`, `MATERIAL_MISSING`, `RUBRIC_MISSING`, `RUBRIC_INVALID`, `CRITERION_NOT_COVERED`).
- **Bắt đầu nhanh** (`paper/sources`): 5 bài mẫu — Sản phẩm công việc thật, Thuyết trình bằng video, Xử lý cuộc gọi của khách hàng, Tình huống qua video, Kiến thức và thực hành — sao chép 30 bài gần nhất của doanh nghiệp, hoặc bài trống. Đã có bài thì phải xác nhận thay (`PAPER_EXISTS`, `replace`).
- "Xem như nhân viên" hiện bài đúng như nhân viên sẽ thấy, không lưu gì.

### 20.2 Giao bài, mở lại, thu hồi

- MG-17 / OW-52 có 4 bước: Người làm bài → Soạn bài → Giao bài → Theo dõi.
- Giao: chọn người đủ điều kiện + một hạn nộp (từ hôm nay đến hạn nộp của đợt, `TASK_DUE_OUTSIDE_CAMPAIGN`). Chỉ giao trước hạn giao bài của đợt (`ASSIGN_WINDOW_CLOSED`) và khi bài đủ (`PAPER_INCOMPLETE`).
- Không tự giao cho mình (`SELF_ASSESSMENT`). Mỗi người một bài chưa hủy trong một đợt (`DUPLICATE_ASSIGNMENT`). Người không thuộc bộ phận, chưa học xong khóa hay tài khoản bị khóa thì bị từ chối (`EMPLOYEE_NOT_IN_DEPARTMENT`, `COURSE_NOT_COMPLETED`).
- Giao xong thì bài khóa (`locked_at`, sửa → `PAPER_LOCKED`). Thu hồi hết thì bài mở lại để sửa.
- Mở lại hạn cho một người chưa nộp: lý do ≥ 10 ký tự, hạn mới sau hạn cũ và không quá hạn chấm (`REOPEN_INVALID`).
- Thu hồi bài của một người: lý do ≥ 10 ký tự. Bài đã nộp thì không mở lại hay thu hồi được (`ALREADY_SUBMITTED`).
- Đợt hủy thì mọi bài thành CANCELLED với lý do của đợt.
- Thông báo:
  - nhân viên: `POST_ASSESSMENT_ASSIGNED`, `_REOPENED`, `_ASSIGNMENT_CANCELLED`;
  - người giao, khi có bài nộp: `_SUBMITTED`;
  - `_DUE_SOON` 2 ngày trước hạn (Q15), gửi cho nhân viên chưa nộp và cho người chưa giao bài, mỗi hạn một lần (`PostAssessmentReminders`).

### 20.3 Nhân viên làm bài (EM-17, EM-18)

- Menu "Bài đánh giá" cho nhân viên và trưởng phòng (trưởng phòng là người được đánh giá trong nhiệm vụ "Các trưởng phòng").
- EM-17 chia nhóm Cần làm / Đã nộp. Bài đã thu hồi không còn trong danh sách; mở từ thông báo thì thấy lý do thu hồi. Bài cần làm còn hạn hiện ở đầu EM-01 (`MyAssessmentStrip`, Q16).
- Đề chỉ hiện sau khi bấm "Bắt đầu làm" (IN_PROGRESS); trước đó là trang giới thiệu (số khối, thiết bị cần có, hạn).
- Chữ và lựa chọn được giữ thành bản nháp trên máy (localStorage `dt-assessment-draft:{phiên bản}:{user}:{assignment}`) và xóa khi nộp. File và bản ghi được lưu lên server ngay.
- Bản ghi quay trong trang được tải lên từng mẩu trong lúc quay. Mẩu phải theo thứ tự (`CHUNK_OUT_OF_ORDER`). "Kết thúc" kiểm tra đủ mẩu và độ dài (`RECORDING_NOT_FINISHED`, `RECORDING_TOO_LONG`). Mỗi lần quay lại thì tăng `take_no`.
- Nguồn ghi phải đúng đề (`RECORDING_TRACKS_INVALID`) và trình duyệt phải hỗ trợ định dạng (`RECORDING_TYPE_INVALID`).
- File được kiểm cả đuôi lẫn nội dung (`FILE_TYPE_NOT_ALLOWED`, `FILE_CONTENT_MISMATCH`, `FILE_TOO_LARGE`, `TOO_MANY_FILES`).
- Nộp một lần (Q9). Không nộp được khi:
  - còn khối chưa trả lời (`ANSWER_MISSING`, `FILE_REQUIRED`, `RECORDING_REQUIRED`); trang liệt kê các khối thiếu;
  - đã quá hạn (`SUBMISSION_CLOSED`);
  - đợt không còn chạy (`CAMPAIGN_NOT_OPEN`).

### 20.4 Xem bài nộp (SHR-09)

- Người giao bài (trưởng phòng, hoặc owner với nhiệm vụ đã tiếp quản / "Các trưởng phòng") xem bài nộp của từng người, có nút sang người trước / sau. Không ai xem bài của chính mình ở đây.
- Trang hiện:
  - chữ của từng khối;
  - trắc nghiệm: đúng / sai từng câu và điểm máy chấm;
  - file để tải về;
  - audio và video để nghe, xem;
  - bảng điểm của từng khối.
- File được mở bằng link có chữ ký HMAC và hạn dùng (`GET /post-assessments/files/{id}/content`, không cần token, như link bản ghi của bài thi).
- Chấm điểm và công bố chưa có (G4); trang ghi "Chấm điểm sẽ mở trong bản cập nhật tới."

### 20.5 Gỡ module nhiệm vụ cũ

- Backend: bỏ `TasksController`, `MyTasksController`, `ReviewQueueController`, `SubmissionsController` và các use case của chúng.
- Frontend: bỏ các trang MG-08..MG-12 / OW cũ, `task.service.ts`, `use-tasks.ts`, mock `handlers/tasks`.
- `practical_task_templates.kind` tách đề thi cuối khóa (`COURSE_FINAL`), bài của đợt (`POST_ASSESSMENT`) và dữ liệu cũ (`PRACTICAL`). Các chỗ đọc nhiệm vụ cũ còn lại (thành tích, chatbot) lọc theo `kind`.
- Đã chạy migration trên bản sao dữ liệu dev: 360 đề cuối khóa → `COURSE_FINAL`, 108 dòng còn lại → `PRACTICAL`; `task_assignments` cũ giữ nguyên trạng thái.

### 20.6 Khác với thiết kế ở §7, §12, §13, §17

| Thiết kế | Đã làm | Lý do |
|---|---|---|
| Câu tự soạn vào `question_banks` / `questions`, câu của khóa được tham chiếu | Bảng riêng `practical_task_questions` (phương án trong jsonb); câu của khóa được **chép** vào | Bài đã giao không đổi khi khóa học đổi phiên bản; không trộn câu của doanh nghiệp vào ngân hàng câu của khóa |
| Video qua `proctoring_sessions` (`TASK_VIDEO`, `monitored`) | Bản ghi nằm trong `task_answer_files` (FILE / CAMERA / SCREEN / AUDIO), không giám sát | Đây là bài làm, không phải bài thi; không cần nhật ký giám sát (Q12, Q22). Báo cáo hành vi cho video có giám sát để lại sau |
| Quyền mới cho bài, giao, làm bài | Dùng quyền có sẵn: `post_assessment.task.manage` (soạn, giao, xem bài nộp), `task.read` / `task.submit` (nhân viên) | Không cần quyền mới |
| Đề bài dạng HTML (QuizEditor, RichText) | Chữ thường | Đề ngắn; nhân viên đọc ở mọi thiết bị; không cần lọc HTML |
| Thư viện bài SHR-07, `in_library`, bài mẫu của đợt (`sample_template_id`, R14) | Chưa làm. Thay bằng "Sao chép bài cũ" (30 bài gần nhất) và 5 bài mẫu dựng sẵn | Đủ cho việc dùng lại bài; thư viện để lại khi cần |
| Trang soạn theo id bài | Theo id nhiệm vụ: `/enterprise/assessment-papers/:taskId` | Mỗi nhiệm vụ một bài đang dùng |
| Người chấm, R&D chấm, `plan`, `skip` | Chưa làm | Thuộc G4 / G5 |
| AI gợi ý soạn bài (stream) | Chưa làm | Làm sau, theo cách của trợ lý soạn khóa học |
| Trắc nghiệm được bỏ trống | Phải trả lời hết mới nộp | Tránh nộp nhầm khi chưa làm xong |
| Q11 (nhân viên đổi bộ phận giữa đợt) | Chưa tự chuyển bài; trưởng phòng thu hồi với lý do | Làm cùng G4 |
| Đóng nhiệm vụ, `EXPIRED`, `GRADED` | Chưa làm | Thuộc G4 (công bố) |

### 20.7 Kiểm thử

- Backend:
  - `PostAssessmentPaperTests` (InMemory) và `PostAssessmentPaperPersistenceTests` (PostgreSQL: CHECK, unique, migration);
  - `dotnet test --filter PostAssessment` 62/62; cả bộ 1301 đạt, 1 bỏ qua.
- Frontend:
  - `paper-lib.test.ts` (quy tắc của bài, bản nháp, hạn);
  - `assessment-papers-api.test.ts` (mock server: mã lỗi soạn, giao, mở lại, thu hồi, làm bài, ghi hình, nộp, phạm vi);
  - `paper-pages.test.tsx` (soạn từ mẫu, xem thử, giao, bài thiếu, nhân viên tải file và nộp, giữ nháp, bài bị thu hồi);
  - cả bộ 238 file / 1727 test đạt.
- Trình duyệt (Playwright, backend thật, camera / micro giả), desktop 1440 sáng và mobile 390 tối:
  - owner mở đợt;
  - trưởng phòng soạn từ mẫu video, thêm khối audio, xem thử, giao 2 người;
  - nhân viên quay video, tải PDF, nộp;
  - trưởng phòng xem bài nộp.

## 21. Đã làm ở G4–G6 (2026-12-19)

Chấm + công bố (G4) và nhờ R&D / mentor (G5) dùng chung schema v3.21 (`docs/database/DigiTalent_AI_Canonical_v3_21.sql`, migration `AddPostAssessmentGrading`). Báo cáo (G6) không đổi schema. API: `docs/BE1_API_GUIDE.md` §7.

### 21.1 Schema v3.21

| Bảng | Thay đổi |
|---|---|
| `task_evaluations` (phiếu chấm) | `status` DRAFT / AWAITING_APPROVAL / FINAL (dòng cũ là FINAL); `verdict` được trống khi còn nháp; `approved_by_user_id` + `approved_at`, `return_note`, `published_at` |
| `task_rubric_scores` (mới) | Điểm người chấm cho từng mục của bảng điểm, kèm điểm AI gợi ý để đối chiếu |
| `task_evaluation_domains` (mới) | Mức người chấm chốt cho từng lĩnh vực của đợt (mốc "sau đánh giá", §9) |
| `competency_evaluation_results` | `achieved_level` 0..3 (0 = chưa đạt Cơ bản) |
| `task_section_responses` | `ai_review` (jsonb), `ai_model`, `ai_reviewed_at`, `ai_input_hash` |
| `task_assignments` | Trạng thái thêm GRADED (đã chấm, chưa công bố) và EXPIRED (không nộp); `published_at` |
| `post_assessment_manager_tasks` | `published_at` + `published_by_user_id`; SKIPPED phải có lý do |
| `post_assessment_support_requests` (mới) | Nhờ R&D hoặc mentor soạn bài và / hoặc chấm bài của **một** nhiệm vụ; mỗi nhiệm vụ một yêu cầu chưa xong cho mỗi bên |

### 21.2 Chấm bài

- Hàng đợi chấm (`GET grading/queue`) chia 6 nhóm: Cần chấm, Cần duyệt, Đang nhờ chấm, Chờ duyệt, Đã chấm, Đã công bố. Điểm và kết luận của phiếu còn nháp không hiện trong hàng đợi.
- Ai mở được một bài:
  - người phụ trách nhiệm vụ;
  - owner (xem mọi bài của công ty);
  - R&D / mentor được chọn chấm bài đó, và vẫn xem lại được tới khi đợt đóng (Q26).
  - Người khác → 404; bài của chính mình → 403.
- Người chấm ghi:
  - điểm từng mục của bảng điểm (trắc nghiệm đã có điểm máy chấm);
  - mức đạt từng tiêu chí;
  - mức chốt từng lĩnh vực;
  - kết luận Đạt / Chưa đạt, "Tính là minh chứng năng lực", nhận xét chung.
- Gợi ý (`GradingMath`), người chấm sửa được:
  - điểm tổng (%) = (điểm máy chấm + điểm người chấm) / tổng điểm bài;
  - mức tiêu chí = mức cần đạt nếu % của tiêu chí ≥ ngưỡng đạt, ngược lại thấp hơn một mức;
  - mức lĩnh vực = mức thấp nhất của các tiêu chí trong lĩnh vực.
- Lưu nháp bất cứ lúc nào. Phiếu có `revision`: lưu từ một trang cũ → `EVALUATION_CHANGED`.
- Hoàn tất bị chặn khi:
  - còn mục chưa có điểm, tiêu chí hay lĩnh vực chưa có mức (`EVALUATION_INCOMPLETE`, câu báo lỗi đếm từng loại);
  - điểm vượt điểm tối đa, mức ngoài 0..mức tối đa (`SCORE_OUT_OF_RANGE`, `LEVEL_OUT_OF_RANGE`);
  - mục, tiêu chí, lĩnh vực không thuộc bài / đợt (`EVALUATION_ITEM_INVALID`);
  - kết luận Đạt khi điểm tổng dưới ngưỡng (`VERDICT_BELOW_PASS`), hoặc tính minh chứng khi không Đạt (`EVIDENCE_REQUIRES_PASS`).
- **AI gợi ý điểm** cho khối trả lời bằng chữ có bảng điểm (khối khác → `AI_NOT_APPLICABLE`):
  - gửi Gemini đề, bảng điểm, mức cần đạt và câu trả lời; tên, email, mã nhân viên trong câu trả lời thay bằng `[Người làm bài]` (Q23);
  - chỉ giữ điểm của các mục đã gửi, trong khoảng 0..tối đa; không còn mục nào → `AI_UNAVAILABLE`; không có key → `AI_NOT_CONFIGURED`;
  - lưu trong `task_section_responses`, dùng lại khi đề, bảng điểm và câu trả lời không đổi;
  - không bao giờ điền điểm thay người chấm. Video, audio không gửi AI (Q22).

### 21.3 Người chấm và duyệt

- Người phụ trách nhiệm vụ chấm mặc định. Họ có thể giao một số bài, hoặc mọi bài còn phải chấm, cho R&D / mentor đang nhận **chấm bài** của nhiệm vụ (`PUT tasks/{taskId}/reviewer`), và lấy lại về mình.
- Bài đã chấm xong hay đang chờ duyệt thì không đổi người chấm (`REVIEWER_LOCKED`). Không ai chấm bài của chính mình (`SELF_REVIEW`).
- Người phụ trách hoàn tất → phiếu FINAL, bài GRADED.
- R&D / mentor hoàn tất → phiếu AWAITING_APPROVAL, người phụ trách nhận `POST_ASSESSMENT_APPROVAL_NEEDED` và:
  - **duyệt**: phiếu FINAL, bài GRADED; người duyệt xác nhận lại "Tính là minh chứng" (Q19) và đứng tên kết quả;
  - **trả lại** với ghi chú: phiếu về nháp, người chấm nhận `POST_ASSESSMENT_RETURNED`.
- Người mở được bài nhưng không phải người chấm thì không lưu được (`NOT_THE_GRADER`).

### 21.4 Công bố và đóng đợt

- Công bố một lần cho cả nhiệm vụ (Q20). Chặn khi còn bài đã nộp chưa chấm xong, còn phiếu chờ duyệt, hoặc còn người chưa nộp mà vẫn trong hạn, kể cả hạn mở lại (`RESULTS_NOT_READY`, câu báo lỗi kể từng chỗ). Không có bài nào → `NOTHING_TO_PUBLISH`.
- Khi công bố:
  - bài chưa nộp → EXPIRED ("Không nộp");
  - bài GRADED → PASSED / FAILED theo kết luận;
  - bài Đạt có tích minh chứng: mỗi tiêu chí đạt thành minh chứng `PRACTICAL_TASK` ở mức min(mức tiêu chí, mức lĩnh vực). Hồ sơ năng lực chỉ được nâng, không bao giờ hạ. Minh chứng cũ của năng lực đó được thay (SUPERSEDED). Audit `COMPETENCY_LEVEL_CONFIRMED`;
  - nhân viên nhận `POST_ASSESSMENT_PUBLISHED`.
- Nhân viên chỉ thấy kết quả sau khi công bố (Q24): điểm tổng, điểm từng khối và từng mục, nhận xét, mức từng tiêu chí, kết luận, mức được xác nhận. Không có đáp án đúng của trắc nghiệm. Trước đó bài GRADED hiện như "Đã nộp".
- Sau khi công bố không sửa phiếu được (`RESULTS_PUBLISHED`). Chấm lại sau công bố (Q21) chưa làm.
- **Không giao bài** (`skip`): nhiệm vụ OPEN chưa giao cho ai, lý do 10–500 ký tự → SKIPPED.
- Đợt tự đóng khi mọi nhiệm vụ đã công bố, bỏ qua hoặc hủy; job theo giờ (`PostAssessmentScheduler.CloseFinishedAsync`) cũng đóng các đợt như vậy.
- Hủy đợt cũng hủy bài đã nộp chưa công bố và các yêu cầu hỗ trợ chưa xong.

### 21.5 Nhờ R&D / mentor (G5)

- Người phụ trách nhiệm vụ gửi yêu cầu cho **R&D của doanh nghiệp** (chỉ khi R&D đang phụ trách, `RND_NOT_AVAILABLE`) hoặc **mentor DigiTalent**: nhờ soạn bài, nhờ chấm, hoặc cả hai, kèm lời nhắn 10–2000 ký tự.
- Nhờ soạn khi bài đã giao → `PAPER_LOCKED`. Mỗi nhiệm vụ một yêu cầu chưa xong cho mỗi bên (`SUPPORT_REQUEST_OPEN`).
- Đường đi:

| Bên | Đường đi |
|---|---|
| R&D | OPEN → R&D nhận (IN_PROGRESS) → xong (DONE). R&D có thể từ chối từ OPEN, hoặc trả lại (về OPEN) |
| Mentor | OPEN → Platform Admin phân công (ASSIGNED, PA-20) → mentor nhận (IN_PROGRESS) → xong. Mentor trả lại được (về OPEN); Platform Admin từ chối được từ OPEN / ASSIGNED |

- "Xong" chỉ khi việc đã xong thật: nhờ soạn → bài có và không còn lỗi (`PAPER_MISSING`, `PAPER_INCOMPLETE`); nhờ chấm → không còn bài phải chấm hay phiếu chờ (`SUPPORT_WORK_PENDING`).
- Từ chối, trả lại phải có lý do (`REASON_REQUIRED`). Người gửi hủy được khi yêu cầu chưa xong.
- R&D / mentor chỉ vào được bài và bàn chấm của nhiệm vụ mình đang nhận; việc khác → 404. Một yêu cầu đã có người nhận thì người khác không nhận được (`SUPPORT_REQUEST_TAKEN`).
- PA-20 chỉ thấy thông tin của yêu cầu và số yêu cầu đang mở của mỗi mentor, không thấy dữ liệu nhân viên (Q26).
- Thông báo `_SUPPORT_REQUESTED` (R&D / Platform Admin), `_SUPPORT_ASSIGNED` (mentor), `_SUPPORT_UPDATED` (người gửi).

### 21.6 Báo cáo và xuất Excel (G6)

- `GET campaigns/{id}/report` trả một lần đủ dữ liệu cho C1–C6 (§14) và danh sách bài (`people`).
- Phạm vi: owner xem cả công ty, trưởng phòng xem các nhiệm vụ mình phụ trách. Đợt nháp, hay đợt không có nhiệm vụ của mình → 404.
- Bộ lọc bộ phận, vị trí, lĩnh vực. Mặc định chỉ tính bài đã công bố; `includeUnpublished` tính cả phiếu FINAL chưa công bố.
- "Cần hỗ trợ" (C5): Chưa đạt, có tiêu chí dưới mức, không nộp, quá hạn; xếp theo số tiêu chí thiếu rồi điểm.
- `report.xlsx`, cùng bộ lọc:
  - 5 sheet như §15;
  - tên file có giờ Việt Nam;
  - dòng tiêu đề cố định, có bộ lọc;
  - ô bắt đầu bằng `= + - @` được thêm `'`;
  - không có email, số điện thoại.
- Biểu đồ không có dữ liệu thì để trống, không vẽ số giả.

### 21.7 Khác với thiết kế

| Thiết kế | Đã làm | Lý do |
|---|---|---|
| Mỗi giai đoạn một schema | v3.21 chung cho G4 và G5 | Phiếu chấm, người chấm R&D / mentor và yêu cầu hỗ trợ dùng chung các bảng |
| Yêu cầu hỗ trợ cho đợt hoặc nhiệm vụ | Luôn gắn với **một** nhiệm vụ | Phạm vi của R&D / mentor rõ ràng: đúng một bộ phận, một bài |
| `PUT tasks/{taskId}/plan {dueAt, reviewDueAt, defaultReviewerUserId}`, người chấm theo từng bài khi giao, `PUT …/assignments/{aid}/reviewer {userId}` (§13) | Không có `plan` (hạn chấm = hạn chấm của đợt, người chấm mặc định = người phụ trách). Chọn người chấm sau khi giao: `PUT tasks/{taskId}/reviewer {reviewerUserId, assignmentIds}`, danh sách rỗng = mọi bài còn phải chấm | Thường giao cả nhiệm vụ cho một người; vẫn chọn được từng bài |
| `final_approver_user_id` trên bài (§7) | Không thêm cột; người duyệt = người phụ trách nhiệm vụ lúc duyệt, ghi ở `task_evaluations.approved_by_user_id` | Người duyệt luôn là người phụ trách |
| Hàng đợi `GET queue?status` | `GET grading/queue?bucket=&taskId=`, 6 nhóm kèm số đếm | Một màn cho cả chấm lẫn duyệt |
| R19: không phải người chấm / người duyệt → 404 | Ngoài phạm vi → 404; mở được bài nhưng không phải người chấm → 409 `NOT_THE_GRADER` | Người phụ trách cần đọc bài đang nhờ người khác chấm |
| Duyệt, trả lại cần `post_assessment.task.manage` (§13) | Dùng `post_assessment.grade`; server chỉ cho người phụ trách nhiệm vụ, người khác → 404 | Mọi việc trên bàn chấm dùng một quyền |
| SKIPPED khi không còn ai đủ điều kiện, hoặc trưởng phòng xác nhận "không giao" (§6) | Chỉ khi người phụ trách bấm, từ OPEN, chưa giao bài cho ai (`TASK_HAS_ASSIGNMENTS`); không tự bỏ qua | Người đủ điều kiện tính lúc đọc nên có thể thay đổi; bài đã giao thì thu hồi trước, có lý do từng người |
| Mentor trả lại yêu cầu từ ASSIGNED (§6) | R&D / mentor trả lại được từ ASSIGNED và IN_PROGRESS | Người nhận bận giữa chừng thì trả để người khác nhận |
| `complete {templateId?, note}`, `decline {reason}` (§13) | `complete {note}`, `decline {note}`; bài là bài của nhiệm vụ | Mỗi nhiệm vụ một bài đang dùng (§20.6) |
| Mentor chỉ thấy bài mà họ là người chấm (§3) | Đúng vậy, nhưng trên bàn chấm mentor thấy cả họ tên, mã, bộ phận, vị trí của người làm bài, như người phụ trách | Bàn chấm dùng chung; các thông tin này không gửi cho AI |
| Thư viện bài SHR-07, `PostAssessmentPapersController` | Chưa làm; bài vẫn nằm dưới nhiệm vụ | Như §20.6 |
| `GET report/people` để xem người sau một biểu đồ | FE lọc `people` của báo cáo | Một đợt có ít bài; một lần tải đủ cho mọi biểu đồ |
| Xuất cần `report.read` + `report.export` (§13) | Chỉ cần `post_assessment.report.read`; chưa ghi audit khi xuất (hằng `POST_ASSESSMENT_REPORT_EXPORTED` có, chưa gọi) | Xuất cùng dữ liệu người đó đã xem được |
| C5, G4: báo cáo hành vi cho video có giám sát | Không có | Bài video không giám sát (§20.6) |
| Lọc lĩnh vực áp cho mọi biểu đồ | Chỉ thu hẹp tiêu chí (C4) và lĩnh vực (C2, C6) | Tiến độ, điểm tổng là của cả bài, không chia theo lĩnh vực |
| `_DUE_SOON` cho người chấm trước hạn chấm (§16) | Chỉ nhắc hạn giao và hạn nộp | Hàng đợi chấm đã đánh dấu bài quá hạn chấm (`reviewOverdue`) |
| Q11 (đổi bộ phận giữa đợt) | Chưa làm; trưởng phòng thu hồi bài với lý do | Để sau |
| `IAssessmentReportWorkbookWriter` viết riêng báo cáo này | Writer nhận danh sách `WorkbookSheet` (tên, tiêu đề, dòng); nội dung sheet dựng ở Application (`ReportWorkbook`) | Writer không biết nghiệp vụ, test đọc lại file dễ |
| Mock giống backend | Mock không có R&D, AI trả `AI_NOT_CONFIGURED`, không xuất Excel | Không giả kết quả AI hay file |

### 21.8 Kiểm thử

- Backend (InMemory, `PostAssessmentWorld`):
  - `PostAssessmentGradingTests` (10): bàn chấm, phiếu sai, ai được chấm, công bố nâng mức không hạ, chờ đủ bài, bỏ qua và đóng đợt, AI không nhận tên, hủy đợt;
  - `PostAssessmentSupportTests` (6): R&D soạn bài, phạm vi R&D, mentor chấm và người phụ trách duyệt, trả lại, từ chối / hủy, bài đã giao;
  - `PostAssessmentReportTests` (5): chỉ tính bài đã công bố, cần hỗ trợ, phạm vi trưởng phòng, file Excel đọc lại được;
  - `MentorAccessTests`, `ResearchAccessTests` cho các route mới;
  - `dotnet test --filter PostAssessment`: 66/66 phần InMemory đạt. Bộ PostgreSQL cần `DIGITALENT_TEST_POSTGRES_CONNECTION`. Chưa có test PostgreSQL riêng cho CHECK / unique của v3.21.
- Frontend (Vitest, `features/post-assessment/__tests__/`):
  - `grading-lib.test.ts` (10): gợi ý điểm và mức như `GradingMath`, điều kiện hoàn tất;
  - `report-lib.test.ts` (13): bước tiến độ, so sánh mức, nhóm điểm, người cần hỗ trợ, lọc người theo biểu đồ, giờ Việt Nam;
  - `report-pages.test.tsx` (3): tab Báo cáo của OW-51 (biểu đồ trống, "Gồm kết quả chưa công bố", lỗi Excel của bản demo) và MG-17, bản in không có nút;
  - cả bộ: 241 file, 1758 test đạt.
- Giao diện báo cáo đã xem bằng Playwright ở 1280 px và 390 px, sáng và tối, và bản in: không tràn ngang, mọi hàng của một biểu đồ cùng một thang.

## 22. Bỏ tiêu chí chấm (2026-12-19, schema v3.22)

Doanh nghiệp yêu cầu: bài đánh giá sau học là **việc giao sau khi nhân viên học xong**, để xem họ làm việc có tốt lên không. Không bắt doanh nghiệp đặt tiêu chí năng lực, ngưỡng đạt hay bảng điểm. Người chấm chỉ kết luận **Đạt / Chưa đạt** và viết **nhận xét**. Schema v3.22 (`docs/database/DigiTalent_AI_Canonical_v3_22.sql`, migration `RemovePostAssessmentCriteria`) thay các phần tương ứng của §7–§15 và §21.

### 22.1 Quyết định

| Câu hỏi | Quyết định |
|---|---|
| Kết quả có nâng mức năng lực? | **Không.** Công bố không tạo minh chứng, hồ sơ năng lực không đổi. Mức xác nhận chỉ đến từ bài cuối khóa |
| Trắc nghiệm còn không? | Còn, **chỉ để tham khảo**: hệ thống đếm số câu đúng, không có điểm, người chấm vẫn tự kết luận |
| AI giúp gì? | Gợi ý **Đạt / Chưa đạt + nhận xét nháp** cho cả bài khi có câu trả lời bằng chữ. Người chấm quyết định; AI không tự điền gì |

### 22.2 Schema v3.22

| Bảng | Thay đổi |
|---|---|
| `post_assessment_criteria` | Xoá |
| `post_assessment_campaigns` | Xoá `pass_percent` |
| `practical_task_rubric_items`, `task_rubric_scores`, `task_evaluation_domains` | Xoá |
| `practical_task_questions` | Xoá `competency_id`, `points` |
| `competency_evaluation_results` | Xoá `achieved_level` |
| `task_section_responses` | `auto_points` = số câu đúng, `max_points` = số câu (khối trắc nghiệm); xoá các cột AI |
| `task_submissions` | Thêm `ai_review`, `ai_model`, `ai_reviewed_at`, `ai_input_hash` (gợi ý cho cả bài) |
| `task_evaluations` | Bài đánh giá sau học: `overall_score` luôn NULL, `counts_as_evidence` luôn false; nhận xét bắt buộc khi hoàn tất (kiểm ở ứng dụng vì bài cuối khóa dùng chung bảng) |

Down của migration tạo lại các bảng và cột (rỗng), `pass_percent` = 70, `points` = 1; gợi ý AI theo cả bài mất.

### 22.3 Đợt đánh giá

- Mở đợt cần: mục tiêu, ít nhất một khóa, ít nhất một bộ phận (`CAMPAIGN_INCOMPLETE`). Không còn tiêu chí, không còn ngưỡng đạt.
- Đợt đã mở: không đổi khóa học, ngày "Học xong từ" hay ngày bắt đầu (`CAMPAIGN_FIELD_LOCKED`).
- Wizard: Thông tin → Khóa & đối tượng → **Thời gian** → Xem lại. `CriteriaEditor` đã xoá. Thẻ "Phạm vi" (OW-51, OW-52, MG-17) ghi "Cách chấm: Đạt / Chưa đạt kèm nhận xét".

### 22.4 Bài làm

- Bài chỉ gồm các khối (§20). Không có bảng điểm, điểm câu hỏi hay năng lực của câu hỏi.
- `PaperChecker` còn: `NO_SECTION`, `PROMPT_MISSING`, `MATERIAL_MISSING`, `QUESTION_MISSING`, `QUESTION_INVALID`. Bỏ `RUBRIC_*`, `CRITERION_NOT_COVERED`, `CRITERION_NOT_IN_CAMPAIGN`.
- Đề còn dòng mẫu trong ngoặc "(Viết …)" của bài có sẵn (ví dụ KNOWLEDGE_PRACTICE) → `PROMPT_MISSING` (`PaperBlocks.HasPlaceholder`, FE `hasPlaceholder`).
- Mặc định thời lượng ghi: video 5 phút, âm thanh 3 phút (FE `DEFAULT_MINUTES`, trước đây trình soạn để 2 phút cho âm thanh).
- Trình soạn: bên cạnh danh sách khối là "Mục tiêu của đợt" thay cho thẻ "tiêu chí đã có trong bài".

### 22.5 Chấm, duyệt, công bố

- Phiếu chấm = `verdict` (PASSED / FAILED) + `feedback`. Lưu nháp được để trống. Hoàn tất cần cả hai, nhận xét ≥ 10 ký tự có chữ (`EVALUATION_INCOMPLETE`), tối đa 4000; kết luận khác Đạt / Chưa đạt → `VERDICT_INVALID`.
- Bỏ `GradingMath`, `SCORE_OUT_OF_RANGE`, `LEVEL_OUT_OF_RANGE`, `EVALUATION_ITEM_INVALID`, `VERDICT_BELOW_PASS`, `EVIDENCE_REQUIRES_PASS`.
- Duyệt (R&D / mentor chấm): `approve {revision?}`, không còn "Tính là minh chứng".
- Người phụ trách sửa được phiếu FINAL tới khi công bố. Trang chấm ẩn "Lưu nháp" khi phiếu đã FINAL, vì lưu nháp sẽ đưa bài về "đang chấm".
- Công bố: bài chưa nộp → EXPIRED, bài GRADED → PASSED / FAILED, thông báo nhân viên. Không tạo minh chứng, không audit `COMPETENCY_LEVEL_CONFIRMED`.
- Nhân viên thấy sau công bố: kết luận, nhận xét, người chấm, ngày công bố, và mỗi khối trắc nghiệm "x/y câu đúng" (không có đáp án đúng).

### 22.6 AI gợi ý cả bài

- `POST grading/{assignmentId}/ai-review`, cùng quyền và phạm vi như bàn chấm.
- Gửi Gemini: mục tiêu đợt, tên khóa, tên bài, hướng dẫn, từng khối (đề, câu trả lời bằng chữ đã thay tên / email / mã bằng `[Người làm bài]`, số câu trắc nghiệm đúng, ghi chú cho file và bản ghi mà AI không đọc). Không gửi tên công ty, bộ phận, vị trí.
- Trả `{verdict, comment, reasons, model, reviewedAt}`, lưu ở `task_submissions`, dùng lại khi đề và câu trả lời không đổi.
- Không có câu trả lời bằng chữ → `AI_NOT_APPLICABLE`; không có key → `AI_NOT_CONFIGURED`; AI không trả được → `AI_UNAVAILABLE`.
- Trang chấm: nút "AI gợi ý kết quả", khung gợi ý ghi "Chỉ để tham khảo · bạn quyết định", nút "Dùng nhận xét này" chỉ chép nhận xét vào ô; kết luận người chấm tự chọn.

### 22.7 Báo cáo

- Còn: dòng số liệu (đủ điều kiện, đã giao, đã nộp, có kết quả, đạt, chưa đạt, không nộp, quá hạn), C1 "Tiến độ theo bộ phận", C5 "Người cần hỗ trợ" (Chưa đạt → Không nộp → Quá hạn, rồi theo tên), kèm nhận xét của người chấm.
- Bỏ: C2, C3, C4, C6, điểm trung bình, bộ lọc lĩnh vực (`categoryId`).
- Báo cáo trả thêm `objective`; mỗi người có `verdict`, `feedback`.
- `report.xlsx`: 4 sheet — Thông tin, Tiến độ bộ phận, Kết quả nhân viên, Cần hỗ trợ.

### 22.8 Sửa kèm

| Lỗi | Sửa |
|---|---|
| Test PostgreSQL chờ SUBMITTED sau khi hủy đợt | Đúng là CANCELLED (§21.4) |
| Tab Báo cáo tràn ngang: bảng `sr-only` không nhận độ rộng 1 px | Bọc bảng trong một khối `sr-only` |
| Dòng mẫu "(Viết …)" của bài có sẵn qua được kiểm tra | `PROMPT_MISSING` (§22.4) |
| Trình soạn để 2 phút cho khối âm thanh, server 3 phút | `DEFAULT_MINUTES` |
| "Lưu nháp" sau khi đã hoàn tất làm bài về "đang chấm" | Ẩn khi phiếu FINAL |

### 22.9 Kiểm thử

- Backend: `dotnet test --filter PostAssessment` 83/83, cả phần PostgreSQL.
- Frontend: test quy tắc (`grading-lib`, `report-lib`, `paper-lib`, `post-assessment-lib`), test trang (`post-assessment-pages`, `paper-pages`, `report-pages`) và test mock API (`post-assessments-api`, `assessment-papers-api`) viết lại theo §22.

Màn hình: xem CLAUDE.md

## 23. Đợt không chọn khóa học (2026-12-19, schema v3.23)

### 23.1 Lý do

Doanh nghiệp giao bài cho nhân viên **đã học xong khóa đào tạo của vị trí mình**, để xem sau khi học họ làm việc ra sao. Chọn khóa cho từng đợt là thừa: khóa cần học đã do vị trí quyết định (Khung năng lực số). Owner chỉ chọn bộ phận.

### 23.2 Schema v3.23

`docs/database/DigiTalent_AI_Canonical_v3_23.sql`, migration `20261219095352_RemovePostAssessmentCampaignCourses`:

- bỏ bảng `post_assessment_campaign_courses`;
- bỏ cột `post_assessment_campaigns.completed_from`.

Không chuyển dữ liệu: đợt cũ mất danh sách khóa và ngày "học xong từ". Người được đánh giá tính lại theo quy tắc mới.

### 23.3 Ai được đánh giá

Nhân viên đang làm việc, tài khoản đăng nhập được, thuộc bộ phận của đợt, **có vị trí** và đã học xong **mọi khóa vị trí yêu cầu** (`PostAssessmentEligibility.PositionPathsAsync`):

- mỗi lĩnh vực: từ Cơ bản lên tới mức của vị trí (mức owner đặt ở Khung năng lực số, không có thì theo chuẩn vị trí; `PositionTargetsReader`);
- khóa chưa mua vẫn tính là phải học;
- bản khóa nào cũng được, kể cả lượt học bị hủy sau khi đã xong;
- vị trí không yêu cầu khóa nào → không ai; người chưa có vị trí → không bao giờ được đánh giá.

Trưởng phòng vào nhiệm vụ "Các trưởng phòng" theo cùng quy tắc. Owner không bao giờ bị đánh giá (Q25).

### 23.4 API

- `form-options` chỉ trả `departments`.
- `eligibility-preview` nhận `{ departmentIds }`.
- Tạo / sửa đợt không còn `courseCodes`, `completedFrom`; `COURSE_NOT_OWNED` không dùng nữa.
- Đợt đã mở chỉ khóa ngày bắt đầu (`CAMPAIGN_FIELD_LOCKED`).
- Danh sách đợt: `departmentNames` thay cho số khóa và lĩnh vực.
- Chi tiết đợt không còn `courses`, `completedFrom`.
- Nhiệm vụ (`tasks/{taskId}`): `campaign.courses` = các khóa người của nhiệm vụ đã học xong (`TaskCoursesAsync`). Dùng cho câu hỏi lấy từ khóa và gợi ý AI.
- `tasks/mine` có thêm `objective`.
- `COURSE_NOT_COMPLETED` đổi chữ thành "Chưa học xong đủ khóa của vị trí…".
- File Excel, sheet Thông tin: ghi người được đánh giá là ai, không liệt kê khóa.

### 23.5 Giao diện

- Bước 2 của wizard đổi tên thành "Đối tượng" và chỉ còn thẻ "Bộ phận tham gia":
  - một dòng nói ai được đánh giá;
  - mỗi bộ phận một ô: "x/y học xong" kèm thanh tỉ lệ, "Chưa có ai" khi bộ phận không có ai để đếm.
- Thanh bước **đi từng bước**: đợt mới chỉ mở bước kế khi bấm "Tiếp"; bước chưa tới bị khóa; chỉ đánh dấu xong bước đã đi qua.
- Xem lại: "N người học xong đủ khóa của vị trí".
- Thẻ Phạm vi: "Người được đánh giá: Học xong đủ khóa của vị trí mình". Trên trang nhiệm vụ thẻ này có thêm các khóa họ đã học.
- Thẻ đợt ở OW-48: số bộ phận kèm tên.

### 23.6 Mock và dữ liệu mẫu

- Mock không có mức vị trí, nên "đủ khóa của vị trí" = mọi khóa được giao cho người đó (`finishedPaths`).
- `PostAssessmentDemoSeeder` cho người cần đánh giá học xong cả lộ trình vị trí (có thể gồm khóa trả phí công ty demo chưa mua), người khác chỉ một phần.

### 23.7 Kiểm thử

- Backend: test PostAssessment sửa theo quy tắc mới. Phần PostgreSQL cần `DIGITALENT_TEST_POSTGRES_CONNECTION`.
- Frontend:
  - `post-assessment-lib`: thanh bước có `reached`, không còn lưới khóa;
  - `post-assessment-pages`: bước Đối tượng, đi từng bước;
  - `post-assessments-api`: form-options chỉ bộ phận, preview theo bộ phận.
