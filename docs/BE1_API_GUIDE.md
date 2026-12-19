# BE1 API Guide — Tài liệu tích hợp cho Frontend

> Base URL: `http://localhost:5000/api/v1`
> Auth: Tất cả API cần header `Authorization: Bearer <accessToken>`
> Lấy token: `POST /api/v1/auth/login` với `{ email, password }`
> Phạm vi: các API do nhánh `feature/DT-overview-dashboard-api` (PR #49, mục 1–2), `feature/DT-organization-api` (mục 3 — API nhóm Tổ chức, mục 4 — hướng dẫn tích hợp frontend) và `feature/DT-be1-competency-apis` (mục 5 — năng lực & nhân sự) thêm vào. Hướng dẫn chi tiết cho trang OW-01: `docs/integration/OW-01_Tong_Quan_FE_Integration.md`.

## Response chung

Mọi response đều có dạng:

```json
{
  "success": true,
  "message": "Success",
  "data": { ... },
  "errors": []
}
```

Lỗi trả `success: false`, HTTP status tương ứng (400/401/403/404/409).

---

## 1. TỔNG QUAN TỔ CHỨC (Organization Overview)

### GET /organization/overview — Tổng quan tổ chức (trang OW-01)

```
Quyền: dashboard.hr_company.read (OWNER)
Không có query parameter. Dữ liệu tự lọc theo tổ chức của user đang login.
```

FE đang gọi qua `organizationService.getOverview()` → hook `useOrganizationOverview()`. Shape khớp interface `OrganizationOverview` (`frontend/src/services/organization.service.ts`), **không cần sửa code gọi API**.

Response `data`:

| Field | Type | Mô tả |
|-------|------|-------|
| name | string | Tên tổ chức |
| members | object | Số thành viên theo trạng thái (xem bảng `members`) |
| seats | object | Số người dùng và hạn mức (xem bảng `seats`) |
| plan | object \| null | Gói dịch vụ hiện tại; `null` nếu tổ chức chưa có gói |
| pendingReviews | number | Bài nộp nhiệm vụ thực tế đang chờ chấm (SUBMITTED / UNDER_REVIEW, chưa có đánh giá) |
| runningBatches | number | Số đợt đào tạo trạng thái `ACTIVE` |
| setup | SetupItem[] | Luôn 4 bước, thứ tự cố định (xem bảng `setup`) |
| setupCompleted | boolean | Tổ chức đã hoàn tất wizard `/setup` hay chưa |
| recentActivity | ActivityItem[] | Tối đa 5 hoạt động mới nhất (audit log), mới nhất ở đầu |

`members`:

| Field | Type | Mô tả |
|-------|------|-------|
| active | number | Nhân viên ACTIVE, không có tài khoản hoặc tài khoản đã đăng nhập ít nhất 1 lần |
| pending | number | Nhân viên ACTIVE có tài khoản nhưng **chưa đăng nhập lần nào** (chờ kích hoạt) |
| inactive | number | Nhân viên INACTIVE (không tính ARCHIVED) |

`seats`:

| Field | Type | Mô tả |
|-------|------|-------|
| used | number | Số tài khoản người dùng ACTIVE của tổ chức |
| limit | number \| null | Hạn mức theo gói; `null` = không giới hạn hoặc chưa có gói |

`plan`:

| Field | Type | Mô tả |
|-------|------|-------|
| code | string | Mã gói (VD: `"BUSINESS"`) |
| name | string | Tên gói (VD: `"Gói Doanh nghiệp"`) |
| status | string | ACTIVE / EXPIRED / PAYMENT_REQUIRED / CANCELLED |
| renewsAt | datetime \| null | Ngày gia hạn |

`setup[]` (SetupItem):

| Field | Type | Mô tả |
|-------|------|-------|
| key | string | `departments` / `positions` / `requirements` / `members` |
| label | string | Nhãn tiếng Việt hiển thị |
| done | boolean | Bước đã hoàn thành chưa (điều kiện ở bảng dưới) |
| detail | string | Mô tả tiến độ, VD `"5/5 vị trí đã có yêu cầu đang áp dụng"` |
| path | string | Route FE để hoàn thành bước, VD `"/enterprise/departments"` |

| key | done khi |
|-----|----------|
| departments | Có ít nhất 1 phòng ban ACTIVE |
| positions | Có ít nhất 1 vị trí ACTIVE |
| requirements | Mọi vị trí ACTIVE đều có bộ yêu cầu năng lực ACTIVE |
| members | `active + pending > 1` |

`recentActivity[]` (ActivityItem):

| Field | Type | Mô tả |
|-------|------|-------|
| id | guid | |
| at | datetime | Thời điểm ghi log |
| actorName | string \| null | Người thực hiện; `null` nếu là hệ thống |
| action | string | Mã hành động, VD `"COMPETENCY_LEVEL_OVERRIDE"` |
| targetType | string | Loại đối tượng (tên bảng), VD `"employee_competency_profiles"` |
| targetLabel | string | Tên dễ đọc của đối tượng; nếu log không có nhãn thì bằng `targetType` |

Ví dụ response:

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "name": "DigiTalent Demo Company",
    "members": { "active": 2, "pending": 2, "inactive": 0 },
    "seats": { "used": 5, "limit": 50 },
    "plan": { "code": "BUSINESS", "name": "Gói Doanh nghiệp", "status": "ACTIVE", "renewsAt": "2027-10-06T13:20:41+00:00" },
    "pendingReviews": 0,
    "runningBatches": 1,
    "setup": [
      { "key": "departments", "label": "Phòng ban", "done": true, "detail": "1 phòng ban", "path": "/enterprise/departments" },
      { "key": "positions", "label": "Vị trí công việc", "done": true, "detail": "5 vị trí", "path": "/enterprise/positions" },
      { "key": "requirements", "label": "Yêu cầu năng lực theo vị trí", "done": true, "detail": "5/5 vị trí đã có yêu cầu đang áp dụng", "path": "/enterprise/requirements" },
      { "key": "members", "label": "Thành viên", "done": true, "detail": "2 đang hoạt động, 2 chờ kích hoạt", "path": "/enterprise/members" }
    ],
    "setupCompleted": true,
    "recentActivity": []
  },
  "errors": []
}
```

Lỗi:

| HTTP | Khi nào |
|------|---------|
| 401 | Chưa đăng nhập, token hết hạn hoặc tài khoản bị khóa |
| 403 | User không có quyền `dashboard.hr_company.read` (PLATFORM_ADMIN, MANAGER, EMPLOYEE) |
| 404 | Không tìm thấy tổ chức của user (dữ liệu hỏng) |

---

## 2. BẢNG DỮ LIỆU DÙNG CHUNG VỚI BE2

Nhánh này khai báo chính thức trong SQL gốc và migration 6 bảng mà các API của BE2 đang dùng. Trước đây các bảng này không được tạo trên DB dựng từ repo nên các API dưới đây trả 500. **Không đổi đường dẫn hay shape**, FE không cần sửa gì.

| Bảng | API BE2 dùng | Ảnh hưởng tới OW-01 |
|------|--------------|---------------------|
| subscriptions | `GET /subscription`, `GET /subscription/usage`, `POST /subscription/cancel`, `POST /subscription/resume` | `plan`, `seats.limit` trong `/organization/overview` |
| subscription_entitlements | `GET /subscription` | — |
| invoices | `GET /subscription` | — |
| training_batches | `/training-batches` (list, summary, detail, create, update, activate, cancel, complete) | `runningBatches` = số đợt `ACTIVE` |
| training_batch_employees | `POST /training-batches/:id/employees` | — |
| recommendation_reviews | `/intelligence/recommendation-reviews` (list, accept, dismiss, reopen) | — |

> Kích hoạt một đợt ở màn Đợt đào tạo (`POST /training-batches/:id/activate`) làm `runningBatches` trên OW-01 tăng theo, không cần đồng bộ thêm.

---

## 3. TỔ CHỨC (OW-02 … OW-13)

> Nhánh `feature/DT-organization-api`. Đường dẫn và shape giữ đúng như mock server của FE (`frontend/src/services/mock/server/handlers/{members,structure,organization}.ts`) và các interface trong `frontend/src/services/{member,department,job-position,job-grade}.service.ts`, nên FE chỉ cần tắt mock (`VITE_USE_MOCK=false`). Kích hoạt lời mời (3.3) đã được nối ở nhánh `feature/DT-organization-fe-integration` (mục 4).

### 3.0 Tổng quan thay đổi

| Màn hình | Endpoint | Loại |
|----------|----------|------|
| OW-02 Thành viên | `GET /members`, `POST /members/invitations`, `POST /members/{id}/resend-invitation`, `DELETE /members/invitations/{id}` | **Mới** |
| OW-03 Chi tiết thành viên | `GET /members/{id}`, `PUT /members/{id}`, `POST /members/{id}/deactivate`, `POST /members/{id}/reactivate` | **Mới** |
| Trang `/activate/:token` (public) | `GET /invitations/{token}`, `POST /invitations/activate` | **Mới** |
| OW-13 Phân quyền | `GET /roles` (gán vai trò qua `PUT /members/{id}`) | **Mới** |
| OW-12 Cấu hình cấp bậc | `GET /job-grades`, `PUT /job-grades/{code}` | **Mới** |
| OW-06, OW-07 Phòng ban | `/departments` (5 endpoint cũ) | **Bổ sung field** |
| OW-09, OW-10 Vị trí | `/job-positions` (5 endpoint cũ) | **Bổ sung field + bộ lọc** |

Thay đổi database (SQL gốc `docs/database/DigiTalent_AI_Canonical_v2_3.sql`, addendum 2026-10-06b; migration `20261006135215_AddOrganizationStructureAndInvitations`, tự chạy khi start Development):

| Bảng | Thay đổi |
|------|----------|
| `job_positions` | + `department_id uuid NULL` (FK `departments`, index `ix_job_positions_department`), + `job_grade varchar(10) NULL` (CHECK `G1`/`G2`/`G3`) |
| `users` | + `deactivated_reason varchar(500) NULL` |
| `job_grades` (mới) | `id, organization_id, code (G1/G2/G3), name varchar(120), description, created_at, updated_at`; UNIQUE `(organization_id, code)` |
| `member_invitations` (mới) | `id, organization_id, email (chữ thường), full_name, employee_code, role_id (FK roles), department_id, job_position_id, token_hash (UNIQUE, SHA-256), status (PENDING/ACCEPTED/REVOKED), invited_by_user_id, invited_at, expires_at, accepted_user_id, accepted_at, created_at, updated_at`; UNIQUE `(organization_id, email) WHERE status = 'PENDING'` |

Quyền (permission) mới / bổ sung vào ma trận mặc định:

| Mã quyền | Dùng cho | OWNER | MANAGER | EMPLOYEE |
|----------|----------|:---:|:---:|:---:|
| `user.read` | `GET /members`, `GET /members/{id}` | ✔ (mới) | | |
| `user.create` | mời / gửi lại / thu hồi lời mời | ✔ (mới) | | |
| `user.update` | `PUT /members/{id}` | ✔ (mới) | | |
| `user.lock_unlock` | vô hiệu hóa / kích hoạt lại | ✔ (mới) | | |
| `role.read` | `GET /roles` | ✔ (mới) | | |
| `role.assign_business` | đổi vai trò; mời với vai trò khác EMPLOYEE | ✔ (mới) | | |
| `job_grade.read` (mã mới) | `GET /job-grades` | ✔ | ✔ | |
| `job_grade.manage` (mã mới) | `PUT /job-grades/{code}` | ✔ | | |

> `DbSeeder` tự thêm mã quyền và cặp role–quyền còn thiếu khi start Development. Môi trường khác phải chạy migration/seed để đồng bộ `permissions` / `role_permissions`. Mọi role, kể cả PLATFORM_ADMIN, đều cần quyền được gán tường minh. FE đã có sẵn các mã này trong `hooks/use-permission.ts`.

Cấu hình mới (`appsettings.json`):

```json
"Invitations": {
  "FrontendBaseUrl": "http://localhost:5173",   // link kích hoạt = {FrontendBaseUrl}/activate/{token}
  "ExposeDebugLink": false                      // appsettings.Development.json đặt true
}
```

Chưa tích hợp dịch vụ email: link kích hoạt chỉ được ghi vào log backend. Khi `ExposeDebugLink = true` (Development) API trả thêm `token` và `debugLink` để FE/tester mở link; môi trường khác hai field này là `null` và link **không** được ghi ra log.

### 3.1 Vai trò chuẩn

Backend và frontend dùng chung ba role doanh nghiệp `OWNER`, `MANAGER`, `EMPLOYEE`. `PLATFORM_ADMIN` chỉ thuộc workspace platform và không thể được cấp, sửa hoặc vô hiệu hóa từ API tổ chức.

- API thành viên/lời mời/vai trò trả role theo thứ tự `OWNER > MANAGER > EMPLOYEE`, không trùng lặp.
- Input `role`, `roles[]` và query `role` chấp nhận ba mã chuẩn, không phân biệt hoa thường.
- `PUT /members/{id}` chỉ cấp/thu `OWNER`, `MANAGER`, `EMPLOYEE`.
- Tổ chức luôn phải còn **ít nhất 1 tài khoản OWNER không INACTIVE**.

### 3.2 Thành viên — `/members`

#### Đối tượng `MemberListItem` (dùng chung cho list, detail, update, deactivate, reactivate)

| Field | Type | Mô tả |
|-------|------|-------|
| id | guid | **ID dùng cho mọi endpoint `/members/{id}`**: user id (người có tài khoản), employee id (hồ sơ nhân viên chưa có tài khoản) hoặc invitation id (lời mời) |
| kind | `"member"` \| `"invitation"` | Thành viên hay lời mời chưa kích hoạt |
| fullName | string | `employees.full_name`; tài khoản chưa có hồ sơ dùng `users.display_name`; lời mời dùng tên khi mời |
| email | string | Email tài khoản; hồ sơ không có tài khoản dùng `work_email` (có thể `""`) |
| roles | string[] | Mã FE. Hồ sơ không có tài khoản luôn là `["EMPLOYEE"]` |
| status | `"ACTIVE"` \| `"INACTIVE"` \| `"PENDING"` | `PENDING` = lời mời. `INACTIVE` khi `users.status = INACTIVE` **hoặc** `employees.status = INACTIVE`. Tài khoản đang bị khóa tạm do sai mật khẩu (LOCKED) vẫn là `ACTIVE` |
| employeeId | guid \| null | Hồ sơ nhân viên (null với tài khoản chưa có hồ sơ và lời mời) |
| employeeCode | string \| null | Mã nhân viên; với lời mời là mã đã nhập khi mời (có thể null) |
| departmentId / departmentName | guid / string \| null | Phòng ban của hồ sơ, hoặc phòng ban đã chọn khi mời |
| jobPositionId / positionName | guid / string \| null | Vị trí công việc |
| jobGrade | `"G1"` \| `"G2"` \| `"G3"` \| null | Cấp bậc **của vị trí** |
| jobGradeName | string \| null | Tên cấp bậc theo cấu hình tổ chức (mục 3.5) |
| coveragePercent | number \| null | % đáp ứng yêu cầu vị trí trong lần tính skill gap mới nhất; `null` = chưa tính |
| highGapCount | number \| null | Số khoảng trống mức HIGH trong lần tính mới nhất (0 nếu chưa tính); `null` với tài khoản không có hồ sơ và lời mời |
| activeCourses | number \| null | Số enrollment `IN_PROGRESS` + `READY_FOR_ASSESSMENT`; `null` với tài khoản không có hồ sơ và lời mời |
| joinedAt | datetime \| null | `employees.joined_at` (00:00 UTC); nếu không có thì thời điểm tạo tài khoản |
| invitedAt | datetime \| null | Thời điểm mời / gửi lại gần nhất (chỉ với lời mời) |
| lastActiveAt | datetime \| null | Lần đăng nhập gần nhất (`users.last_login_at`) |
| deactivatedReason | string \| null | Lý do vô hiệu hóa, chỉ có khi `status = INACTIVE` và người đó có tài khoản |

Danh sách gồm 3 nguồn:
1. Hồ sơ nhân viên chưa `ARCHIVED` (kèm tài khoản nếu `employees.user_id` có giá trị).
2. Tài khoản thuộc tổ chức nhưng chưa có hồ sơ nhân viên (ví dụ Owner mới đăng ký trước khi hoàn tất hồ sơ).
3. Lời mời `PENDING` — kể cả lời mời đã quá `expiresAt` (vẫn chiếm ghế cho tới khi gửi lại hoặc thu hồi).

Thứ tự: thành viên trước, lời mời sau; trong mỗi nhóm sắp theo tên (collation tiếng Việt, không phân biệt hoa thường).

**Ghế (seat):** đang dùng = số tài khoản của tổ chức không `INACTIVE` + số lời mời `PENDING`. Giới hạn = `subscriptions.seat_limit` của tổ chức (`null` hoặc không có gói = không giới hạn).

---

#### GET /members — Danh sách thành viên (OW-02, OW-13, OW-07)

```
Quyền: user.read
Query: pageIndex (≥1, mặc định 1), pageSize (1–100, mặc định 20), search,
       status, role, departmentId, jobPositionId, jobGrade, noPosition
```

| Query | Mô tả |
|-------|-------|
| search | Chứa (không phân biệt hoa thường) trong `fullName`, `email` hoặc `employeeCode` |
| status | `ACTIVE` / `INACTIVE` / `PENDING`; bỏ trống = tất cả. Giá trị khác → 400 `Status must be ACTIVE, INACTIVE or PENDING.` |
| role | `OWNER` / `MANAGER` / `EMPLOYEE`; hồ sơ chưa có tài khoản được xem là EMPLOYEE |
| departmentId, jobPositionId | Lọc theo phòng ban / vị trí (áp dụng cả cho lời mời) |
| jobGrade | `G1` / `G2` / `G3` (cấp bậc của vị trí). Giá trị khác → 400 `JobGrade must be G1, G2 or G3.` |
| noPosition | `true` = chỉ người đang hoạt động, có hồ sơ nhân viên mà chưa có vị trí (`MemberRules.HasNoPosition`; không gồm lời mời, tài khoản không có hồ sơ, người đã vô hiệu hóa) |

Response `data` = `PagedList<MemberListItem>` + `summary`: `{ items, pageIndex, pageSize, totalItems, totalPages, summary }`. Các chỉ số `coveragePercent`, `highGapCount`, `activeCourses` chỉ tính cho các dòng của trang hiện tại. `summary` = `{ total, active, pending, inactive, withoutPosition }` đếm trên **toàn tổ chức**, không theo bộ lọc (dải "Cần xử lý" của OW-02).

Ví dụ (id rút gọn, giá trị minh họa):

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "items": [
      {
        "id": "8b1f…", "kind": "member", "fullName": "Employee", "email": "employee@digitalent.ai",
        "roles": ["EMPLOYEE"], "status": "ACTIVE",
        "employeeId": "c2a4…", "employeeCode": "NV002",
        "departmentId": "43b0…", "departmentName": "Operations",
        "jobPositionId": "549f…", "positionName": "Kế toán",
        "jobGrade": "G1", "jobGradeName": "Cấp Tác nghiệp / Chuyên viên",
        "coveragePercent": null, "highGapCount": 0, "activeCourses": 0,
        "joinedAt": "2026-10-06T00:00:00+00:00", "invitedAt": null,
        "lastActiveAt": "2026-10-06T14:18:02+00:00", "deactivatedReason": null
      },
      {
        "id": "2752…", "kind": "invitation", "fullName": "Rev", "email": "rev@digitalent.ai",
        "roles": ["EMPLOYEE"], "status": "PENDING",
        "employeeId": null, "employeeCode": null, "departmentId": null, "departmentName": null,
        "jobPositionId": null, "positionName": null, "jobGrade": null, "jobGradeName": null,
        "coveragePercent": null, "highGapCount": null, "activeCourses": null,
        "joinedAt": null, "invitedAt": "2026-10-06T14:18:17+00:00", "lastActiveAt": null, "deactivatedReason": null
      }
    ],
    "pageIndex": 1, "pageSize": 20, "totalItems": 2, "totalPages": 1,
    "summary": { "total": 2, "active": 1, "pending": 1, "inactive": 0, "withoutPosition": 0 }
  },
  "errors": []
}
```

---

#### GET /members/{id} — Chi tiết thành viên (OW-03)

```
Quyền: user.read
{id}: id lấy từ danh sách (user id / employee id / invitation id)
```

Response `data` = `MemberListItem` + các field:

| Field | Type | Mô tả |
|-------|------|-------|
| directManagerId | guid \| null | `employees.direct_manager_id` |
| directManagerName | string \| null | Tên quản lý trực tiếp |
| history | MemberHistoryEntry[] | Tối đa 20 audit log mới nhất của tổ chức có `entity_id` = id thành viên, user id hoặc employee id; mới nhất ở đầu |

`MemberHistoryEntry`: `{ id, at, actorName (null = hệ thống), action, targetType (tên bảng), targetLabel (nếu log không có nhãn thì là fullName) }`. Không có field `detail` như mock.

Lỗi: 404 `Member '{id}' not found.` (không tồn tại hoặc thuộc tổ chức khác).

---

#### POST /members/invitations — Mời thành viên (OW-02)

```
Quyền: user.create
Body:
{
  "rows": [
    {
      "email": "a@company.vn",          // bắt buộc; tự trim + chuyển chữ thường; ≤255
      "fullName": "Nguyễn Văn A",       // bắt buộc; ≤200
      "role": "EMPLOYEE",               // OWNER | MANAGER | EMPLOYEE (mặc định EMPLOYEE)
      "employeeCode": "NV010",          // tùy chọn; ≤50; tự viết HOA
      "departmentId": "…",              // tùy chọn; phòng ban ACTIVE của tổ chức
      "jobPositionId": "…"              // tùy chọn; vị trí ACTIVE của tổ chức
    }
  ]
}
```

- `rows` phải có 1–200 phần tử, nếu không → 400 `Validation failed.` (`Rows must contain at least one invitee.` / `At most 200 invitations can be sent at once.`).
- Từng dòng được kiểm tra riêng; dòng lỗi vào `rejected`, **không** làm hỏng cả lô. HTTP luôn 200 kể cả khi mọi dòng bị từ chối (`message = "0 invitation(s) sent."`).
- Mỗi dòng hợp lệ tạo 1 lời mời `PENDING`, hạn **7 ngày**, chiếm 1 ghế.

Thứ tự kiểm tra một dòng và `reason` trả về (tiếng Việt, hiển thị thẳng):

| # | Điều kiện | reason |
|---|-----------|--------|
| 1 | Email sai định dạng hoặc >255 ký tự | `Email không hợp lệ.` |
| 2 | Họ tên rỗng hoặc >200 ký tự | `Thiếu họ tên hoặc họ tên quá dài.` |
| 3 | `role` không thuộc OWNER/MANAGER/EMPLOYEE | `Vai trò không hợp lệ.` |
| 4 | Vai trò khác EMPLOYEE mà người mời không có `role.assign_business` | `Bạn không được cấp vai trò này.` |
| 5 | Email đã có tài khoản (bất kỳ tổ chức nào), đang có lời mời PENDING trong tổ chức, hoặc trùng dòng trước trong cùng lô | `Email đã có tài khoản hoặc đã được mời.` |
| 6 | `employeeCode` >50 ký tự hoặc trùng mã nhân viên của tổ chức / dòng trước trong lô | `Mã nhân viên không hợp lệ hoặc đã tồn tại.` |
| 7 | `departmentId` không phải phòng ban ACTIVE của tổ chức | `Phòng ban không hợp lệ.` |
| 8 | `jobPositionId` không phải vị trí ACTIVE của tổ chức | `Vị trí công việc không hợp lệ.` |
| 9 | Hết ghế (tính cả các dòng hợp lệ phía trước trong lô) | `Đã hết quyền sử dụng của gói.` |

Response:

```json
{
  "success": true,
  "message": "1 invitation(s) sent.",
  "data": {
    "created": [
      {
        "id": "b7d3…",
        "email": "smoke.user@digitalent.ai",
        "fullName": "Smoke User",
        "role": "MANAGER",
        "employeeCode": null,
        "departmentName": "Operations",
        "positionName": null,
        "status": "pending",
        "expiresAt": "2026-10-13T14:17:47.82+00:00",
        "token": "N2v…",                                            // chỉ Development
        "debugLink": "http://localhost:5173/activate/N2v…"          // chỉ Development
      }
    ],
    "rejected": [ { "email": "bad", "reason": "Email không hợp lệ." } ]
  },
  "errors": []
}
```

> `id` trong `created` là invitation id — dùng cho resend/revoke và trùng với `id` của dòng lời mời trong `GET /members`.

---

#### POST /members/{id}/resend-invitation — Gửi lại lời mời

```
Quyền: user.create
{id}: invitation id. Không có body.
```

Sinh token mới (**link cũ hết hiệu lực ngay**), đặt lại `invitedAt = now`, `expiresAt = now + 7 ngày`.

Response `data`: `{ id, expiresAt, token, debugLink }` (`token`/`debugLink` chỉ có ở Development). Message `Invitation resent.`

| HTTP | Khi nào |
|------|---------|
| 404 | `Invitation '{id}' not found.` |
| 409 | `Only a pending invitation can be resent.` (đã chấp nhận hoặc đã thu hồi) |

---

#### DELETE /members/invitations/{id} — Thu hồi lời mời

```
Quyền: user.create
{id}: invitation id
```

Đặt `status = REVOKED` (không xóa dòng), link không còn dùng được, trả lại ghế. Gọi lại với lời mời đã thu hồi vẫn trả 200 (idempotent). Response `data`: `{ id }`, message `Invitation revoked.`

| HTTP | Khi nào |
|------|---------|
| 404 | `Invitation '{id}' not found.` |
| 409 | `The invitation has already been accepted.` |

---

#### PUT /members/{id} — Đổi vai trò / phòng ban / vị trí (OW-03, OW-13)

```
Quyền: user.update (đổi vai trò cần thêm role.assign_business)
Body (chỉ gửi field cần đổi):
{
  "roles": ["MANAGER"],         // không gửi = giữ nguyên; mảng ≥1 phần tử
  "departmentId": "…",          // không gửi = giữ nguyên
  "jobPositionId": "…"          // không gửi = giữ nguyên; "" = bỏ vị trí; GUID = gán
}
```

- `roles`: thay role doanh nghiệp hiện tại bằng danh sách gửi lên; tài khoản PLATFORM_ADMIN bị chặn khỏi API tổ chức. Ghi audit `ROLE_CHANGED`.
- `departmentId` / `jobPositionId`: phải là phòng ban / vị trí **ACTIVE** của tổ chức. Ghi audit `MEMBER_PLACEMENT_CHANGED` khi có thay đổi.
- Thành viên có tài khoản nhưng **chưa có hồ sơ nhân viên** (VD Owner tạo lúc đăng ký): gửi `departmentId` sẽ tạo hồ sơ mới (mã `NV###` tự sinh, `work_email` = email tài khoản, `joined_at` = hôm nay).
- Response `data` = `MemberListItem` sau khi cập nhật (đã có chỉ số). Message `Member updated.`

| HTTP | `message` | `errors` | Khi nào |
|------|-----------|----------|---------|
| 400 | `Validation failed.` | `roles`: `Roles must contain at least one role.` / `Roles must be OWNER, MANAGER or EMPLOYEE.`; `jobPositionId`: `JobPositionId must be a GUID or an empty string.` | Sai định dạng |
| 400 | `This employee has no account yet, so roles cannot be assigned.` | `[{ field: "roles", message: "NO_ACCOUNT" }]` | Đổi vai trò cho hồ sơ chưa có tài khoản |
| 400 | `This member has no employee profile yet. Choose a department to create it.` | `[{ field: "departmentId", message: "NO_EMPLOYEE_PROFILE" }]` | Gán vị trí cho tài khoản chưa có hồ sơ mà không gửi `departmentId` |
| 400 | `Department does not exist or is not active.` | `[{ field: "departmentId", message: "INVALID_DEPARTMENT" }]` | |
| 400 | `Job position does not exist or is not active.` | `[{ field: "jobPositionId", message: "INVALID_JOB_POSITION" }]` | |
| 403 | `You are not allowed to assign roles.` | | Gửi `roles` khi thiếu `role.assign_business` |
| 403 | `Platform administrator accounts cannot be changed from the organization.` | | Thành viên là PLATFORM_ADMIN |
| 404 | `Member '{id}' not found.` | | |
| 409 | `The invitation has not been activated yet. Resend or revoke it instead.` | | `{id}` là lời mời |
| 409 | `The organization must keep at least one active Owner.` | | Bỏ OWNER của OWNER đang hoạt động cuối cùng (kể cả tự hạ quyền mình) |

---

#### POST /members/{id}/deactivate — Vô hiệu hóa (OW-03)

```
Quyền: user.lock_unlock
Body: { "reason": "Nghỉ việc" }     // bắt buộc, ≤500, tự trim
```

- Tài khoản → `users.status = INACTIVE`, lưu `deactivated_reason`. Mọi request tiếp theo bằng token cũ trả **401** `Your session is no longer valid. Please log in again.`; đăng nhập lại trả **403** `Account is inactive.`
- Hồ sơ nhân viên đang `ACTIVE` → `INACTIVE` (bị loại khỏi sĩ số phòng ban/vị trí). Lịch sử học tập, minh chứng, chứng chỉ giữ nguyên. Ghế được trả lại.
- Hồ sơ không có tài khoản cũng vô hiệu hóa được (chỉ đổi trạng thái hồ sơ; lý do chỉ lưu trong audit log).
- Response `data` = `MemberListItem` (`status = INACTIVE`). Message `Member deactivated.`

| HTTP | Khi nào |
|------|---------|
| 400 | `Validation failed.` — `reason` rỗng hoặc >500 |
| 403 | Thành viên là PLATFORM_ADMIN |
| 404 | `Member '{id}' not found.` |
| 409 | `You cannot deactivate your own account.` / `The member is already deactivated.` / `The organization must keep at least one active Owner.` / `{id}` là lời mời |

---

#### POST /members/{id}/reactivate — Kích hoạt lại (OW-03)

```
Quyền: user.lock_unlock. Không có body.
```

- Tài khoản → `ACTIVE`, xóa `deactivated_reason`, reset bộ đếm sai mật khẩu và khóa tạm. Hồ sơ `INACTIVE` → `ACTIVE`.
- Nếu thành viên có tài khoản thì cần còn ghế (ghế đang dùng < `seat_limit`).
- Response `data` = `MemberListItem` (`status = ACTIVE`). Message `Member reactivated.`

| HTTP | Khi nào |
|------|---------|
| 403 | Thành viên là PLATFORM_ADMIN |
| 404 | `Member '{id}' not found.` |
| 409 | `The member is already active.` / `No seats left on the plan. Upgrade the plan or free a seat first.` / `{id}` là lời mời |

### 3.3 Kích hoạt lời mời (public) — `/invitations`

Không cần `Authorization` (giống `POST /auth/login`): token kích hoạt chính là quyền truy cập. DB chỉ lưu SHA-256 của token. Mọi trường hợp token không dùng được (sai, đã dùng, đã thu hồi, đã gửi lại token mới, quá hạn) đều trả **cùng** lỗi 404 `The invitation link is invalid or has expired.` để không lộ thông tin.

#### GET /invitations/{token} — Thông tin lời mời

Response `data`:

| Field | Type | Mô tả |
|-------|------|-------|
| organizationName | string | Tên tổ chức mời |
| email | string | Email được mời (tài khoản sẽ dùng email này) |
| fullName | string | Tên khi mời |
| role | string | `OWNER` / `MANAGER` / `EMPLOYEE` |
| status | string | Luôn `"pending"` (token không mở được thì đã trả 404) |
| expiresAt | datetime | Hạn của link |

#### POST /invitations/activate — Kích hoạt tài khoản

```
Body:
{
  "token": "N2v…",                 // bắt buộc, ≤200
  "fullName": "Nguyễn Văn A",      // tùy chọn, ≤200; bỏ trống = giữ tên khi mời
  "password": "…"                  // 12–128 ký tự
}
```

Trong một lần lưu, backend:
1. Tạo tài khoản (`users`, ACTIVE, thuộc tổ chức mời) với mật khẩu đã băm BCrypt.
2. Gán role đã mời (`user_roles`, `assigned_by` = người mời).
3. Hồ sơ nhân viên:
   - Nếu tổ chức đã có hồ sơ **chưa có tài khoản**, chưa ARCHIVED, có `work_email` trùng email mời → liên kết tài khoản vào hồ sơ đó (giữ nguyên phòng ban/vị trí của hồ sơ).
   - Nếu không → tạo hồ sơ mới: phòng ban đã mời (nếu còn ACTIVE), không thì phòng ban ACTIVE đầu tiên theo mã; vị trí đã mời nếu còn ACTIVE; quản lý trực tiếp = trưởng phòng ban; mã NV = mã đã mời nếu còn trống, không thì `NV###` tự sinh; `joined_at` = hôm nay.
   - Tổ chức chưa có phòng ban ACTIVE nào → không tạo hồ sơ (`employeeId = null`); Owner gán phòng ban sau qua `PUT /members/{id}`.
4. Lời mời → `ACCEPTED`; ghi audit `INVITATION_ACCEPTED` (người thực hiện = tài khoản mới).

Response `data`: `{ email, userId, employeeId }`, message `Account activated.` Sau đó FE chuyển sang đăng nhập bằng `POST /auth/login`.

| HTTP | `message` / `errors` | Khi nào |
|------|----------------------|---------|
| 400 | `Validation failed.` — `password`: `'Password' must be between 12 and 128 characters. …` hoặc `The password is too common.`; `token`, `fullName` quá dài | |
| 400 | `The password must not be the e-mail address.` — `[{ field: "password", message: "PASSWORD_SAME_AS_EMAIL" }]` | Mật khẩu trùng email (không phân biệt hoa thường) |
| 404 | `The invitation link is invalid or has expired.` | |
| 409 | `An account with this e-mail already exists.` | Email đã được đăng ký sau khi mời |

> FE: `services/invitation.service.ts` gọi `getInvitation(token)` → `GET /invitations/{token}` và `activate({ token, fullName, password })` → `POST /invitations/activate` khi tắt mock (mục 4.4).

### 3.4 Phân quyền — GET /roles (OW-13)

```
Quyền: role.read. Không có query.
```

Response `data` là **mảng 3 phần tử** theo thứ tự OWNER, MANAGER, EMPLOYEE:

| Field | Type | Mô tả |
|-------|------|-------|
| role | string | `OWNER` / `MANAGER` / `EMPLOYEE` |
| roleCode | string | Role BE được cấp: `OWNER` / `MANAGER` / `EMPLOYEE` |
| name | string | `Chủ doanh nghiệp` / `Quản lý` / `Nhân viên` |
| summary | string | Mô tả ngắn (giống `ROLE_DESCRIPTIONS` trong `lib/role-policy.ts`) |
| can | string[] | Các việc vai trò làm được (giống FE) |
| permissions | string[] | Mã quyền của `roleCode` đọc từ `role_permissions`, sắp xếp A→Z (thay đổi theo ma trận quyền thực tế trong DB) |
| memberCount | number | Số tài khoản của tổ chức (không INACTIVE) giữ vai trò tương ứng |
| assignable | boolean | Người gọi có `role.assign_business` hay không |

```json
{
  "success": true,
  "message": "Success",
  "data": [
    { "role": "OWNER", "roleCode": "OWNER", "name": "Chủ doanh nghiệp", "summary": "…", "can": ["…"], "permissions": ["account.change_own_password", "…"], "memberCount": 2, "assignable": true },
    { "role": "MANAGER", "roleCode": "MANAGER", "name": "Quản lý", "summary": "…", "can": ["…"], "permissions": ["…"], "memberCount": 1, "assignable": true },
    { "role": "EMPLOYEE", "roleCode": "EMPLOYEE", "name": "Nhân viên", "summary": "…", "can": ["…"], "permissions": ["…"], "memberCount": 2, "assignable": true }
  ],
  "errors": []
}
```

Gán/bỏ vai trò: `PUT /members/{id}` với `{ "roles": [...] }` (mục 3.2). Gán trưởng phòng ban: `PUT /departments/{id}` với `managerEmployeeId` (mục 3.6).

### 3.5 Cấp bậc — `/job-grades` (OW-12)

Thang cấp bậc cố định 3 mã `G1`, `G2`, `G3` dùng chung cho vị trí. Mỗi tổ chức chỉ đổi được **tên và mô tả**; chưa đổi thì dùng mặc định:

| Mã | Tên mặc định | Mô tả mặc định |
|----|--------------|----------------|
| G1 | Cấp Tác nghiệp / Chuyên viên | Thực hiện công việc chuyên môn, tác nghiệp trực tiếp |
| G2 | Cấp Quản lý trực tiếp / Trưởng nhóm | Quản lý nhóm, phân công, giám sát và đánh giá công việc |
| G3 | Cấp Lãnh đạo / Quản lý cấp cao | Định hướng chiến lược, quản trị phòng ban và tổ chức |

#### GET /job-grades

```
Quyền: job_grade.read
```

Response `data` là mảng luôn đủ 3 phần tử G1, G2, G3:

| Field | Type | Mô tả |
|-------|------|-------|
| code | string | `G1` / `G2` / `G3` |
| name | string | Tên theo tổ chức, hoặc mặc định |
| description | string \| null | Mô tả theo tổ chức, hoặc mặc định (đã tùy chỉnh mà để trống thì `null`) |
| isCustomized | boolean | Tổ chức đã đổi tên cấp bậc này chưa |
| positionCount | number | Số vị trí `ACTIVE` có cấp bậc này |
| employeeCount | number | Số nhân viên `ACTIVE` đang giữ vị trí có cấp bậc này |

#### PUT /job-grades/{code}

```
Quyền: job_grade.manage
{code}: G1 | G2 | G3 (không phân biệt hoa thường)
Body: { "name": "Trưởng nhóm", "description": "Quản lý nhóm" }   // name bắt buộc ≤120; description ≤1000, trống = null
```

Lần đầu tạo dòng `job_grades`, các lần sau cập nhật dòng đó. Ghi audit `JOB_GRADE_UPDATED` (nhãn `"G2 - Trưởng nhóm"`). Response `data` = 1 phần tử như `GET` (đã có `isCustomized = true` và số đếm). Message `Job grade updated.`

| HTTP | Khi nào |
|------|---------|
| 400 | `Validation failed.` — `code`: `Code must be G1, G2 or G3.`; `name` rỗng / >120; `description` >1000 |
| 403 | Thiếu `job_grade.manage` (VD MANAGER) |

### 3.6 Phòng ban — `/departments` (OW-06, OW-07) — bổ sung

Endpoint và quyền không đổi (`department.read` / `department.create_update`).

**Request mới:**

| Endpoint | Field mới | Mô tả |
|----------|-----------|-------|
| `POST /departments` | `managerEmployeeId` (guid, tùy chọn) | Trưởng phòng: phải là nhân viên `ACTIVE` của tổ chức |
| `PUT /departments/{id}` | `managerEmployeeId` (guid \| null) | Chỉ kiểm tra khi đổi sang người khác. **`PUT` thay toàn bộ**: không gửi = bỏ trưởng phòng (tương tự `parentDepartmentId`, `description`) |

**Response bổ sung:**

| Endpoint | Field mới |
|----------|-----------|
| `GET /departments` (mỗi item) | `parentDepartmentId`, `managerEmployeeId`, `managerName`, `headcount`, `gradeDistribution` |
| `GET /departments/{id}` | `headcount`, `gradeDistribution`, `positionCount`, `subDepartmentCount` (đã có sẵn `managerEmployeeId`, `managerName`) |

| Field | Type | Mô tả |
|-------|------|-------|
| headcount | number | Số nhân viên `ACTIVE` thuộc phòng ban |
| gradeDistribution | object | Luôn đủ 3 khóa `{ "G1": n, "G2": n, "G3": n }` — đếm nhân viên ACTIVE theo cấp bậc **của vị trí họ giữ**; nhân viên chưa có vị trí / vị trí chưa có cấp bậc chỉ tính vào `headcount` |
| positionCount | number | Số vị trí chưa ARCHIVED có `department_id` = phòng ban |
| subDepartmentCount | number | Số phòng ban con chưa ARCHIVED |

```json
{
  "id": "43b0…", "code": "OPS", "name": "Operations",
  "parentDepartmentId": null, "parentDepartmentName": null,
  "managerEmployeeId": "ff5f…", "managerName": "Department Manager",
  "headcount": 5, "gradeDistribution": { "G1": 1, "G2": 0, "G3": 0 },
  "status": "ACTIVE"
}
```

**Lỗi mới / thay đổi hành vi:**

| HTTP | `message` / `errors` | Khi nào |
|------|----------------------|---------|
| 400 | `Chọn nhân sự đang hoạt động và có tài khoản hợp lệ để làm trưởng phòng.` — `[{ field: "managerEmployeeId", message: "INVALID_MANAGER" }]` | `POST`/`PUT` với trưởng phòng không hợp lệ |
| 400 | `Tài khoản của {tên} đang bị khóa, chưa làm trưởng phòng được. Chọn người khác.` — `[{ field: "managerEmployeeId", message: "MANAGER_ACCOUNT_LOCKED" }]` | **Mới (17/12/2026):** người được chọn có tài khoản bị khóa không thời hạn hoặc ngừng hoạt động. Khóa tạm 15 phút do nhập sai mật khẩu không tính |
| 409 | `Department still has job positions. Move or archive them first.` | **Mới:** `DELETE` khi còn vị trí chưa ARCHIVED thuộc phòng ban (ngoài 2 điều kiện cũ: còn nhân viên, còn phòng ban con) |
| 409 | `Bộ phận đang tham gia một đợt đánh giá sau học. Bỏ bộ phận khỏi đợt (hoặc hủy đợt) trước khi lưu trữ.` — `[{ field: "id", message: "DEPARTMENT_IN_ASSESSMENT" }]` | **Mới (17/12/2026):** `DELETE` khi phòng ban có nhiệm vụ của một đợt chờ mở hoặc đang chạy |

Thao tác tạo / sửa / lưu trữ ghi audit `DEPARTMENT_CREATED` / `DEPARTMENT_UPDATED` / `DEPARTMENT_ARCHIVED`.

### 3.7 Vị trí — `/job-positions` (OW-09, OW-10) — bổ sung

Endpoint và quyền không đổi (`job_position.read` / `job_position.create_update`).

**Request mới:**

| Endpoint | Field mới | Mô tả |
|----------|-----------|-------|
| `POST /job-positions`, `PUT /job-positions/{id}` | `departmentId` (guid \| null) | Phòng ban sở hữu: phải thuộc tổ chức và chưa ARCHIVED (INACTIVE vẫn được) |
| | `jobGrade` (string \| null) | `G1` / `G2` / `G3`, không phân biệt hoa thường; rỗng = chưa xếp cấp bậc |
| `GET /job-positions` | query `departmentId`, `jobGrade` | Lọc theo phòng ban / cấp bậc (cùng các query cũ `pageIndex`, `pageSize` (mặc định 10, tự kẹp 1–100), `search`, `status`, `jobFamilyId`) |

`PUT` vẫn thay toàn bộ: không gửi `departmentId` / `jobGrade` = xóa giá trị.

**Response bổ sung:**

| Endpoint | Field mới |
|----------|-----------|
| `GET /job-positions` (mỗi item) | `description`, `departmentId`, `departmentName`, `jobGrade`, `jobGradeName`, `headcount`, `hasRequirementSet` |
| `GET /job-positions/{id}` | `departmentId`, `departmentName`, `jobGrade`, `jobGradeName`, `headcount`, `hasRequirementSet`, `activeRequirementSetVersionNo` |

| Field | Type | Mô tả |
|-------|------|-------|
| jobGradeName | string \| null | Tên cấp bậc theo cấu hình tổ chức (mục 3.5) |
| headcount | number | Số nhân viên `ACTIVE` giữ vị trí |
| hasRequirementSet | boolean | Vị trí có bộ yêu cầu năng lực `ACTIVE` (tính được skill gap) |
| activeRequirementSetVersionNo | number \| null | Số phiên bản của bộ yêu cầu `ACTIVE`; null nếu chưa có |

```json
{
  "id": "549f…", "code": "ACCOUNTANT", "name": "Kế toán", "description": null,
  "jobFamilyId": null, "jobFamilyName": null,
  "departmentId": "43b0…", "departmentName": "Operations",
  "jobGrade": "G1", "jobGradeName": "Cấp Tác nghiệp / Chuyên viên",
  "headcount": 1, "hasRequirementSet": true, "status": "ACTIVE"
}
```

**Lỗi mới / thay đổi hành vi:**

| HTTP | `message` / `errors` | Khi nào |
|------|----------------------|---------|
| 400 | `Validation failed.` — `jobGrade`: `JobGrade must be G1, G2 or G3.` | `POST`/`PUT` với cấp bậc sai |
| 400 | `Department does not exist or is archived.` — `[{ field: "departmentId", message: "INVALID_DEPARTMENT" }]` | |
| 409 | `Archived job positions cannot be edited.` | **Mới:** `PUT` vị trí đã ARCHIVED |

> Query `jobGrade` của `GET /job-positions` không bị validate: giá trị sai chỉ trả danh sách rỗng.

Thao tác tạo / sửa / lưu trữ ghi audit `POSITION_CREATED` / `POSITION_UPDATED` / `POSITION_ARCHIVED`.

### 3.8 Nhật ký thao tác (audit log) mới

Hiện ở `recentActivity` của `GET /organization/overview` (OW-01) và `history` của `GET /members/{id}` (OW-03). Các mã khớp `AUDIT_ACTION_LABELS` trong `features/members/member-labels.ts` (trừ `INVITATION_ACCEPTED`, `JOB_GRADE_UPDATED` — FE cần thêm nhãn).

| action | targetType | Khi nào |
|--------|------------|---------|
| MEMBER_INVITED | member_invitations | Mỗi lời mời được tạo |
| INVITATION_RESENT | member_invitations | Gửi lại |
| INVITATION_REVOKED | member_invitations | Thu hồi |
| INVITATION_ACCEPTED | users | Người được mời kích hoạt (actor = chính họ) |
| ROLE_CHANGED | users | Đổi vai trò (old/new roles) |
| MEMBER_PLACEMENT_CHANGED | employees | Đổi phòng ban / vị trí, hoặc tạo hồ sơ khi gán phòng ban lần đầu |
| MEMBER_DEACTIVATED | users (hoặc employees nếu không có tài khoản) | Vô hiệu hóa (lưu lý do) |
| MEMBER_REACTIVATED | users (hoặc employees) | Kích hoạt lại |
| JOB_GRADE_UPDATED | job_grades | Đổi tên cấp bậc |
| DEPARTMENT_CREATED / DEPARTMENT_UPDATED / DEPARTMENT_ARCHIVED | departments | |
| POSITION_CREATED / POSITION_UPDATED / POSITION_ARCHIVED | job_positions | |

### 3.9 Khác biệt so với mock / lưu ý cho FE

> Việc cụ thể cần làm ở từng file FE: xem **mục 4**.

| # | Nội dung | Gợi ý xử lý ở FE |
|---|----------|------------------|
| 1 | `AssignManagerDepartmentsModal` gửi `PUT /departments/{id}` với `parentDepartmentId: undefined` và không gửi `description` → mỗi lần gán quản lý sẽ **xóa phòng ban cha và mô tả** (vì `PUT` thay toàn bộ) | Gửi lại đủ `parentDepartmentId`, `description` hiện có |
| 2 | `message` của lỗi 400/403/404/409 là tiếng Anh (như toàn backend); riêng `rejected[].reason` khi mời là tiếng Việt | Dùng thông báo dự phòng tiếng Việt của `apiErrorMessage`, hoặc dịch theo mã trong `errors[].message` (`NO_ACCOUNT`, `NO_EMPLOYEE_PROFILE`, `INVALID_DEPARTMENT`, `INVALID_JOB_POSITION`, `INVALID_MANAGER`, `PASSWORD_SAME_AS_EMAIL`) |
| 3 | Kết quả mời: modal dùng `person.token` làm link "giả lập email"; BE chỉ trả `token`/`debugLink` ở Development, môi trường khác là `null` | Ẩn link khi `token` null |
| 4 | Kiểu FE `InvitationSummary.token` là `string` bắt buộc; BE trả `token: string \| null` và thêm `id`, `expiresAt`, `debugLink` | Đổi `token` thành optional, thêm các field mới vào kiểu |
| 5 | `history[]` của BE không có `detail`; `actorName` có thể `null` | `entry.actorName ?? 'Hệ thống'` |
| 6 | `coveragePercent` là `null` khi chưa tính skill gap; `highGapCount`/`activeCourses` là `null` với tài khoản không có hồ sơ và lời mời | Kiểu FE đã optional — giữ nguyên |
| 7 | Danh sách có cả hồ sơ nhân viên chưa có tài khoản (tạo qua `/employees`): `id` = employee id, `roles = ["EMPLOYEE"]`, `email` có thể rỗng. Đổi vai trò cho dòng này trả 400 `NO_ACCOUNT` | Hiển thị lỗi `NO_ACCOUNT` thành "Nhân viên chưa có tài khoản" |
| 8 | `DepartmentFormDialog` lấy trưởng phòng từ `useMembers` với value `employeeId ?? id`: tài khoản chưa có hồ sơ sẽ gửi user id → 400 `INVALID_MANAGER` | Chỉ liệt kê thành viên có `employeeId` |
| 9 | `invitationService` chưa nối backend | Xem mục 3.3 |
| 10 | Thẻ "chờ kích hoạt" ở OW-01 (`members.pending`) vẫn đếm tài khoản chưa đăng nhập lần nào, chưa tính lời mời `PENDING` | Số lời mời: `GET /members?status=PENDING` → `totalItems` |

---

## 4. HƯỚNG DẪN TÍCH HỢP FRONTEND — NHÓM TỔ CHỨC

> Dành cho FE1 khi nối các màn OW-02 … OW-13 với backend thật. Mục 3 là hợp đồng API; mục này nói **làm gì ở FE, ở file nào**. Số dòng tham chiếu theo code tại thời điểm viết (nhánh `feature/DT-organization-api`), có thể lệch vài dòng.
>
> **Trạng thái:** đã làm ở nhánh `feature/DT-organization-fe-integration`: kiểu TypeScript (4.3), `invitationService` (4.4), các lỗi ①–⑨ (4.5) và helper dịch lỗi `organizationErrorMessage` (`frontend/src/lib/organization-errors.ts`, 4.6). Cột "Trạng thái" ở bảng 4.2 là tình trạng trước khi tích hợp.

### 4.1 Bật kết nối backend

1. Chạy backend Development: `cd backend && dotnet run --project src/DigiTalent.Api` (migration + seed tự chạy, Swagger `http://localhost:5000/swagger`).
2. `frontend/.env`: `VITE_USE_MOCK=false`. Vite proxy `/api`, `/hubs` → `http://localhost:5000`.
3. Đăng nhập `owner@digitalent.ai` / `Admin@1234`.

Cơ chế: mọi service dùng `apiClient` (`services/api-client.ts`) tự gọi backend khi tắt mock (mock chỉ là `axios adapter`), nên `memberService`, `departmentService`, `jobPositionService`, `jobGradeService` **không cần sửa đường dẫn**. Ngoại lệ duy nhất: `invitationService` — khi tắt mock đang là `unavailableAdapter` (luôn lỗi), phải nối tay (mục 4.4).

### 4.2 Bản đồ màn hình → code FE → API

| Màn | Page / component | Hook | Service → Endpoint | Trạng thái |
|-----|------------------|------|--------------------|------------|
| OW-02 Thành viên | `features/members/pages/MembersPage.tsx` | `useMembers` | `memberService.getList` → `GET /members` | Chạy được ngay |
| | `features/members/components/InviteMembersModal.tsx` | `useInviteMembers` | `memberService.invite` → `POST /members/invitations` | Cần sửa nhỏ (4.5-②) |
| OW-03 Chi tiết thành viên | `features/members/pages/MemberDetailPage.tsx`, `components/employee-tabs/OverviewTab.tsx` (`history`) | `useMember` | `memberService.getById` → `GET /members/{id}` | Cần sửa nhỏ (4.5-④) |
| | `features/members/components/MemberDialogs.tsx` (đổi vai trò, đổi vị trí, vô hiệu hóa, kích hoạt lại, gửi lại / thu hồi lời mời) | `useUpdateMember`, `useDeactivateMember`, `useReactivateMember`, `useResendInvitation`, `useRevokeInvitation` | `PUT /members/{id}`, `POST …/deactivate`, `POST …/reactivate`, `POST …/resend-invitation`, `DELETE /members/invitations/{id}` | Chạy được ngay |
| OW-06 Phòng ban | `features/organization/pages/DepartmentListPage.tsx`, `components/DepartmentFormDialog.tsx` | `useDepartments`, `useCreateDepartment`, `useUpdateDepartment`, `useDeleteDepartment` | `/departments` | Cần sửa nhỏ (4.5-⑤) |
| OW-07 Chi tiết phòng ban | `features/organization/pages/DepartmentDetailPage.tsx` | `useDepartment`, `useMembers({ departmentId })`, `useJobPositions({ departmentId })` | `GET /departments/{id}`, `GET /members?departmentId=`, `GET /job-positions?departmentId=` | Chạy được ngay |
| OW-09 Vị trí | `features/organization/pages/PositionListPage.tsx`, `components/JobPositionFormDialog.tsx` | `useJobPositions`, `useCreateJobPosition`, `useUpdateJobPosition`, `useDeleteJobPosition` | `/job-positions` (thêm `departmentId`, `jobGrade`) | **Phải sửa** (4.5-⑨) |
| OW-10 Chi tiết vị trí | `features/organization/pages/PositionDetailPage.tsx` | `useJobPosition` (+ `usePositionRequirements`, `useWorkforce`, `useAssignments` của module khác) | `GET /job-positions/{id}` | Chạy được ngay |
| OW-12 Cấp bậc | `features/organization/pages/JobGradeConfigPage.tsx` | `useJobGrades`, `useUpdateJobGrade` | `GET /job-grades`, `PUT /job-grades/{code}` | Cần sửa nhỏ (4.5-③) |
| OW-13 Phân quyền | `features/members/pages/RolesAccessPage.tsx`, `components/AssignManagerDepartmentsModal.tsx` | `useRoles`, `useMembers({ role })`, `useUpdateMember`, `useUpdateDepartment` | `GET /roles`, `GET /members?role=MANAGER`, `PUT /members/{id}`, `PUT /departments/{id}` | **Phải sửa** (4.5-①) |
| `/activate/:token` | `features/auth/pages/ActivateInvitationPage.tsx` | `useQuery(['invitation', token])` | `invitationService.getInvitation` / `.activate` → `/invitations/*` | **Phải nối** (4.4) |

> OW-12 đang đánh dấu `status: 'RETIRED'` trong `lib/screens/enterprise/owner.ts`, nhưng API vẫn được dùng để hiển thị tên cấp bậc (`jobGradeName`) ở danh sách thành viên, phòng ban, vị trí.

### 4.3 Cập nhật kiểu TypeScript

Backend trả `null` (không phải `undefined`) cho field trống — các field optional của FE đã chịu được với `?? '—'`; chỉ cần sửa các chỗ dưới.

**`services/member.service.ts`**

```ts
export interface MemberListItem {
  // … giữ nguyên các field hiện có, thêm "| null" cho các field optional:
  coveragePercent?: number | null;
  highGapCount?: number | null;
  activeCourses?: number | null;
  deactivatedReason?: string | null;
}

export interface MemberHistoryEntry {
  id: string;
  at: string;
  actorName: string | null;     // null = hệ thống
  action: string;
  targetType: string;
  targetLabel: string;
  detail?: string;              // BE không trả, giữ optional
}

export interface MemberDetail extends MemberListItem {
  directManagerId?: string | null;   // mới
  directManagerName?: string | null;
  history: MemberHistoryEntry[];
}

export interface RoleSummary {
  role: string;
  roleCode?: string;            // mới: OWNER | MANAGER | EMPLOYEE
  name: string;
  summary: string;
  can: string[];
  permissions?: string[];       // mới: mã quyền thực tế trong role_permissions
  memberCount: number;
  assignable: boolean;
}

export interface UpdateMemberRequest {
  roles?: string[];
  departmentId?: string;
  jobPositionId?: string;       // "" = bỏ vị trí (giữ nguyên hành vi hiện tại của PlacementModal)
}
```

**`types/commerce.ts`**

```ts
export interface InvitationSummary extends InviteRow {
  id?: string;                  // mới: invitation id (BE)
  token?: string | null;        // BE chỉ trả ở Development
  debugLink?: string | null;    // mới
  expiresAt?: string;           // mới
  status: 'pending' | 'accepted';
}

export interface InvitationDetail {
  organizationName: string;
  email: string;
  fullName: string;
  role: MemberRole;
  status: 'pending' | 'accepted';  // BE luôn trả 'pending' (link không dùng được → 404)
  expiresAt?: string;              // mới
}
```

**`services/job-grade.service.ts`**

```ts
export interface JobGradeItem {
  code: 'G1' | 'G2' | 'G3';
  name: string;
  description: string | null;   // đổi: có thể null
  isCustomized?: boolean;       // mới
  positionCount: number;
  employeeCount: number;
}
```

**`services/department.service.ts`** — thêm vào `DepartmentDto` (chi tiết): `positionCount?: number; subDepartmentCount?: number;` và vào `DepartmentListItem`: `parentDepartmentId?: string;`. Các field `headcount`, `gradeDistribution`, `managerEmployeeId`, `managerName` đã có sẵn.

**`services/job-position.service.ts`** — thêm vào `JobPositionDto`: `activeRequirementSetVersionNo?: number | null;`. Các field còn lại đã có sẵn.

### 4.4 Nối `invitationService` với backend

Thay phần `unavailableAdapter` trong `services/invitation.service.ts`:

```ts
import apiClient from './api-client';
import type { ApiResponse } from '../types/api';
import type { ActivateInvitationInput, InvitationDetail } from '../types/commerce';

const apiInvitationService = {
  getInvitation: (token: string) =>
    apiClient.get<ApiResponse<InvitationDetail>>(`/invitations/${encodeURIComponent(token)}`),
  activate: (input: ActivateInvitationInput) =>
    apiClient.post<ApiResponse<{ email: string; userId: string; employeeId: string | null }>>('/invitations/activate', input),
};

export const invitationService: InvitationService = USE_MOCK ? lazyAdapter(loadMock) : apiInvitationService;
```

`ActivateInvitationPage` không cần đổi: nó gọi `activate` rồi `login` bằng email + mật khẩu vừa đặt và chuyển tới `/enterprise/initial-assessment`. Lỗi 404 (`The invitation link is invalid or has expired.`) hiển thị qua `errorMessage(...)` sẵn có; nên thay bằng câu tiếng Việt khi `status === 404`.

### 4.5 Các lỗi FE cần sửa

| # | File | Vấn đề với backend thật | Cách sửa |
|---|------|-------------------------|----------|
| ① | `features/members/components/AssignManagerDepartmentsModal.tsx` (vòng `toAssign` / `toUnassign`, ~dòng 49–70) | Gửi `PUT /departments/{id}` với `parentDepartmentId: undefined` và không có `description` → BE (PUT thay toàn bộ) **xóa phòng ban cha và mô tả** mỗi lần gán/bỏ quản lý | Gửi lại `parentDepartmentId: d.parentDepartmentId` (đã có trong list item) và `description` (lấy qua `departmentService.getById` hoặc thêm vào list nếu cần) |
| ② | `features/members/components/InviteMembersModal.tsx` (~dòng 229–233) | Dùng `person.token` làm `key` và link "giả lập email"; ngoài Development BE trả `token: null` → key trùng, link hỏng | `key={person.id ?? person.email}`; chỉ render link khi `person.token`; có thể dùng `person.debugLink` |
| ③ | `features/organization/pages/JobGradeConfigPage.tsx` (~dòng 26) | `setDescription(g.description)` với `null` → input controlled nhận `null` | `setDescription(g.description ?? '')` |
| ④ | `features/members/pages/MemberDetailPage.tsx` (~dòng 70) | `employeeId = member?.employeeId ?? id`: tài khoản chưa có hồ sơ dùng **user id** gọi capability API → 404 | Chỉ gọi `useEmployeeCapability` khi `member?.employeeId` có giá trị; hiển thị "Chưa có hồ sơ nhân viên" |
| ⑤ | `features/organization/components/DepartmentFormDialog.tsx` (~dòng 166) | Danh sách chọn trưởng phòng lấy từ `useMembers` với value `m.employeeId ?? m.id` → chọn tài khoản chưa có hồ sơ gửi user id → 400 `INVALID_MANAGER` | Lọc `members.filter(m => m.employeeId && m.status === 'ACTIVE')` và dùng `m.employeeId` |
| ⑥ | `features/members/member-labels.ts` (`AUDIT_ACTION_LABELS`) | Thiếu nhãn cho 2 action mới → hiện mã thô | Thêm `INVITATION_ACCEPTED: 'Kích hoạt lời mời'`, `JOB_GRADE_UPDATED: 'Cập nhật cấp bậc'` |
| ⑦ | `hooks/use-members.ts` (`useMemberMutation`) | Đổi phòng ban/vị trí, vô hiệu hóa thay đổi sĩ số phòng ban/vị trí/cấp bậc nhưng chỉ invalidate `members`, `organization`, `subscription`, `workforce` | Thêm `['departments']`, `['job-positions']`, `['job-grades']` vào danh sách invalidate |
| ⑧ | `hooks/use-departments.ts`, `hooks/use-job-positions.ts` | Đổi trưởng phòng / phòng ban của vị trí không làm mới danh sách thành viên & tổng quan | Invalidate thêm `['members']`, `['organization', 'overview']` |
| ⑨ | `features/organization/components/JobPositionFormDialog.tsx`, `pages/PositionListPage.tsx` | Form **không có trường `jobGrade`** mà `PUT /job-positions/{id}` thay toàn bộ → mỗi lần sửa vị trí qua form sẽ **xóa cấp bậc**; danh sách chưa hiển thị/lọc cấp bậc | Thêm select cấp bậc (G1/G2/G3, nhãn lấy từ `useJobGrades`) vào schema zod + `defaultValues` (`position.jobGrade ?? ''`) và gửi `jobGrade: data.jobGrade \|\| undefined`; thêm cột `jobGradeName` + bộ lọc `jobGrade` ở danh sách |

### 4.6 Hiển thị lỗi bằng tiếng Việt

`message` lỗi của BE là tiếng Anh; `apiErrorMessage(error, fallback)` hiện ưu tiên `message`. Gợi ý thêm helper dịch theo mã máy trong `errors[].message` (chỉ áp dụng khi BE có mã), đặt ở `lib/` (không dùng React):

```ts
const ORG_ERROR_MESSAGES: Record<string, string> = {
  NO_ACCOUNT: 'Nhân viên này chưa có tài khoản nên chưa thể gán vai trò.',
  NO_EMPLOYEE_PROFILE: 'Thành viên chưa có hồ sơ nhân viên. Hãy chọn phòng ban để tạo hồ sơ.',
  INVALID_DEPARTMENT: 'Phòng ban không tồn tại hoặc không còn hoạt động.',
  INVALID_JOB_POSITION: 'Vị trí công việc không tồn tại hoặc không còn hoạt động.',
  INVALID_MANAGER: 'Trưởng phòng phải là nhân viên đang hoạt động của tổ chức.',
  PASSWORD_SAME_AS_EMAIL: 'Mật khẩu không được trùng với email.',
};

export function orgErrorMessage(error: unknown, fallback: string): string {
  if (isAxiosError<ApiResponse<unknown>>(error)) {
    const code = error.response?.data?.errors?.[0]?.message;
    if (code && ORG_ERROR_MESSAGES[code]) return ORG_ERROR_MESSAGES[code];
    if (error.response?.status === 409 || error.response?.status === 403) return fallback;
  }
  return apiErrorMessage(error, fallback);
}
```

Các lỗi 409 thường gặp nên có câu riêng ở dialog tương ứng: còn 1 Owner (`The organization must keep at least one active Owner.`), tự vô hiệu hóa chính mình, hết ghế khi kích hoạt lại, lưu trữ phòng ban còn nhân viên / phòng ban con / vị trí, sửa vị trí đã lưu trữ. Danh sách đầy đủ ở các bảng lỗi mục 3.2, 3.6, 3.7.

### 4.7 Quy tắc hiển thị nên áp dụng

- **Phân biệt 3 loại dòng thành viên:** `kind === 'invitation'` → lời mời; `employeeId == null` → tài khoản chưa có hồ sơ (ẩn tab năng lực/học tập, cho "Đổi phòng ban" để tạo hồ sơ); `email === ''` hoặc đổi vai trò trả `NO_ACCOUNT` → hồ sơ chưa có tài khoản.
- **Nút theo quyền:** đổi vai trò cần `ROLE_ASSIGN_BUSINESS`; vô hiệu hóa/kích hoạt lại cần `USER_LOCK_UNLOCK`; mời/gửi lại/thu hồi cần `USER_CREATE`; sửa cấp bậc cần `JOB_GRADE_MANAGE`. Ẩn "Vô hiệu hóa" với chính mình và với `PLATFORM_ADMIN` (BE vẫn chặn).
- **Ghế:** `seatsUsed` (FE lấy từ `/auth/me`) có thể chưa tính lời mời; số lời mời PENDING lấy từ `GET /members?status=PENDING&pageSize=1` → `totalItems`.
- **Cấp bậc:** luôn hiển thị `jobGradeName` (tên theo tổ chức) thay vì mã `G1/G2/G3`.
- **Chỉ số năng lực:** `coveragePercent === null` → "Chưa đánh giá" (MembersPage đã làm đúng).
- **Lời mời hết hạn:** BE vẫn liệt kê như `PENDING`; có thể so `invitedAt + 7 ngày` để gợi ý "Gửi lại".

### 4.8 Kịch bản kiểm thử thủ công (backend thật)

| # | Tài khoản | Thao tác | Kết quả mong đợi |
|---|-----------|----------|------------------|
| 1 | owner@ | Mở `/enterprise/members` | 3 thành viên seed: owner, manager, employee |
| 2 | owner@ | Mời 1 email mới vai trò MANAGER + 1 email sai | 1 created (có link ở Development), 1 rejected "Email không hợp lệ."; dòng lời mời PENDING ở cuối danh sách |
| 3 | (ẩn danh) | Mở link `/activate/{token}`, đặt mật khẩu ≥12 ký tự | Tạo tài khoản, tự đăng nhập, vào enterprise; link dùng lại → báo hết hạn |
| 4 | owner@ | Chi tiết thành viên vừa kích hoạt → đổi vai trò EMPLOYEE, đổi vị trí | Vai trò, vị trí cập nhật; tab lịch sử có `INVITATION_ACCEPTED`, `ROLE_CHANGED` |
| 5 | owner@ | Vô hiệu hóa thành viên đó (nhập lý do) rồi kích hoạt lại | Trạng thái + lý do hiển thị; người đó bị đăng xuất khi đang dùng; đăng nhập lại khi INACTIVE → 403 |
| 6 | owner@ | Tự hạ vai trò của chính mình xuống EMPLOYEE | 409, giữ nguyên vai trò |
| 7 | owner@ | `/enterprise/departments` → gán trưởng phòng | `managerName`, `headcount`, phân bố cấp bậc đúng; phòng ban cha **không bị mất** (sau khi sửa 4.5-①) |
| 8 | owner@ | `/enterprise/positions` → gán phòng ban + cấp bậc G1 cho ACCOUNTANT | Lọc theo phòng ban/cấp bậc ra đúng; thành viên `employee@` hiện cấp bậc G1 |
| 9 | owner@ | `/enterprise/positions/grades` → đổi tên G1 | Tên mới xuất hiện ở danh sách vị trí, thành viên |
| 10 | owner@ | `/enterprise/access` | 3 vai trò, số người giữ đúng, `assignable = true` |
| 11 | manager@ | Mở `/enterprise/members` hoặc gọi `/roles` | 403; `GET /job-grades` vẫn 200 |
| 12 | employee@ | Gọi bất kỳ API `/members` | 403 |

---

## 5. NĂNG LỰC & NHÂN SỰ (OW-03, OW-10, OW-15, OW-16, OW-19, OW-20, OW-21)

> Nhánh `feature/DT-be1-competency-apis`. Trước đây 7 endpoint dưới đây chỉ có ở mock FE (`services/mock/server/handlers/{workforce,competency,analytics}.ts`), nên với backend thật các màn này trống (`/workforce/{id}` trả 404). Đường dẫn và shape giữ đúng kiểu TS trong `services/{workforce,competency,analytics}.service.ts`; FE không phải đổi code gọi API.

| Endpoint | Quyền | Màn |
|----------|-------|-----|
| `GET /workforce` | `employee.read` | OW-10 (tab Nhân sự), OW-19 |
| `GET /workforce/{employeeId}` | `employee_competency_profile.read` | OW-03 (các tab), OW-20 |
| `GET /competency-profiles/matrix` | `employee_competency_profile.read` | OW-19, MG-04 |
| `GET /competencies/{id}/usage` | `competency.read` | OW-15 |
| `GET /position-requirements/summaries` | `position_requirement.read` | OW-16 |
| `GET /intelligence/analytics/overview` | `skill_gap.read` | OW-21 |
| `GET /intelligence/analytics/competencies` | `skill_gap.read` | OW-21, OW-40 |

**Phạm vi dữ liệu:** mọi số liệu theo nhân viên đi qua `EmployeeScope` — HR/Admin: cả tổ chức; Department Manager: phòng ban của mình; vai trò khác: chính mình. Nhân viên ngoài phạm vi → 404. Không cần migration, không thêm mã quyền.

**"Snapshot mới nhất":** lần tính skill gap gần nhất (`skill_gap_runs`) của mỗi nhân viên. Nhân viên chưa từng tính thì không có snapshot (`hasSnapshot = false`, các chỉ số `null`) và không được tính vào analytics. Tính bằng `POST /intelligence/skill-gaps/calculate` hoặc `calculate-batch`.

### 5.1 GET /workforce — Danh sách nhân sự

```
Query: pageIndex (≥1), pageSize (1–100, mặc định 20), search (họ tên / mã NV),
       departmentId, jobPositionId,
       status   ACTIVE | INACTIVE | TRANSFERRED | ARCHIVED (bỏ trống = ACTIVE + INACTIVE),
       gap      HIGH (có khoảng trống HIGH) | ANY (có khoảng trống) | NONE (đã tính, không thiếu) | UNKNOWN (chưa tính),
       learning OVERDUE (có khóa quá hạn) | ACTIVE (có khóa chưa xong) | NONE (không có khóa đang học)
Giá trị sai (status/gap/learning, pageSize) → 400 Validation failed.
```

`data` = `PagedList<WorkforceRow>`. Mỗi dòng = các field của `EmployeeListItem` (như `GET /employees`) cộng:

| Field | Mô tả |
|-------|-------|
| hasSnapshot | Đã có snapshot skill gap |
| blocker | Lý do không tính được skill gap: `EMPLOYEE_NOT_ACTIVE` / `NO_JOB_POSITION` / `NO_ACTIVE_REQUIREMENT_SET`; `null` khi tính được |
| coveragePercent, gapCount, highCount | Của snapshot mới nhất; `null` khi chưa có snapshot |
| activeCourses, completedCourses, overdueCourses | Phân công khóa học (bỏ CANCELLED): chưa hoàn thành / đã hoàn thành / quá hạn mà chưa hoàn thành |

Thứ tự: nhiều khoảng trống HIGH trước, rồi nhiều khoảng trống, rồi họ tên (collation tiếng Việt). Lọc `gap`/`learning` cần số liệu đã tính nên danh sách được dựng cho cả phạm vi rồi mới phân trang.

### 5.2 GET /workforce/{employeeId} — Hồ sơ năng lực một nhân viên

`{employeeId}` là **employee id** (không phải user id). Ngoài phạm vi / không tồn tại → 404.

| Field | Mô tả |
|-------|-------|
| employee | `EmployeeListItem` |
| summary | `WorkforceRow` (như 5.1) |
| competencies[] | Mọi năng lực ACTIVE của tổ chức có mapping Thông tư 02/2025, cộng năng lực vị trí yêu cầu hoặc nhân viên đang giữ. `{ competencyId, frameworkCode, name, categoryName, categorySortOrder, currentLevel (null = chưa xác nhận), requiredLevel (0 = vị trí không yêu cầu), source, confirmedAt, note }`; sắp theo miền rồi mã TT02 (1.2 trước 1.10) |
| skillGap | `{ runId, generatedAt, requirementSetVersionNo, summary, items }` của snapshot mới nhất (giống `GET /intelligence/skill-gaps/{runId}`); `null` nếu chưa tính |
| recommendations | Luôn `[]` — gợi ý khóa học lấy qua `GET /intelligence/recommendations?employeeId=` (tab Khoảng trống đã gọi API này) |
| learning[] | Phân công khóa học (bỏ CANCELLED), mới nhất trước — cùng shape `AssignmentRow` của `GET /course-assignments` |
| evidence[] | Mức đang xác nhận của từng năng lực: `{ competencyId, competencyName, frameworkCode, level, source, confirmedAt, note }`, mới nhất trước |
| tasks[] | Nhiệm vụ thực tế (bỏ CANCELLED): `{ id, title, description, dueDate, status, competencyIds }` — status `ASSIGNED / SUBMITTED / NEEDS_REVISION / PASSED / FAILED` |
| submissions[] | Bài nộp: `{ id, taskTitle, content (ghi chú hoặc link đầu tiên), status, submittedAt, evaluatorName }` — status `EVALUATED` (đạt) / `REJECTED` (cần sửa hoặc không đạt) / trạng thái bài nộp khi chưa chấm |
| assessments[] | Lần làm bài đã nộp: `{ id, assessmentId, courseTitle, score, totalQuestions, correctAnswers, passed, submittedAt }` |
| certificates[] | `{ id, certificateCode, courseTitle, issueDate, expiryDate, status }` |

`source` của mức năng lực: `MIGRATION` (dữ liệu ban đầu), `TASK` (từ nhiệm vụ thực tế), `MANUAL` (Owner xác nhận tay).

### 5.3 GET /competency-profiles/matrix — Ma trận năng lực

```
Query: departmentId, jobPositionId, jobGrade (G1|G2|G3, sai → 400), categoryId (chỉ cột của miền này), search
```

| Field | Mô tả |
|-------|-------|
| categories[] | `{ id, code, name, sortOrder }` — các miền có cột |
| competencies[] | Cột: năng lực ACTIVE có mapping TT02 `{ id, code, frameworkCode, name, categoryId }`, theo miền rồi mã |
| employees[] | Nhân viên ACTIVE trong phạm vi, theo họ tên: `{ employeeId, employeeCode, fullName, departmentId, departmentName, jobPositionId, jobPositionName, jobGrade, coveragePercent (snapshot mới nhất, null nếu chưa tính), totalGaps (số cột current < required), cells }` |
| cells | Object theo competency id: `{ currentLevel (0 = chưa xác nhận), requiredLevel (0 = không yêu cầu), gap = max(0, required − current), evidenceSource, evidenceStatus (CONFIRMED / NONE), confirmedAt }` |

### 5.4 GET /competencies/{id}/usage — Năng lực được dùng ở đâu

Năng lực không thuộc tổ chức → 404.

| Field | Mô tả |
|-------|-------|
| positions[] | Vị trí ACTIVE có bộ yêu cầu ACTIVE chứa năng lực: `{ positionId, positionName, requiredLevel, isMandatory, weightPercent, employees (nhân viên ACTIVE trong phạm vi) }` |
| courses[] | Khóa PUBLISHED (bản mới nhất của mỗi mã) dạy năng lực: `{ id, code, title, level (target_level), assigned (phân công chưa hủy) }` |
| levelDistribution | `{ "0": n, "1": n, "2": n, "3": n }` — nhân viên ACTIVE trong phạm vi theo mức xác nhận |
| employeesWithGap[] | Nhân viên ACTIVE trong phạm vi có mức < mức vị trí yêu cầu: `{ employeeId, fullName, email, departmentName, jobPositionName, jobGrade, currentLevel, requiredLevel, gap }`, gap lớn trước |

### 5.5 GET /position-requirements/summaries — Tình trạng yêu cầu theo vị trí

Mảng, mỗi vị trí chưa ARCHIVED (theo mã): `{ jobPositionId, jobPositionCode, jobPositionName, jobGrade, departmentId, departmentName (null nếu chưa gắn phòng ban), employeeCount (nhân viên ACTIVE), activeSet, draftSet, totalVersions, status }`.

- `activeSet` / `draftSet`: `{ id, versionNo, effectiveFrom, activatedAt, competencyCount }` hoặc `null` (draft lấy bản mới nhất).
- `status`: `ACTIVE` (có bộ đang áp dụng) / `DRAFT` (chỉ có nháp) / `NOT_CONFIGURED`.
- Không có `changeReason` (bảng `position_requirement_sets` không có cột này).

### 5.6 GET /intelligence/analytics/overview — Tổng quan khoảng trống

```
Query: groupBy department (mặc định) | position | grade (sai → 400), departmentId, jobPositionId, jobGrade
```

`data = { groupBy, totals, groups[] }`. `totals` và mỗi nhóm có `{ employees, averageCoverage, totalGaps, highCount, mediumCount, lowCount, employeesWithHigh }` tính trên snapshot mới nhất của nhân viên ACTIVE trong phạm vi. Nhóm: `{ id, name }` + chỉ số — phòng ban/vị trí ACTIVE hoặc cấp bậc G1–G3 (tên theo cấu hình tổ chức, mục 3.5); bỏ nhóm không có ai được phân tích; độ đáp ứng thấp nhất trước.

### 5.7 GET /intelligence/analytics/competencies — Khoảng trống theo năng lực

Cùng bộ lọc (trừ `groupBy`). Mảng `{ competencyId, frameworkCode, name, categoryName, employeesRequired, employeesWithGap, highCount, mediumCount, lowCount, averageRequiredLevel, averageCurrentLevel (chưa xác nhận tính là 0) }`, nhiều HIGH trước, rồi nhiều người thiếu, rồi mã TT02.

### 5.8 Kiểm thử

- `tests/DigiTalent.Tests/Organization/WorkforceTests.cs`, `Competency/CompetencyInsightTests.cs`, `Intelligence/SkillGapAnalyticsTests.cs` (PostgreSQL), `Organization/WorkforceValidatorTests.cs`.
- Seed Development sau `POST /intelligence/skill-gaps/calculate-batch`: `employee@` (Kế toán) có 21 năng lực yêu cầu, 15 khoảng trống, 4 HIGH, độ đáp ứng 62.03% — khớp spec `docs/specs/2026-09-29-tt02-position-competency-matrix.md` §8.

---

## 6. ĐÁNH GIÁ SAU HỌC — BÀI ĐÁNH GIÁ (G2 + G3)

Spec `docs/specs/2026-12-07-post-learning-assessment.md` §20, schema v3.18, migration `AddPostAssessmentPapers`. Mọi route có tiền tố `api/v1`. Tổ chức dùng thử chưa mua khóa → 403 (`PostAssessmentAccess.TrialLockedMessage`); danh sách của nhân viên khi đó trả mảng rỗng.

### 6.1 Soạn bài và giao bài — `post-assessments/tasks/{taskId}` (`post_assessment.task.manage`)

Người gọi phải đang phụ trách nhiệm vụ (trưởng phòng của bộ phận, hoặc owner với nhiệm vụ "Các trưởng phòng" / đã tiếp quản); ngoài phạm vi → 404.

| Method | Route | Body | Trả về |
|---|---|---|---|
| GET | `/paper` | — | `{ paper (null khi chưa có), campaignId, campaignName, taskTitle, criteria, courses, canEdit }` |
| GET | `/paper/sources` | — | `{ presets[{code, title, description, sectionKinds}], copies[{id, title, campaignName, departmentName, sectionKinds, updatedAt}] }` (30 bài gần nhất) |
| GET | `/paper/course-questions` | — | câu ôn tập của các khóa trong đợt, theo khóa: `{ courseCode, courseTitle, locked, questions[] }` (`locked` = người gọi chưa học xong khóa, không có đáp án) |
| POST | `/paper` | `{ source: BLANK\|PRESET\|COPY, presetCode?, copyFromId?, replace }` | `PaperDto` |
| PUT | `/paper` | `{ title, instructions }` | `PaperDto` |
| POST | `/paper/sections` | `{ kind, index? }` | `PaperDto` |
| PUT | `/paper/sections/{sectionId}` | `{ title, prompt, settings, questions?, rubric? }` | `PaperDto` |
| PUT | `/paper/sections/{sectionId}/position` | `{ toIndex }` | `PaperDto` |
| POST | `/paper/sections/{sectionId}/remove` · `/restore` | — | `PaperDto` |
| POST | `/paper/sections/{sectionId}/material` | multipart, trường `file` (audio / video của tình huống, file mẫu) | `PaperDto` |
| POST | `/paper/sections/{sectionId}/material/remove` | — | `PaperDto` |
| POST | `/assignments` | `{ employeeIds, dueDate: "yyyy-MM-dd" }` | `{ assignedCount }` |
| POST | `/assignments/{assignmentId}/reopen` | `{ until: "yyyy-MM-dd", reason }` | danh sách bài đã giao |
| POST | `/assignments/{assignmentId}/cancel` | `{ reason }` | danh sách bài đã giao |
| GET | `/assignments/{assignmentId}/submission` | — | `{ assignment, campaignName, paperTitle, sections, answers[{sectionId, text, autoPoints, maxPoints, choices[{questionId, optionId, isCorrect, points}], files[]}], previousId, nextId }` |

- `PaperDto` = `{ id, taskId, title, instructions, locked, canEdit, totalPoints, sections[], problems[], updatedAt }`.
- Một section = `{ id, kind, title, prompt, settings, material, questions[{id, competencyId, text, points, options[{id, text, isCorrect}]}], rubric[{id, competencyId, title, description, maxPoints}], points }`.
- `kind` ∈ `MULTIPLE_CHOICE`, `ESSAY`, `FILE_UPLOAD`, `VIDEO_PRESENTATION`, `AUDIO_SCENARIO`, `VIDEO_SCENARIO`.
- `settings` = `{ answerMode: CHOICE|TEXT|FILE|VIDEO|AUDIO, documentTypes[WORD|PDF|EXCEL|POWERPOINT|IMAGE], maxFiles 1–5, source: CAMERA|SCREEN|BOTH, maxMinutes 1–30, allowUpload }`; server chỉ giữ trường hợp với khối.
- `GET /post-assessments/tasks/{taskId}` (G1) thêm `paper` (`PaperSummaryDto`: `{id, title, locked, totalPoints, sectionKinds, problemCount}`) và `assignments[]` (`{id, employeeId, fullName, employeeCode, departmentName, positionName, status, assignedAt, dueAt, reopened, overdue, startedAt, submittedAt, cancelReason, isSelf}`); danh sách nhiệm vụ thêm `assignedCount`, `submittedCount`.

### 6.2 Nhân viên làm bài — `me/post-assessments` (`task.read` để xem, `task.submit` để làm)

| Method | Route | Body | Ghi chú |
|---|---|---|---|
| GET | `` | — | `[{id, title, campaignName, status, assignedAt, dueAt, reopened, overdue, submittedAt, cancelReason, sectionKinds}]`; bài đã thu hồi không có trong danh sách |
| GET | `/{assignmentId}` | — | `{ …, instructions, objective, assignedByName, canAnswer, sections, answers }`; `sections` rỗng cho tới khi bắt đầu |
| POST | `/{assignmentId}/start` | — | ASSIGNED → IN_PROGRESS |
| POST | `/{assignmentId}/sections/{sectionId}/files` | multipart, trường `file` | file tài liệu, hoặc video / audio có sẵn khi `allowUpload` |
| POST | `/{assignmentId}/files/{fileId}/remove` | — | bỏ file / bản ghi (nội dung bị xóa khỏi kho) |
| POST | `/{assignmentId}/sections/{sectionId}/recordings` | `{ tracks: [{ kind: CAMERA\|SCREEN\|AUDIO, contentType }] }` | mở một lần quay; trả `[{id, kind, takeNo}]` |
| PUT | `/{assignmentId}/files/{fileId}/chunks/{seq}` | thân nhị phân, ≤ 16 MB | mẩu thứ `seq`, từ 0, đúng thứ tự |
| POST | `/{assignmentId}/files/{fileId}/end` | `{ chunkCount, durationMs }` | đóng bản ghi |
| POST | `/{assignmentId}/submit` | `{ answers: [{ sectionId, text?, choices?: { questionId: optionId } }] }` | nộp một lần; chấm trắc nghiệm ngay |

### 6.3 Mở file — `GET post-assessments/files/{fileId}/content?exp=&sig=`

Không cần token. Link có chữ ký HMAC và hạn dùng, chỉ có trong các DTO ở trên (`material.url`, `files[].url`). Hỗ trợ range request để tua audio / video. Link hết hạn → 403, tải lại trang để có link mới.

### 6.4 Mã lỗi (`errors[0].message`)

| Nhóm | Mã |
|---|---|
| Soạn bài | `PAPER_EXISTS`, `PAPER_LOCKED`, `PRESET_INVALID`, `SOURCE_INVALID`, `TOO_MANY_SECTIONS`, `SECTION_KIND_INVALID`, `SECTION_SETTINGS_INVALID`, `CRITERION_NOT_IN_CAMPAIGN`, `QUESTION_INVALID`, `RUBRIC_INVALID` |
| Bài chưa đủ (`problems[].code`, và `PAPER_INCOMPLETE` khi giao) | `NO_SECTION`, `PROMPT_MISSING`, `QUESTION_MISSING`, `MATERIAL_MISSING`, `RUBRIC_MISSING`, `CRITERION_NOT_COVERED` |
| Giao bài | `ASSIGN_WINDOW_CLOSED`, `TASK_DUE_OUTSIDE_CAMPAIGN`, `SELF_ASSESSMENT`, `DUPLICATE_ASSIGNMENT`, `EMPLOYEE_NOT_IN_DEPARTMENT`, `COURSE_NOT_COMPLETED`, `REOPEN_INVALID`, `ALREADY_SUBMITTED`, `ASSIGNMENT_CANCELLED`, `NOT_SUBMITTED` |
| File | `FILE_TYPE_NOT_ALLOWED`, `FILE_CONTENT_MISMATCH`, `FILE_TOO_LARGE`, `TOO_MANY_FILES`, `UPLOAD_NOT_ALLOWED` |
| Ghi hình, ghi âm | `NOT_STARTED`, `RECORDING_NOT_ALLOWED`, `RECORDING_TRACKS_INVALID`, `RECORDING_TYPE_INVALID`, `RECORDING_CLOSED`, `CHUNK_OUT_OF_ORDER`, `CHUNK_TOO_LARGE`, `CHUNK_EMPTY`, `RECORDING_EMPTY`, `RECORDING_NOT_FINISHED`, `RECORDING_TOO_LONG` |
| Nộp bài | `ANSWER_MISSING`, `FILE_REQUIRED`, `RECORDING_REQUIRED`, `SUBMISSION_CLOSED`, `CAMPAIGN_NOT_OPEN`, `ALREADY_SUBMITTED` |

### 6.5 Kiểm thử

- `tests/DigiTalent.Tests/PostAssessment/PostAssessmentPaperTests.cs` (InMemory) và `PostAssessmentPaperPersistenceTests.cs` (PostgreSQL, cần `DIGITALENT_TEST_POSTGRES_CONNECTION`).
- Thủ công:
  1. Đăng nhập `owner@`, mở một đợt cho bộ phận Sale.
  2. `sale.head@` vào MG-15, soạn bài từ mẫu "Thuyết trình bằng video" rồi giao cho một người.
  3. Người đó đăng nhập, vào "Bài đánh giá", quay video, tải file rồi nộp.
  4. `sale.head@` mở "Xem bài nộp".

---

## 7. ĐÁNH GIÁ SAU HỌC — CHẤM, CÔNG BỐ, HỖ TRỢ, BÁO CÁO (G4–G6)

Spec `docs/specs/2026-12-07-post-learning-assessment.md` §21, schema v3.19 `docs/database/DigiTalent_AI_Canonical_v3_19.sql`, migration `20261218155454_AddPostAssessmentGrading`. Mọi route có tiền tố `api/v1`. Mã lỗi nằm trong `errors[0].message`. Tổ chức dùng thử chưa mua khóa → 403 (`PostAssessmentAccess.TrialLockedMessage`).

### 7.1 Quyền

`[HasPermission(a, b)]` = có một trong hai quyền là đủ. Mọi key nằm trong `Permissions.PostAssessment.*` (FE `PERMISSIONS` trong `hooks/use-permission.ts`).

| Key | OWNER | MANAGER | RND | MENTOR | PLATFORM_ADMIN |
|---|---|---|---|---|---|
| `post_assessment.paper.manage` (soạn bài, cùng các route `tasks/{taskId}/paper*` của §6.1) | ✓ | ✓ | ✓ | ✓ | |
| `post_assessment.grade` (bàn chấm, duyệt, trả lại) | ✓ | ✓ | ✓ | ✓ | |
| `post_assessment.support.request` (gửi, hủy yêu cầu hỗ trợ) | ✓ | ✓ | | | |
| `post_assessment.support.handle` (nhận, xong, trả lại, từ chối) | | | ✓ | ✓ | |
| `post_assessment.report.read` (báo cáo, xuất Excel) | ✓ | ✓ | | | |
| `platform.assessment_support.manage` (PA-20: phân công mentor) | | | | | ✓ |

- Các route bài của §6.1 giờ là `[HasPermission(task.manage, paper.manage)]`. R&D / mentor chỉ vào được bài của nhiệm vụ mà họ đã nhận yêu cầu **soạn bài**; ngoài phạm vi → 404.
- `publish`, `skip`, `reviewer` vẫn cần `post_assessment.task.manage` (OWNER, MANAGER) và chỉ người đang phụ trách nhiệm vụ mới gọi được.

### 7.2 Bàn chấm — `post-assessments/grading` (`post_assessment.grade`)

| Method | Route | Body | Trả về |
|---|---|---|---|
| GET | `/queue?bucket=&taskId=` | — | `GradingQueueDto` |
| GET | `/{assignmentId}` | — | `GradingSheetDto` |
| POST | `/{assignmentId}/ai-review` | `{ sectionId }` | `GradingAiReviewDto` (gợi ý điểm, không lưu vào phiếu) |
| PUT | `/{assignmentId}/evaluation` | `EvaluationInput` | `GradingSheetDto` (lưu nháp) |
| POST | `/{assignmentId}/evaluation/complete` | `EvaluationInput` | `GradingSheetDto` |
| POST | `/{assignmentId}/evaluation/approve` | `{ countsAsEvidence, revision? }` | `GradingSheetDto` |
| POST | `/{assignmentId}/evaluation/return` | `{ note, revision? }` | `GradingSheetDto` |

**Hàng đợi.**

- `GradingQueueDto` = `{ items[], toGrade, toApprove, withReviewer, awaiting, graded, published }`. Số đếm tính trên toàn bộ hàng đợi, không theo `bucket`.
- `bucket`: `TO_GRADE`, `TO_APPROVE`, `WITH_REVIEWER`, `AWAITING`, `GRADED`, `PUBLISHED`. Bỏ trống thì trả mọi bài trừ `PUBLISHED`. Giá trị khác → 400 `BUCKET_INVALID`.
- Một item = `{ assignmentId, taskId, campaignId, campaignName, taskTitle, organizationName, fullName, departmentName, paperTitle, bucket, evaluationStatus, score, verdict, reviewerName, submittedAt, reviewDueAt, reviewOverdue }`. `score` và `verdict` là null khi phiếu còn là nháp.
- Cách xếp bài vào bucket:

| Tình trạng | Bucket |
|---|---|
| Bài PASSED / FAILED (đã công bố) | `PUBLISHED` |
| Phiếu FINAL, chưa công bố | `GRADED` |
| Phiếu AWAITING_APPROVAL, người gọi phụ trách nhiệm vụ | `TO_APPROVE` |
| Phiếu AWAITING_APPROVAL, người gọi là người chấm bên ngoài | `AWAITING` |
| Người chấm là R&D / mentor khác người gọi | `WITH_REVIEWER` |
| Còn lại | `TO_GRADE` |

**Ai mở được một bài.**

- Người phụ trách nhiệm vụ, và owner (xem mọi bài của công ty).
- Người chấm bên ngoài (R&D / mentor) được chọn cho bài đó.
- R&D / mentor đã chấm bài đó vẫn xem lại được tới khi đợt kết thúc (Q26).
- Người khác → 404. Bài của chính mình → 403. Đợt còn nháp → 404.

**`GradingSheetDto`.**

- `person` = `{ assignmentId, employeeId, fullName, employeeCode, departmentName, positionName, status, dueAt, submittedAt }`.
- `taskId, taskTitle, campaignId, campaignName, passPercent, reviewDueAt, paperTitle, sections, answers, totalPoints, autoPoints`. `sections` và `answers` giống `submission` ở §6.1.
- `criteria[]` = `{ competencyId, competencyCode, competencyName, categoryId, domainNumber, domainName, targetLevel, rubric, earned, max, percent, suggestedLevel }`. `earned` / `max` = điểm các câu trắc nghiệm và mục bảng điểm đo tiêu chí đó.
- `domains[]` = `{ categoryId, number, name, maxLevel, survey, afterCourse, required }`: ba mốc của §9 cho mỗi lĩnh vực có tiêu chí.
- `evaluation` (null khi chưa chấm) = `{ id, status, revision, overallScore, verdict, countsAsEvidence, feedback, returnNote, graderName, gradedByOutside, approvedByName, approvedAt, evaluatedAt, publishedAt, scores[{rubricItemId, points, aiPoints, comment}], criteria[{competencyId, achievedLevel, score, comment, confirming}], domains[{categoryId, achievedLevel}] }`.
- `aiReviews[]` = `{ sectionId, items[{rubricItemId, points, reason}], summary, model, reviewedAt }`; `aiSectionIds` = các khối AI gợi ý được; `aiConfigured`.
- `canGrade`, `canApprove`, `isHandler`, `externalReviewerName`, `previousId`, `nextId`.

**`EvaluationInput`** (dùng chung cho lưu nháp và hoàn tất):

```json
{
  "revision": 3,
  "scores":   [{ "rubricItemId": "…", "points": 4, "comment": "…" }],
  "criteria": [{ "competencyId": "…", "achievedLevel": 2, "comment": "…" }],
  "domains":  [{ "categoryId": "…", "achievedLevel": 2 }],
  "verdict": "PASSED",
  "countsAsEvidence": true,
  "feedback": "…"
}
```

- `revision` = số `evaluation.revision` đã đọc. Phiếu đã đổi từ lúc đó → 409 `EVALUATION_CHANGED`. Không gửi thì không kiểm tra.
- Giới hạn: `comment` ≤ 2000, `feedback` ≤ 4000, `note` ≤ 1000 ký tự.
- `verdict` chỉ nhận `PASSED` hoặc `FAILED` (`VERDICT_INVALID`).

**Cách tính (`GradingMath`).**

- Điểm tổng (%) = (điểm máy chấm + điểm người chấm) / tổng điểm bài, làm tròn 2 chữ số (away from zero).
- Mức gợi ý của tiêu chí = mức cần đạt nếu % của tiêu chí ≥ ngưỡng đạt, ngược lại mức cần đạt − 1.
- Mức gợi ý của lĩnh vực = mức thấp nhất của các tiêu chí thuộc lĩnh vực đó.
- Mức ghi thành minh chứng = min(mức đạt của tiêu chí, mức chốt của lĩnh vực).

**Luồng phiếu.**

| Ai gọi `complete` | Phiếu | Bài | Thông báo |
|---|---|---|---|
| Người phụ trách nhiệm vụ | `FINAL` | `GRADED` | — |
| R&D / mentor (người chấm bên ngoài) | `AWAITING_APPROVAL` | giữ `SUBMITTED` | `POST_ASSESSMENT_APPROVAL_NEEDED` cho người phụ trách |

- `approve` (chỉ người phụ trách nhiệm vụ, phiếu đang AWAITING_APPROVAL): phiếu → FINAL, bài → GRADED. Người duyệt quyết định `countsAsEvidence` và đứng tên kết quả (`approvedByName`).
- `return` (chỉ người phụ trách): phiếu về DRAFT với `returnNote`; người chấm nhận `POST_ASSESSMENT_RETURNED`.
- Phiếu FINAL hay AWAITING_APPROVAL thì không lưu được nữa (`EVALUATION_FINAL`, `EVALUATION_AWAITING_APPROVAL`). Sau khi công bố, mọi thao tác → `RESULTS_PUBLISHED`.

**AI gợi ý điểm** (`ai-review`).

- Chỉ cho khối trả lời bằng chữ có bảng điểm; khối khác → 400 `AI_NOT_APPLICABLE`.
- Gửi Gemini đề, bảng điểm, mức cần đạt và câu trả lời. Tên, email, mã nhân viên trong câu trả lời được thay bằng `[Người làm bài]`. Không gửi tên doanh nghiệp, bộ phận, vị trí.
- Kết quả lưu ở `task_section_responses.ai_review` và được dùng lại khi `ai_input_hash` không đổi.
- Không có key → `AI_NOT_CONFIGURED`; AI lỗi hoặc không còn mục nào khớp → `AI_UNAVAILABLE`. Không bao giờ điền điểm thay người chấm.
- nginx cho `/api/v1/post-assessments/grading/{id}/ai-review` 150 s.

### 7.3 Công bố, bỏ qua, chọn người chấm — `post-assessments/tasks/{taskId}` (`post_assessment.task.manage`)

| Method | Route | Body | Trả về |
|---|---|---|---|
| POST | `/publish` | — | `{ passed, failed, expired, evidences, campaignClosed }` |
| POST | `/skip` | `{ reason }` (10–500 ký tự, có chữ) | chi tiết nhiệm vụ |
| PUT | `/reviewer` | `{ reviewerUserId \| null, assignmentIds[] }` | `List<AssignmentDto>` |

**Công bố** (một lần cho cả nhiệm vụ):

- Chặn khi còn bài đã nộp chưa có phiếu FINAL, còn phiếu chờ duyệt, hoặc còn người chưa nộp mà vẫn trong hạn (kể cả hạn mở lại) → 409 `RESULTS_NOT_READY`, câu báo lỗi kể các chỗ còn thiếu.
- Bài chưa nộp → `EXPIRED`. Bài GRADED → `PASSED` / `FAILED` theo kết luận.
- Bài PASSED và `countsAsEvidence` → mỗi tiêu chí đạt thành minh chứng `PRACTICAL_TASK` đã xác nhận ở mức `GradingMath.EvidenceLevel`. Minh chứng chỉ nâng `employee_competency_profiles`, không bao giờ hạ. Minh chứng xác nhận cũ của năng lực đó thành SUPERSEDED. Audit `COMPETENCY_LEVEL_CONFIRMED`.
- Nhân viên nhận `POST_ASSESSMENT_PUBLISHED`.
- Đợt tự đóng (CLOSED) khi mọi nhiệm vụ đã công bố, bỏ qua hoặc hủy. Job `PostAssessmentScheduler.CloseFinishedAsync` cũng đóng các đợt như vậy.

**Bỏ qua:** chỉ nhiệm vụ OPEN chưa giao bài cho ai (OPEN → SKIPPED, lý do lưu ở `skipReason`).

**Người chấm:**

- `reviewerUserId` = người phụ trách, hoặc R&D / mentor đang nhận **chấm bài** của nhiệm vụ này. `null` = trả về người phụ trách.
- `assignmentIds` rỗng = mọi bài còn phải chấm.
- Bài đã chấm xong hay đang chờ duyệt thì không đổi được người chấm (`REVIEWER_LOCKED`).

**Trường mới.**

- Chi tiết nhiệm vụ (`GET /post-assessments/tasks/{taskId}`): `canPublish`, `publishBlockers { ungraded, awaitingApproval, stillOpen, any }`, `canSkip`, `researchAvailable` (= người gọi phụ trách nhiệm vụ và doanh nghiệp có R&D phụ trách).
- Nhiệm vụ trong danh sách: `gradedCount`, `publishedAt`, `skipReason`.
- Bài đã giao (`AssignmentDto`): `evaluationStatus`, `score`, `verdict`, `reviewerUserId`, `reviewerName`, `publishedAt`. Trạng thái thêm `GRADED`, `PASSED`, `FAILED`, `EXPIRED`.

### 7.4 Kết quả cho nhân viên — `me/post-assessments/{assignmentId}`

- Trước khi công bố, nhân viên thấy bài GRADED là `SUBMITTED` (`MyPaperResult.PublicStatus`); không lộ điểm hay phiếu nháp.
- `MyPaperDetail.result` (`MyPaperResultDto`) chỉ có khi bài PASSED / FAILED và đã công bố:
  - `{ overallScore, passPercent, verdict, feedback, publishedAt }`;
  - `sections[{ sectionId, kind, title, earned, maxPoints, scores[{title, points, maxPoints, comment}] }]`;
  - `criteria[{ competencyCode, competencyName, domainNumber, domainName, targetLevel, achievedLevel, comment, confirmed, confirmedLevel }]`.
- Không bao giờ trả đáp án đúng của câu trắc nghiệm.

### 7.5 Nhờ R&D / mentor — `post-assessments/support-requests`

| Method | Route | Quyền | Body |
|---|---|---|---|
| GET | `?taskId=` | `support.request` hoặc `support.handle` | — |
| POST | `` | `support.request` | `{ taskId, target: RND\|MENTOR, wantsCompose, wantsGrading, message }` (`message` 10–2000) |
| POST | `/{id}/cancel` | `support.request` | `{ note }` |
| POST | `/{id}/accept` | `support.handle` | — |
| POST | `/{id}/complete` | `support.handle` | `{ note }` |
| POST | `/{id}/return` | `support.handle` | `{ note }` |
| POST | `/{id}/decline` | `support.handle` | `{ note }` |

- `SupportRequestDto` = `{ id, campaignId, campaignName, taskId, taskTitle, organizationName, target, wantsCompose, wantsGrading, message, status, requestedByName, handlerUserId, handlerName, createdAt, assignedAt, acceptedAt, resolvedAt, resolutionNote, submitDueAt, reviewDueAt, papersToGrade, papersLeft, actions[] }`.
- `actions` ∈ `CANCEL`, `ACCEPT`, `COMPLETE`, `RETURN`, `DECLINE`, `ASSIGN_MENTOR`: chỉ những việc người gọi làm được lúc này.
- Một yêu cầu luôn gắn với **một** nhiệm vụ. Mỗi nhiệm vụ chỉ có một yêu cầu chưa xong cho mỗi bên (`SUPPORT_REQUEST_OPEN`).
- Gửi tới R&D chỉ khi doanh nghiệp có R&D phụ trách (`RND_NOT_AVAILABLE`). Nhờ soạn bài khi bài đã giao → `PAPER_LOCKED`.

| Trạng thái | Từ đâu |
|---|---|
| `OPEN` | Vừa gửi |
| `ASSIGNED` | Platform Admin phân công mentor (chỉ yêu cầu MENTOR) |
| `IN_PROGRESS` | R&D nhận từ OPEN; mentor nhận từ ASSIGNED |
| `DONE` | `complete` từ IN_PROGRESS. Nhờ soạn: bài phải có và không còn lỗi (`PAPER_MISSING`, `PAPER_INCOMPLETE`). Nhờ chấm: không còn bài phải chấm và không còn phiếu chờ (`SUPPORT_WORK_PENDING`) |
| `OPEN` (trả lại) | `return` từ ASSIGNED hoặc IN_PROGRESS |
| `DECLINED` | R&D từ chối từ OPEN, hoặc Platform Admin từ chối từ OPEN / ASSIGNED; phải có lý do (`REASON_REQUIRED`) |
| `CANCELLED` | Người gửi hủy; hoặc đợt bị hủy |

- Thông báo: `POST_ASSESSMENT_SUPPORT_REQUESTED` (R&D / Platform Admin), `_SUPPORT_ASSIGNED` (mentor), `_SUPPORT_UPDATED` (người gửi).

### 7.6 PA-20 — `platform/assessment-support` (`platform.assessment_support.manage`)

| Method | Route | Body | Trả về |
|---|---|---|---|
| GET | `?status=` | — | `{ items: SupportRequestDto[], mentors[{userId, name, openRequests}] }` |
| PUT | `/{id}/mentor` | `{ mentorUserId }` | `SupportRequestDto` (từ OPEN hoặc ASSIGNED) |
| POST | `/{id}/decline` | `{ note }` | `SupportRequestDto` |

Chỉ có yêu cầu gửi tới MENTOR, không có dữ liệu nhân viên (Q26). Người không phải mentor đang hoạt động → `MENTOR_INVALID`.

### 7.7 Báo cáo — `post-assessments/campaigns/{id}` (`post_assessment.report.read`)

| Method | Route | Trả về |
|---|---|---|
| GET | `/report?departmentId=&positionId=&categoryId=&includeUnpublished=` | `PostAssessmentReportDto` |
| GET | `/report.xlsx` (cùng bộ lọc) | file `danh-gia-sau-hoc_{slug}_{yyyyMMdd-HHmm giờ VN}.xlsx` |

- Phạm vi giống `GET campaigns/{id}`: owner xem cả công ty (`scope` = "Toàn công ty"); trưởng phòng xem các nhiệm vụ mình phụ trách (`scope` = "Bộ phận: …"); đợt nháp hay đợt không có nhiệm vụ của mình → 404. Không có mã lỗi riêng.
- Một bài có kết quả khi phiếu FINAL có kết luận và đã công bố, hoặc `includeUnpublished=true`.
- `categoryId` chỉ thu hẹp `criteria` và `domainLevels`.
- `PostAssessmentReportDto`:
  - bộ lọc đang dùng và lựa chọn: `departments`, `positions`, `domains` (`{id, name, number?}`), `scope`, `includeUnpublished`, `generatedAt`;
  - tổng: `eligible, assigned, submitted, withResult, passed, failed, notSubmitted, overdue, averageScore`;
  - `progress[]` (C1): mỗi nhiệm vụ `{taskId, title, kind, handlerName, status, eligible, assigned, submitted, graded, passed, failed, notSubmitted, overdue, publishedAt}`;
  - `domainLevels[]` (C2, C6): `{categoryId, number, name, people, surveyed, withRequired, surveyAverage, afterCourseAverage, afterAssessmentAverage, requiredAverage, metAtSurvey, metAfterCourse, metAfterAssessment, higher, same, lower, averageChange}`;
  - `scores[]` (C3): 10 khoảng `{from, to, passed, failed}`;
  - `criteria[]` (C4): `{competencyId, code, name, categoryId, domainNumber, domainName, targetLevel, graded, averageScore, met}`;
  - `needsHelp[]` (C5): các `assignmentId`, xếp theo số tiêu chí thiếu (giảm dần) rồi điểm (tăng dần);
  - `people[]`: mỗi bài `{assignmentId, employeeId, employeeCode, fullName, departmentId, departmentName, positionId, positionName, taskId, taskTitle, stage, overdue, dueAt, reopenedUntil, submittedAt, hasResult, published, publishedAt, score, verdict, countsAsEvidence, paperTitle, assignedByName, gradedByName, approvedByName, criteria[], domains[], needsHelp[], missingCriteria}`.
- `stage` ∈ `ASSIGNED`, `SUBMITTED`, `GRADED`, `PASSED`, `FAILED`, `NOT_SUBMITTED`. `needsHelp` ∈ `FAILED`, `BELOW_LEVEL`, `NOT_SUBMITTED`, `OVERDUE`.
- Xem người sau một biểu đồ: FE lọc `people` (không có route `report/people`).
- File Excel:
  - 5 sheet: Thông tin, Tiến độ bộ phận, Kết quả nhân viên, Theo lĩnh vực, Theo tiêu chí;
  - dòng tiêu đề cố định, có AutoFilter;
  - ô bắt đầu bằng `= + - @` được thêm `'`;
  - không có email, số điện thoại.

### 7.8 Mã lỗi (`errors[0].message`)

| Nhóm | Mã |
|---|---|
| Bàn chấm | `NOT_SUBMITTED`, `NOT_THE_GRADER`, `EVALUATION_CHANGED`, `EVALUATION_ITEM_INVALID`, `SCORE_OUT_OF_RANGE`, `LEVEL_OUT_OF_RANGE`, `VERDICT_INVALID`, `VERDICT_BELOW_PASS`, `EVIDENCE_REQUIRES_PASS`, `EVALUATION_INCOMPLETE` (câu báo lỗi đếm các mục chưa có điểm, mức), `EVALUATION_FINAL`, `EVALUATION_AWAITING_APPROVAL`, `EVALUATION_NOT_AWAITING`, `RESULTS_PUBLISHED`, `CAMPAIGN_NOT_OPEN`, `BUCKET_INVALID` |
| AI | `AI_NOT_APPLICABLE`, `AI_NOT_CONFIGURED`, `AI_UNAVAILABLE` |
| Công bố, bỏ qua | `RESULTS_NOT_READY`, `NOTHING_TO_PUBLISH`, `RESULTS_PUBLISHED`, `CAMPAIGN_NOT_OPEN`, `TASK_HAS_ASSIGNMENTS`, `TASK_NOT_ACTIVE` |
| Người chấm | `TASK_NOT_YOURS`, `REVIEWER_NOT_ALLOWED`, `ASSIGNMENT_INVALID`, `SELF_REVIEW`, `REVIEWER_LOCKED`, `RESULTS_PUBLISHED` |
| Hỗ trợ | `TASK_NOT_YOURS`, `CAMPAIGN_NOT_OPEN`, `RND_NOT_AVAILABLE`, `PAPER_LOCKED`, `SUPPORT_REQUEST_OPEN`, `REASON_REQUIRED`, `SUPPORT_REQUEST_CLOSED`, `SUPPORT_REQUEST_TAKEN`, `PAPER_MISSING`, `PAPER_INCOMPLETE`, `SUPPORT_WORK_PENDING`, `STATUS_INVALID`, `MENTOR_INVALID` |

Ngoài phạm vi → 404; bài của chính mình → 403. Không phụ trách nhiệm vụ: `publish` / `skip` → 403, `reviewer` và gửi yêu cầu hỗ trợ → 409 `TASK_NOT_YOURS`.

### 7.9 Thông báo và audit

- Thông báo mới: `POST_ASSESSMENT_APPROVAL_NEEDED`, `_RETURNED`, `_PUBLISHED`, `_SUPPORT_REQUESTED`, `_SUPPORT_ASSIGNED`, `_SUPPORT_UPDATED`.
- Audit (`POST_ASSESSMENT_` + …): `EVALUATION_COMPLETED`, `EVALUATION_APPROVED`, `EVALUATION_RETURNED`, `PUBLISHED`, `TASK_SKIPPED`, `REVIEWER_CHANGED`, `SUPPORT_REQUESTED`, `SUPPORT_CANCELLED`, `SUPPORT_ACCEPTED`, `SUPPORT_COMPLETED`, `SUPPORT_RETURNED`, `SUPPORT_DECLINED`, `MENTOR_ASSIGNED`; và `COMPETENCY_LEVEL_CONFIRMED` khi công bố nâng mức.
- Xuất Excel không ghi audit (hằng `POST_ASSESSMENT_REPORT_EXPORTED` có nhưng chưa dùng).
- Hủy đợt cũng hủy bài đã nộp và các yêu cầu hỗ trợ chưa xong.

### 7.10 Kiểm thử

- `tests/DigiTalent.Tests/PostAssessment/PostAssessmentGradingTests.cs` (10), `PostAssessmentSupportTests.cs` (6), `PostAssessmentReportTests.cs` (5); `MentorAccessTests`, `ResearchAccessTests` cho các route mới. Bộ PostgreSQL cần `DIGITALENT_TEST_POSTGRES_CONNECTION`.
- Thủ công:
  1. `sale.head@` mở bàn chấm từ MG-15, chấm một bài (thử "AI gợi ý" ở khối tự luận), hoàn tất, rồi công bố nhiệm vụ.
  2. Người làm bài mở lại bài đánh giá và thấy kết quả.
  3. Với một doanh nghiệp có R&D: trưởng phòng "Mời R&D chấm", R&D nhận, chấm, hoàn tất; trưởng phòng duyệt.
  4. `owner@` mở tab Báo cáo của đợt và tải file Excel.

---

## Mapping trạng thái gói dịch vụ (FE ↔ BE)

| FE mock (`SubscriptionStatus`) | BE trả về (`plan.status`) |
|--------------------------------|---------------------------|
| `"active"` | `"ACTIVE"` |
| `"expired"` | `"EXPIRED"` |
| `"payment_required"` | `"PAYMENT_REQUIRED"` |
| — | `"CANCELLED"` |

Trang OW-01 chỉ dùng `plan.name` và `plan.renewsAt`. Nếu nơi khác cần so sánh trạng thái, chuẩn hóa bằng `status.toLowerCase()`.

---

## Khác biệt so với mock cần lưu ý

| Field | Mock | BE | Gợi ý xử lý ở FE |
|-------|------|----|-------------------|
| `recentActivity[].actorName` | luôn có | có thể `null` | `entry.actorName ?? 'Hệ thống'`; sửa kiểu thành `string \| null` |
| `recentActivity[].detail` | có thể có | không trả | không dùng trên OW-01 |
| `plan.code` | không có | có | thêm `code?: string` vào kiểu hoặc bỏ qua |
| `gradeDistribution` | có | chưa trả | giữ optional |

---

## Tài khoản test (seed Development)

Mật khẩu chung: `Admin@1234`.

| Email | Vai trò | Workspace | `GET /organization/overview` | `/members`, `/roles`, `PUT /job-grades` | `GET /job-grades` |
|-------|-----------|------------------------------------|------------------------------|------------------------------------------|-------------------|
| owner@digitalent.ai | OWNER | enterprise | 200 | 200 | 200 |
| platform@digitalent.ai | PLATFORM_ADMIN | platform | 403 | 403 | 403 |
| manager@digitalent.ai | MANAGER | enterprise | 403 | 403 | 200 |
| employee@digitalent.ai | EMPLOYEE | enterprise | 403 | 403 | 403 |

> Quyền mới (`user.*`, `role.*`, `job_grade.*` cho OWNER; `job_grade.read` cho MANAGER) được `DbSeeder` tự thêm khi chạy Development. Môi trường khác cần chạy migration/seed để đồng bộ `role_permissions`.

Seed tạo sẵn cho tổ chức demo: gói `BUSINESS` 50 người dùng, 1 đợt đào tạo `BATCH-Q4-2026` trạng thái `ACTIVE`, `setupCompleted = true`.

---

## Lưu ý quan trọng

1. **Tất cả API đều scoped theo organization**: dữ liệu tự lọc theo org của user đang login.
2. **PLATFORM_ADMIN** chỉ có các quyền nền tảng được gán tường minh; không bypass quyền và không thuộc tổ chức demo.
3. **Date format** trả về ISO 8601: `"2025-10-01T10:00:00+07:00"`.
4. **ID** là UUID (guid), truyền dạng string `"550e8400-e29b-41d4-a716-446655440000"`.
5. **Migration:** nếu trước đây đã tự tạo bằng tay một trong 6 bảng ở mục 2 trên DB local, hãy xóa các bảng đó (hoặc dựng DB mới) trước khi chạy backend, nếu không migration sẽ báo bảng đã tồn tại.
   Mục 3 thêm migration `AddOrganizationStructureAndInvitations` (2 bảng `job_grades`, `member_invitations` + 3 cột); Development tự áp dụng khi start, môi trường khác chạy `dotnet ef database update`.
6. **Swagger** có sẵn tại `http://localhost:5000/swagger` khi chạy Development.
7. **Bảo mật Refresh Token**: Token rotation ở backend đã được đảm bảo nguyên tử (atomic concurrency check). Phía frontend hiện lưu refresh token trong `localStorage` cho môi trường Dev/Demo để hỗ trợ single-flight refresh; với triển khai Production, kiến trúc mục tiêu sẽ chuyển refresh token sang `HttpOnly; Secure; SameSite` cookie kèm Anti-CSRF protection.
