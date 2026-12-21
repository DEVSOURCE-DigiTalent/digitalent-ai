# Rà soát bảo mật và validate: danh sách sửa (2026-12-15)

Nguồn: ba lượt rà soát read-only ngày 2026-12-15 (bảo mật backend, validate backend, frontend). Phần "Kết quả sau khi sửa" ở cuối ghi những gì đã làm và những gì chưa kiểm được.
Plan thực hiện: `docs/superpowers/plans/2026-12-15-security-validation-hardening.md`.

## Ngoài phạm vi (đã quyết định)

- Đổi khóa payOS, mật khẩu SMTP Gmail, chuyển bí mật sang biến môi trường, xóa khỏi lịch sử git: **làm sau**, không nằm trong spec này. Hệ quả cần ghi nhận: `backend/src/DigiTalent.Api/appsettings.json` vẫn chứa giá trị thật cho tới khi làm việc đó.
- Chuyển token từ `localStorage` sang cookie `HttpOnly`: không làm trong đợt này (đổi cả luồng refresh, CSRF, SignalR). Giảm rủi ro bằng cách chặn XSS (mục 4, 5) và thêm CSP (mục 7). Ghi vào danh sách hạn chế của báo cáo.
- Trang đổi mật khẩu thiết kế lại: spec riêng `2026-12-15-change-password-redesign.md`.
- Đo hiệu năng, sao lưu: spec riêng `2026-12-15-performance-ops-evidence.md`.

## Quyết định mặc định (đổi được trước khi làm)

| Quyết định | Giá trị |
|---|---|
| Luật mật khẩu mới (mọi nơi đặt mật khẩu) | 8 đến 72 **byte** UTF-8, không nằm trong danh sách mật khẩu phổ biến, không trùng email. BCrypt cắt từ byte 73 nên 73 đến 128 ký tự hiện nay chỉ là ảo giác an toàn. Mật khẩu cũ dài hơn vẫn đăng nhập được (không đổi luật đăng nhập). |
| Một nguồn danh sách mật khẩu phổ biến | Backend `PasswordPolicy`; frontend `lib/password-policy.ts` có cùng danh sách, một test so khớp hai danh sách bằng file JSON dùng chung `docs/security/common-passwords.json`. |
| `FilesController` | Xóa nếu không có nơi gọi (frontend không gọi). Nếu còn nơi gọi: chỉ cho người có quyền, thư mục cố định theo danh sách cho phép, tải chỉ trong tiền tố của tổ chức mình. |
| Thời hạn lưu bản ghi giám thị | 90 ngày sau khi bài được chấm (theo checklist R5). Cần người dùng xác nhận trước khi làm Task 12 của plan. |

## Yêu cầu

### A. Lỗ hổng đã biết (mức cao)

1. Không còn gói có advisory mức cao khi chạy `dotnet list DigiTalent.sln package --vulnerable --include-transitive` (hiện: `HtmlSanitizer` 8.1.870, `AngleSharp` 0.17.1, `System.Text.Json` 10.0.6). `npm audit --omit=dev --audit-level=high` thoát mã 0 (hiện 11 lỗ hổng: axios, follow-redirects, markdown-it, nanoid, postcss, react-router, react-router-dom, source-map-js, vite, ws, zod).
2. CI chạy hai lệnh quét trên và **fail** khi có mức cao. Frontend chỉ còn một file khóa (`package-lock.json`), bỏ `pnpm-lock.yaml` và `shadcn-ui` khỏi `dependencies`.
3. `FilesController`: người đã đăng nhập không tải được file của tổ chức khác hay đọc file bất kỳ bằng đường dẫn tự đặt; `LocalFileStorageService` từ chối đường dẫn thoát khỏi thư mục gốc (kể cả `C:/...`, `..\\`, `%2e%2e`) bằng `Path.GetFullPath` rồi so tiền tố.
4. Upload tệp của quản trị nền tảng kiểm **nội dung** đầu tệp (magic bytes) khớp loại khai báo: ảnh JPEG/PNG/WEBP, video MP4/WEBM, PDF. Không tin header `Content-Type` một mình. Sai → 400 mã `FILE_CONTENT_MISMATCH`.

### B. Liên kết và HTML

5. `pageUrl` của phản hồi lỗi và `doc.url` của lộ trình khóa học chỉ nhận `http://`, `https://` hoặc đường dẫn bắt đầu bằng một dấu `/` (không phải `//`). Backend từ chối ở `CreateFeedbackValidator` (400); frontend dùng `safeHref()` nên dữ liệu cũ không hợp lệ không thành link bấm được.
6. Mọi chỗ trình soạn quản trị đưa HTML của server vào trang (`BlockCard.tsx`, `FinalEditor.tsx`, `LearnerPreview.tsx`, `ModuleAiPanel.tsx`, `SuggestionBoard.tsx`) đi qua `sanitizeHtml()` dùng DOMPurify với danh sách thẻ và thuộc tính cho phép, không cho `script`, `on*`, `javascript:`.

### C. Lớp bảo vệ truy cập

7. Giới hạn tần suất cho `POST /auth/login`, đặt lại mật khẩu, xác minh email (cùng kiểu chính sách `auth-email`, khóa theo IP; đăng nhập thêm khóa theo email) trả 429. Nginx thêm `limit_req` cho `/api/v1/auth/` và các header: `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` cho phép camera và micro của chính trang (giám thị cần), và `Content-Security-Policy` (bắt đầu ở chế độ `Content-Security-Policy-Report-Only`, bật chặn sau một vòng kiểm tra).
8. Đăng nhập không lộ khác biệt thời gian giữa "không có tài khoản" và "sai mật khẩu": nhánh không có tài khoản vẫn chạy một lần băm giả.

### D. Validate và logic

9. Luật mật khẩu một chỗ (bảng quyết định): `PasswordPolicy` kiểm theo byte, dùng ở lời mời, đặt lại, đổi mật khẩu, đăng ký doanh nghiệp dùng thử (`TrialService`), đăng ký cá nhân (`IndividualCommerceService`).
10. `IndividualCommerceService.StartRegistrationAsync`: họ tên 1 đến 200, email hợp lệ (cùng quy tắc FluentValidation `EmailAddress`) tối đa 255, mật khẩu theo mục 9.
11. `ForgotPassword` có validator (email bắt buộc, hợp lệ, ≤ 255). `Login`, `RefreshToken`, `Logout`: giới hạn độ dài (mật khẩu ≤ 256 chỉ để chặn payload lớn, token ≤ 512).
12. `ExceptionHandlingMiddleware` đổi lỗi PostgreSQL `22001` (chuỗi quá dài) → 400 `VALUE_TOO_LONG`, `23503` (khóa ngoại) → 409 `REFERENCE_CONFLICT`, `23514` (CHECK) → 400 `INVALID_VALUE`; thông báo chung, không lộ tên bảng hay ràng buộc.
13. Xóa mã chết ở bài đánh giá dùng thử: hàm `Essay(...)` trong `SubmitMyTrialAssessmentUseCaseValidator` và ba trường `EssayBasic/Intermediate/Advanced` của Input (kiểm các nơi gọi trước; frontend không gửi nữa).
14. Frontend: form thanh toán kiểm họ tên, email, số điện thoại (cùng luật với `CreateCoursePaymentUseCaseValidator`) trước khi gửi; nhập thành viên từ file chặn file quá 5 MB và dùng cùng quy tắc email với backend; danh sách mật khẩu phổ biến của `validation.ts` lấy từ nguồn chung (mục 9).

### E. Quyền riêng tư giám thị (cần xác nhận)

15. Lưu **sự đồng ý** ghi hình phía server: cột thời điểm đồng ý và phiên bản nội dung trên `proctoring_sessions` (đề xuất `consent_at`, `consent_version`); `StartProctoringSession` từ chối khi thiếu. Ô đồng ý ở frontend gửi kèm khi bắt đầu.
16. Job nền xóa bản ghi video và đoạn (`proctoring_recordings`, file lưu trữ) quá thời hạn lưu, giữ lại nhật ký sự kiện và báo cáo; ghi audit mỗi lần xóa. Thời hạn trong `Proctoring:RetentionDays` (mặc định 90).

### F. Việc chưa kiểm được (không có task code, chỉ ghi vào báo cáo)

- Đối chiếu 129 use case có lọc `OrganizationId` (không có bộ lọc EF toàn cục).
- Hai lỗi R5 chưa tái hiện: "lộ kết quả trước khi công bố" (FE-04.3, FE-04.4) và "Manager đọc lịch sử yêu cầu vị trí" (có quyền `PositionRequirementRead` theo ma trận mặc định). Cần quyết định có gỡ quyền khỏi Manager hay giữ.
- Con số thời hạn token: access token cấu hình 480 phút (8 giờ), không phải 30 phút như bản câu hỏi bảo vệ.

## Tiêu chí hoàn thành

- `dotnet build`, `dotnet test`, `npx tsc -b`, `npm run lint` (0 lỗi), `npx vitest run` đều qua.
- Hai lệnh quét lỗ hổng sạch mức cao, CI có bước quét.
- Mỗi mục 3 đến 16 có ít nhất một test tự động nêu trong plan.
- `curl -I https://<máy chủ>/` hiện đủ header ở mục 7.


## Kết quả sau khi sửa (2026-12-16)

Nhánh `feature/DT-security-validation-password-redesign`, các mục 1 đến 16 đã làm theo từng task, bằng chứng từng task ở `docs/verification/2026-12-15-security-validation-hardening.md`. Số liệu dưới đây chạy lại trên nhánh sau Task 12.

| Kiểm tra | Lệnh | Kết quả |
|---|---|---|
| Gói .NET có lỗ hổng | `dotnet list DigiTalent.sln package --vulnerable --include-transitive` | Cả 5 dự án: "has no vulnerable packages" |
| Gói npm (production) | `npm audit --omit=dev --audit-level=high` | `found 0 vulnerabilities`, thoát mã 0 (trước: 11) |
| CI | `backend-ci.yml` (quét gói, fail khi có High/Critical), `frontend-ci.yml` (`npm audit`) | Đã có bước quét; chưa chạy trên GitHub vì nhánh chưa đẩy |
| Backend | `dotnet test` với PostgreSQL 16 thật | 1458 qua, 0 lỗi, 10 bỏ qua (test cần FFmpeg hoặc MinIO, máy này không có) |
| Frontend kiểu | `npx tsc -b` | 0 lỗi |
| Frontend lint | `npm run lint` | 0 lỗi, 111 cảnh báo (bằng mức nền trước khi sửa) |
| Frontend test | `npx vitest run` | 244 file, 1738 test, tất cả qua |

### Hạn chế đã biết

- **Bí mật trong `appsettings.json`**: khóa payOS và mật khẩu SMTP vẫn nằm trong file và lịch sử git. Việc đổi khóa, chuyển sang biến môi trường và xóa khỏi lịch sử được hoãn theo quyết định của người dùng; cho tới khi làm, coi các giá trị đó là đã lộ.
- **Token ở `localStorage`**: refresh token vẫn lưu ở trình duyệt (chấp nhận cho Dev/Demo). Đã giảm rủi ro bằng DOMPurify, `safeHref` và CSP; chưa đổi sang cookie `HttpOnly` kèm chống CSRF.
- **CSP đang ở chế độ `Content-Security-Policy-Report-Only`** (`docker/nginx/conf.d/default.conf`): trình duyệt ghi vi phạm nhưng không chặn. Cần một vòng duyệt các màn hình chính, sửa vi phạm, rồi đổi sang `Content-Security-Policy`.
- **Các header Nginx, giới hạn tần suất, xóa bản ghi giám thị** đã kiểm bằng test và cấu hình, chưa kiểm trên máy chủ thật: chưa chạy `curl -I` vào môi trường triển khai, job xóa 24 giờ chưa chạy trong API thật, `DeleteAsync` của MinIO chưa chạy với MinIO thật (test MinIO bị bỏ qua khi không có dịch vụ).
- **Mật khẩu**: backend tính theo byte (8 đến 72). Các form mật khẩu ở frontend chưa đếm byte (đếm ký tự); mật khẩu có ký tự nhiều byte có thể qua form nhưng bị backend từ chối với thông báo lỗi.
- **Mật khẩu cũ** dài hơn 72 byte vẫn đăng nhập được (luật đăng nhập không đổi).
- **Bản ghi giám thị cũ** (trước schema v3.17) không có thời điểm đồng ý (`consent_at` null); người chấm chưa thấy thông báo "bản ghi đã hết hạn lưu", chỉ thiếu video.
- **Xuất CSV** ở `PlatformFeedbacksPage` chưa chặn công thức (ô bắt đầu bằng `=`, `+`, `-`, `@`).
- **Mock RBAC** chưa có quyền `feedback.*`; mock chỉ phục vụ demo.
- **Thử nghiệm phụ thuộc môi trường**: 10 test bị bỏ qua khi thiếu FFmpeg hoặc MinIO; hai file test frontend của console quản trị (`PlatformTrialsPage`, `PlatformPages`) từng đỏ khi máy quá tải ở một lượt chạy, đều qua khi chạy riêng và ở lượt chạy đầy đủ cuối.

### Mục F: trạng thái từng việc

- **129 use case có lọc `OrganizationId`**: *chưa kiểm xong*. Đếm bằng grep: 281 lớp use case, 129 file có nhắc `OrganizationId`; không có bộ lọc EF toàn cục (`HasQueryFilter`: 0). 152 use case còn lại có thể dùng `EmployeeScope`, đọc theo khóa của người gọi, hoặc là việc của nền tảng; chưa đọc từng cái nên **chưa khẳng định** chúng an toàn. Không có thay đổi nào ở đây. Cần một lượt rà từng use case, hoặc thêm bộ lọc toàn cục.
- **R5 "lộ kết quả trước khi công bố" (FE-04.3, FE-04.4)**: *chưa tái hiện*, không có thay đổi. Chưa viết test riêng cho việc người dùng thấy kết quả khảo sát trước khi mentor công bố. Gợi ý: một test tích hợp gọi lần lượt các API kết quả khi `ReviewedAt` hoặc `ReportPublishedAt` còn null.
- **R5 "Manager đọc lịch sử yêu cầu vị trí"**: *đã xác nhận một phần, chưa đổi*. `GET /position-requirements?positionId=&versionNo=` (và `capability-ceilings`) cần `position_requirement.read`; ma trận mặc định cấp quyền này cho **OWNER, MANAGER và EMPLOYEE** (không chỉ Manager), và `GetPositionRequirementsUseCase` trả mọi phiên bản (`VersionNo`) của một vị trí trong tổ chức của người gọi (lọc `OrganizationId` có, lọc theo phòng ban hay theo vị trí của người gọi không có). Không bị đọc chéo tổ chức. Có gỡ quyền khỏi Manager (và Employee) hay giữ là quyết định của người dùng, **chưa thay đổi**.
- **Thời hạn token**: access token cấu hình 480 phút (8 giờ), không phải 30 phút như bản câu hỏi bảo vệ. Cần sửa câu trả lời hoặc đổi cấu hình; không đổi cấu hình trong đợt này.
