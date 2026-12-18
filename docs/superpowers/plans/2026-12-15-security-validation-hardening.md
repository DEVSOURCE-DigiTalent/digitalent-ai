# Security and Validation Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the known vulnerable-package, file-access, link/HTML, login-abuse and validation gaps found in the 2026-12-15 audits, without touching secrets handling.

**Architecture:** Small independent fixes on the existing use-case pattern (Controller → UseCase → `IApplicationDbContext`), shared rules placed in `Application/Common` (backend) and `frontend/src/lib` (frontend). Each task is one commit and has its own tests. Tasks 1 to 11 need no schema change; Task 12 needs a migration and user confirmation.

**Tech Stack:** ASP.NET Core 8, xUnit + FluentAssertions + Moq, FluentValidation, EF Core 8 / PostgreSQL, React 19 + TypeScript, Vitest, DOMPurify, nginx.

**Spec:** `docs/specs/2026-12-15-security-validation-hardening.md`

## Global Constraints

- Do NOT touch payOS keys, SMTP password, `appsettings.json` secrets or git history (explicitly postponed).
- New password rule everywhere: 8 to 72 **bytes** UTF-8, not common, not equal to the account email. Login is not subject to it.
- Backend: use cases throw `BadRequestException(message, field, code)` (see `ChangePasswordUseCase`); never return entities; no hard delete; audit through `IAuditService` after the main save.
- Frontend: API only through `apiClient`; Vietnamese UI copy with no em dash (`—`) or en dash; run `npx tsc -b` and `npx vitest run <file>` per task.
- Never edit a migration that is already pushed; new migration per schema change under `Persistence/Migrations`.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Commit only when the user says so; the commit steps below are what to run once they have.
- Work on the single review branch `feature/DT-security-validation-password-redesign` (already created from the tip of `feature/DT-payos-course-checkout`); do not create other branches.

## Cổng kiểm tra sau mỗi task (bắt buộc)

Không bắt đầu task kế tiếp khi cổng của task trước chưa xanh. Mỗi task có một bước "Cổng kiểm tra" ngay trước bước commit, ghi loại cổng. Kết quả ghi vào `docs/verification/2026-12-15-security-validation-hardening.md` (một dòng mỗi task: task, cổng đã chạy, lệnh, kết quả thật, ảnh chụp nếu có) để người duyệt đọc lại.

- **Cổng A (backend):** `cd backend && dotnet build` không lỗi và không thêm cảnh báo mới; `dotnet test tests/DigiTalent.Tests --filter "<vùng đã sửa>"` xanh; sau đó `dotnet test` toàn bộ trước khi đóng task có đổi hợp đồng dùng chung (policy, middleware, validator, DbContext). Đọc `git diff` của task một lần, xóa mã gỡ lỗi.
- **Cổng B (frontend logic):** `cd frontend && npx tsc -b` sạch; `npm run lint` 0 lỗi và số cảnh báo không tăng so với 111; `npx vitest run <vùng đã sửa>` xanh; toàn bộ `npx vitest run` trước khi đóng task có đổi thành phần dùng chung.
- **Cổng C (giao diện, Playwright MCP):** chạy sau cổng B với mọi task đụng màn hình. Quy trình: `preview_start` dev server (chế độ mock, tài khoản demo `*@digitalent.ai`, mật khẩu `Admin@1234`); `browser_navigate` tới màn hình đã đổi; `browser_snapshot` (có `boxes`) để kiểm cây truy cập và kích thước; `browser_resize` 1440x900, 768x1024, 390x844 và `browser_take_screenshot` ở mỗi cỡ rồi mở ảnh xem tận mắt; đi hết luồng đã đổi bằng `browser_click`, `browser_fill_form`, `browser_press_key` (Tab, Enter, Esc), cả đường lỗi và đường thành công; `browser_console_messages` không có lỗi mới; `browser_network_requests` đúng lệnh gọi đã định; `browser_emulate_media` thử tối/sáng và `reducedMotion: reduce` khi màn hình hỗ trợ. Ảnh lưu `docs/verification/2026-12-15-security-validation-hardening/<task>/`. Thấy lỗi hiển thị thì sửa rồi chụp lại, không chuyển task. Tắt dev server đã bật khi xong.
- **Cổng D (vận hành, số đo):** chạy lại đúng lệnh vừa viết (script, k6, `nginx -t`, `docker compose config`) từ trạng thái sạch, đối chiếu đầu ra thật với tiêu chí; không điền số chưa đo.

Một task chỉ "xong" khi: bước kiểm tra riêng của task xanh, cổng của nó xanh, dòng ghi trong `docs/verification/2026-12-15-security-validation-hardening.md` đã có, và người dùng chưa yêu cầu dừng. Commit chỉ khi người dùng bảo (xem Global Constraints).

## Review Focus

- Password of exactly 72 bytes passes, 73 bytes fails; a 30-character Vietnamese password with accents (more than 72 bytes) fails with the byte message, not a vague one (Task 7).
- `pageUrl` such as `JaVaScRiPt:alert(1)`, ` javascript:x` (leading space), `//evil.example/x`, `data:text/html,...` are all rejected; `/enterprise/dashboard?x=1` and `https://app.example.com/a` pass (Task 4).
- Storage path `C:/Windows/win.ini`, `..\..\secret`, `a/../../b`, `%2e%2e/x` never resolve outside the storage root (Task 2).
- A file named `x.png` whose bytes are a PE executable is rejected as `FILE_CONTENT_MISMATCH` (Task 3).
- Login with an unknown email and with a wrong password take comparable time and return the same message (Task 6).
- A DB string-too-long error returns 400 with a generic body that does not contain the table or column name (Task 10).

---

### Task 1: Vulnerable packages and CI scanning

**Files:**
- Modify: `backend/src/DigiTalent.Infrastructure/DigiTalent.Infrastructure.csproj`, `frontend/package.json`, `frontend/package-lock.json`, `.github/workflows/backend-ci.yml`, `.github/workflows/frontend-ci.yml`
- Delete: `frontend/pnpm-lock.yaml`

**Interfaces:** Produces a clean `dotnet list package --vulnerable` and `npm audit` baseline that Task 5 builds on (adds `dompurify`).

- [ ] **Step 1: Capture the baseline**

Run: `cd backend && dotnet list DigiTalent.sln package --vulnerable --include-transitive` and `cd frontend && npm audit --omit=dev`
Expected: lists `HtmlSanitizer`, `AngleSharp`, `System.Text.Json`; 11 high npm findings.

- [ ] **Step 2: Upgrade `HtmlSanitizer` in `DigiTalent.Infrastructure.csproj` to the newest 9.x line that clears GHSA-464h-4j8h-q5mf and GHSA-j92c-7v7g-gj3f.** If it pulls a new `AngleSharp`, that clears GHSA-pgww-w46g-26qg too. Find who brings `System.Text.Json` 10.0.6 with `dotnet nuget why backend/DigiTalent.sln System.Text.Json`, then add an explicit `PackageReference` to the fixed version of GHSA-jhxf-6qff-p2jg and GHSA-mr7c-36pq-2g89 in the project that owns the dependency.

- [ ] **Step 3: Run `cd backend && dotnet build && dotnet test tests/DigiTalent.Tests --filter "FullyQualifiedName~Sanitiz|FullyQualifiedName~Html"`**
Expected: build OK, tests pass (HTML cleaning behaviour unchanged).

- [ ] **Step 4: Fix the frontend**

Run `cd frontend && npm audit fix`, then `npm uninstall shadcn-ui` and delete `pnpm-lock.yaml`. If `npm audit fix` leaves a high finding needing a major bump, upgrade that one package by hand and fix the compile errors.
Expected: `npm audit --omit=dev --audit-level=high` exits 0.

- [ ] **Step 5: Add scan steps that fail the build**

In `backend-ci.yml` after restore: `dotnet list backend/DigiTalent.sln package --vulnerable --include-transitive | tee vuln.txt` then a step failing when `vuln.txt` contains `High` or `Critical`. In `frontend-ci.yml` after `npm ci`: `npm audit --omit=dev --audit-level=high`.

- [ ] **Step 6: Verify everything**

Run: `cd frontend && npx tsc -b && npm run lint && npx vitest run` and `cd backend && dotnet test`
Expected: all green (frontend 236 files, 1644 tests before the change).

- [ ] **Step 7: Cổng kiểm tra A + B.** Chạy cổng A rồi cổng B. Thêm: `dotnet list package --vulnerable --include-transitive` và `npm audit --omit=dev --audit-level=high` phải sạch mức cao. Ghi kết quả vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 8: Commit** `chore(deps): fix high advisories and fail CI on them`

---

### Task 2: Close `FilesController` and harden storage paths

**Files:**
- Modify: `backend/src/DigiTalent.Api/Controllers/FilesController.cs`, `backend/src/DigiTalent.Infrastructure/FileStorage/LocalFileStorageService.cs`
- Test: `backend/tests/DigiTalent.Tests/FileStorage/LocalFileStoragePathTests.cs` (new)

**Interfaces:** Produces `LocalFileStorageService.ResolveSafePath(string storagePath) : string` (internal, throws `BadRequestException("Đường dẫn tệp không hợp lệ.", "storagePath", "INVALID_PATH")` when the full path is not under the root).

- [ ] **Step 1: Find callers.** `grep -rn "api/v1/files\|/files/" frontend/src backend/src backend/tests`. If nothing calls it, delete the controller (Step 3a); otherwise keep it restricted (Step 3b).

- [ ] **Step 2: Write the failing tests** in `LocalFileStoragePathTests`: `Resolve_Rejects_AbsoluteWindowsPath` (`"C:/Windows/win.ini"`), `Resolve_Rejects_ParentTraversal` (`"..\\..\\secret"`, `"a/../../b"`), `Resolve_Rejects_EncodedTraversal` (`"%2e%2e/x"`), `Resolve_Accepts_NestedRelative` (`"platform-assets/a/b.png"` resolves under the root). Assert `.Should().Throw<BadRequestException>()` or the resolved path `StartWith(root)`.
Run: `dotnet test tests/DigiTalent.Tests --filter LocalFileStoragePathTests` Expected: FAIL (method missing).

- [ ] **Step 3: Implement `ResolveSafePath`** using `Path.GetFullPath(Path.Combine(root, relative))` after trimming leading separators and URL-decoding once, then `StartsWith(rootWithSeparator, OrdinalIgnoreCase)`. Route every public method of the service through it.
  - 3a (no callers): delete `FilesController.cs` and its test references.
  - 3b (callers): add `[HasPermission(...)]` for the owning feature, allow only folders from a constant list, and make download check the path starts with the caller's organization prefix.

- [ ] **Step 4: Run** `dotnet test tests/DigiTalent.Tests --filter "FileStorage"` Expected: PASS.

- [ ] **Step 5: Cổng kiểm tra A.** Chạy cổng A. Thêm: thử bằng `curl` đường dẫn `C:/Windows/win.ini` và `..\\x` vào endpoint còn lại (nếu giữ) và thấy 400. Ghi kết quả vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 6: Commit** `fix(files): block path escape and open file access`

---

### Task 3: Check uploaded file content (magic bytes)

**Files:**
- Create: `backend/src/DigiTalent.Application/UseCases/Platform/Catalog/Common/FileSignature.cs`
- Modify: `backend/src/DigiTalent.Application/UseCases/Platform/Catalog/Common/PlatformCatalogAssetRules.cs`, `.../UploadPlatformAsset/UploadPlatformAssetUseCase.cs`
- Test: `backend/tests/DigiTalent.Tests/Platform/FileSignatureTests.cs`

**Interfaces:** Produces `public static class FileSignature { public static bool Matches(string kind, ReadOnlySpan<byte> head); }` where `kind` is the asset kind already used by `PlatformCatalogAssetRules` (IMAGE, VIDEO, PDF). Consumes the existing kind detection of `PlatformCatalogAssetRules`.

- [ ] **Step 1: Write failing tests** `Matches_Accepts_RealHeaders` (PNG `89 50 4E 47`, JPEG `FF D8 FF`, WEBP `RIFF....WEBP`, MP4 `....ftyp`, WEBM `1A 45 DF A3`, PDF `%PDF-`), `Matches_Rejects_ExecutableAsImage` (`4D 5A` for kind IMAGE), `Matches_Rejects_ShortInput` (fewer than 12 bytes).
Run: `dotnet test --filter FileSignatureTests` Expected: FAIL.

- [ ] **Step 2: Implement `FileSignature.Matches`** with a signature table per kind; reading the first 16 bytes in the use case without buffering the whole upload (keep the stream seekable or re-wrap it).

- [ ] **Step 3: In `UploadPlatformAssetUseCase`**, after the existing type and size checks read the head and throw `BadRequestException("Nội dung tệp không khớp loại đã chọn.", "file", "FILE_CONTENT_MISMATCH")` when `Matches` is false.

- [ ] **Step 4: Run** `dotnet test --filter "FileSignatureTests|UploadPlatformAsset"` Expected: PASS.

- [ ] **Step 5: Cổng kiểm tra A.** Chạy cổng A. Thêm: tải lên thật một PNG hợp lệ (thành công) và một file `.exe` đổi tên `x.png` (400 `FILE_CONTENT_MISMATCH`) qua `POST /platform/assets`. Ghi kết quả vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 6: Commit** `fix(platform): verify asset content signature on upload`

---

### Task 4: Safe links (`pageUrl`, `doc.url`)

**Files:**
- Create: `backend/src/DigiTalent.Application/Common/SafeUrl.cs`, `frontend/src/lib/safe-url.ts`
- Modify: `backend/src/DigiTalent.Application/UseCases/Feedbacks/CreateFeedback/CreateFeedbackValidator.cs`, `frontend/src/features/feedback/pages/PlatformFeedbacksPage.tsx` (line ~1320), `frontend/src/features/courses/components/CoursePathwayManager.tsx` (line ~547)
- Test: `backend/tests/DigiTalent.Tests/Feedback/SafeUrlTests.cs`, `frontend/src/lib/__tests__/safe-url.test.ts`

**Interfaces:** Produces `SafeUrl.IsHttpOrRelative(string? value) : bool` (C#) and `safeHref(value: string | null | undefined): string | undefined` (TS). Both accept `http(s)://...` and a path starting with a single `/`; reject everything else after trimming, case-insensitively.

- [ ] **Step 1: Write failing tests** in both languages covering the Review Focus examples: `JaVaScRiPt:alert(1)`, `" javascript:x"`, `//evil.example/x`, `data:text/html,x`, `vbscript:x` rejected; `/enterprise/dashboard?x=1`, `https://app.example.com/a`, `http://localhost:5173/x` accepted; `null`/empty returns `undefined` (TS) and `true` for empty on optional `PageUrl` in the validator.
Run: `dotnet test --filter SafeUrlTests` and `npx vitest run src/lib/__tests__/safe-url.test.ts` Expected: FAIL.

- [ ] **Step 2: Implement both helpers.** C# uses `Uri.TryCreate(trimmed, UriKind.Absolute)` and checks `Scheme`; the relative branch checks `StartsWith('/') && !StartsWith("//") && !StartsWith("/\\")`.

- [ ] **Step 3: Wire them.** `CreateFeedbackValidator`: `RuleFor(x => x.PageUrl).Must(SafeUrl.IsHttpOrRelative).When(x => !string.IsNullOrWhiteSpace(x.PageUrl)).WithMessage("Địa chỉ trang không hợp lệ.")`. The two components use `href={safeHref(url)}` and render the text without a link when it returns `undefined`. The feedback dialog (`FeedbackDialog.tsx`) shows the same message client-side.

- [ ] **Step 4: Run** `dotnet test --filter "Feedback"`, `npx vitest run src/features/feedback src/lib/__tests__/safe-url.test.ts` Expected: PASS.

- [ ] **Step 5: Cổng kiểm tra A + B + C.** Chạy cổng A, B rồi C (Playwright MCP): đăng nhập `platform@digitalent.ai`, mở `/platform/feedbacks`, mở một phản hồi có `pageUrl` hợp lệ (link bấm được) và một dữ liệu `javascript:` giả lập (không thành link); gửi phản hồi từ `FeedbackDialog` với `javascript:x` thấy lỗi dưới ô. Ghi kết quả và ảnh vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 6: Commit** `fix(feedback): accept only http(s) and relative page links`

---

### Task 5: DOMPurify on admin HTML

**Files:**
- Create: `frontend/src/lib/sanitize-html.ts`
- Modify: `frontend/src/features/platform/builder/BlockCard.tsx` (~106), `FinalEditor.tsx` (~147), `LearnerPreview.tsx` (~554), `ModuleAiPanel.tsx` (~271), `suggestion-build/SuggestionBoard.tsx` (~207), `frontend/package.json`
- Test: `frontend/src/lib/__tests__/sanitize-html.test.ts`

**Interfaces:** Consumes `dompurify` (add `npm i dompurify` plus types if needed). Produces `sanitizeHtml(html: string): string` allowing the tags the TipTap editor and `RichText` use (p, br, strong, em, u, s, ul, ol, li, h1 to h4, blockquote, a with `href` http(s) or mailto, img with http(s) `src`, table elements, span with no style) and removing `script`, `style`, event attributes, `javascript:` URLs.

- [ ] **Step 1: Write failing tests** `strips_script_tags`, `strips_event_handlers` (`<img src=x onerror=alert(1)>`), `strips_javascript_href`, `keeps_basic_formatting` (`<p><strong>a</strong></p>` unchanged), `forces_links_safe_rel` (anchors with `target=_blank` get `rel="noopener noreferrer"`).
Run: `npx vitest run src/lib/__tests__/sanitize-html.test.ts` Expected: FAIL.

- [ ] **Step 2: Implement** with `DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false })` and a hook adding `rel` to anchors.

- [ ] **Step 3: Replace each sink** `dangerouslySetInnerHTML={{ __html: X }}` with `__html: sanitizeHtml(X)`; for `innerHTML` assignments in `SuggestionBoard`/`typewriter` sanitize before typing. Re-run the existing builder tests.

- [ ] **Step 4: Run** `npx tsc -b && npx vitest run src/features/platform src/lib` Expected: PASS.

- [ ] **Step 5: Cổng kiểm tra B + C.** Chạy cổng B rồi C (Playwright MCP): đăng nhập `platform@digitalent.ai`, mở trình soạn khóa học, nhập khối chữ chứa `<img src=x onerror=...>` và `<script>`, xem lại trang xem thử và bảng AI; `browser_console_messages` không có cảnh báo script chạy, `browser_evaluate` xác nhận không còn phần tử `script` hay thuộc tính `on*` trong vùng nội dung; định dạng thường (đậm, danh sách) vẫn hiển thị. Ghi kết quả và ảnh vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 6: Commit** `fix(builder): sanitize admin HTML with DOMPurify`

---

### Task 6: Login abuse limits and constant-time login

**Files:**
- Modify: `backend/src/DigiTalent.Api/Extensions/EnterpriseTrialExtensions.cs` (policies), `backend/src/DigiTalent.Api/Controllers/AuthController.cs`, `backend/src/DigiTalent.Application/UseCases/Auth/Login/LoginUseCase.cs`
- Test: `backend/tests/DigiTalent.Tests/Auth/AuthRateLimitTests.cs`, extend `LoginUseCaseTests.cs`

**Interfaces:** Produces rate limiter policy `"auth-login"` (fixed window, 10 requests per minute, partition = remote IP) applied to `POST /auth/login`, reset-password and verify-email actions (those that lack `auth-email` today). Consumes `IPasswordHasher.Verify(string, string)`.

- [ ] **Step 1: Write failing tests.** `AuthRateLimitTests.Login_Reset_VerifyEmail_Actions_HaveRateLimiting` uses reflection to assert each action carries `EnableRateLimitingAttribute`. In `LoginUseCaseTests` add `UnknownEmail_StillVerifiesAHash` using a Moq `IPasswordHasher` and `Verify(It.IsAny<string>(), It.IsAny<string>(), Times.Once)`, and `UnknownEmail_And_WrongPassword_ReturnSameMessage`.
Run: `dotnet test --filter "AuthRateLimitTests|LoginUseCaseTests"` Expected: FAIL.

- [ ] **Step 2: Implement.** Register `auth-login` beside `auth-email`; add the attribute to the actions; in `LoginUseCase` when no user is found call `_hasher.Verify(input.Password, DummyHash)` (a static valid BCrypt hash) before throwing `UnauthorizedException` with the same text as a wrong password.

- [ ] **Step 3: Run** `dotnet test --filter "Auth"` Expected: PASS.

- [ ] **Step 4: nginx.** In `docker/nginx/conf.d/default.conf` add `limit_req_zone $binary_remote_addr zone=auth:10m rate=20r/m;` (in the `http` context file the repo uses) and `limit_req zone=auth burst=10 nodelay;` on `location /api/v1/auth/`; add the headers from spec section C.7 in the HTTPS `server` block with `always`, CSP as `Content-Security-Policy-Report-Only` allowing `'self'`, the API origin, `blob:` and `data:` images, `wasm-unsafe-eval` and the MediaPipe CDN or self-hosted model origins that the app uses (list them by grepping `frontend/src` for `https://`).
Verify: `docker compose -f docker/docker-compose.yml exec nginx nginx -t` Expected: `syntax is ok`; then `curl -skI https://localhost/` shows the headers.

- [ ] **Step 5: Cổng kiểm tra A + D.** Chạy cổng A và cổng D: `docker compose -f docker/docker-compose.yml exec nginx nginx -t` báo `syntax is ok`; `curl -skI https://localhost/` hiện đủ header của spec mục C.7; gọi `POST /auth/login` 12 lần liên tiếp thấy 429 ở các lần cuối; đăng nhập đúng một lần vẫn qua. Ghi kết quả vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 6: Commit** `feat(auth): rate limit login flows and add security headers`

---

### Task 7: One password policy (bytes)

**Files:**
- Create: `docs/security/common-passwords.json`
- Modify: `backend/src/DigiTalent.Application/Common/PasswordPolicy.cs`, `backend/src/DigiTalent.Infrastructure/Trial/TrialService.cs`, the change, reset and invitation use cases that call `PasswordPolicy`, `backend/src/DigiTalent.Application/UseCases/Account/AccountUseCases.cs`
- Test: `backend/tests/DigiTalent.Tests/Auth/PasswordPolicyTests.cs`

**Interfaces:** Produces `PasswordPolicy.MinLength = 8`, `PasswordPolicy.MaxBytes = 72`, `PasswordPolicy.HasValidLength(string?) : bool` (UTF-8 byte count), `PasswordPolicy.IsCommon(string?) : bool`, `PasswordPolicy.LengthMessage` ("Mật khẩu phải từ 8 đến 72 byte; chữ có dấu chiếm nhiều byte hơn."). Task `change-password-redesign` T1 mirrors these constants in TypeScript.

- [ ] **Step 1: Write failing tests:** `ExactlySeventyTwoBytes_IsValid` (72 × `a`), `SeventyThreeBytes_IsInvalid`, `VietnameseAccents_CountBytes` (`new string('ệ', 25)` is 75 bytes → invalid), `SevenChars_IsInvalid`, `CommonList_LoadedFromSharedFile` (every entry of `common-passwords.json` is `IsCommon`).
Run: `dotnet test --filter PasswordPolicyTests` Expected: FAIL.

- [ ] **Step 2: Implement.** Move the common list into `docs/security/common-passwords.json` (union of the backend set and the frontend `COMMON_PASSWORDS` of `features/auth/validation.ts`, lower case) and embed it into the Application assembly as a resource, or generate the C# set from it at build with a test that fails when they diverge. Switch `HasValidLength` to `Encoding.UTF8.GetByteCount`.

- [ ] **Step 3: Make every caller use the policy:** `TrialService` currently keeps 8 to 72 characters (change to bytes via the policy); reset-password and invitation activation already call `PasswordPolicy`; the new individual registration is done in Task 8.

- [ ] **Step 4: Run** `dotnet test --filter "Auth|Trial|Invitation|Account"` Expected: PASS (update old expectations of "8 đến 128").

- [ ] **Step 5: Cổng kiểm tra A.** Chạy cổng A. Thêm: chạy toàn bộ `dotnet test` vì chính sách mật khẩu dùng chung. Ghi kết quả vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 6: Commit** `fix(auth): password length counted in bytes, single common list`

---

### Task 8: Individual registration validation

**Files:**
- Modify: `backend/src/DigiTalent.Application/IndividualCommerce/IndividualCommerceService.cs` (around line 58)
- Test: `backend/tests/DigiTalent.Tests/IndividualCommerce/StartRegistrationValidationTests.cs`

**Interfaces:** Consumes `PasswordPolicy` (Task 7). Produces a private `ValidateRegistration(StartRegistrationRequest) : void` throwing `BadRequestException` with fields `fullName`, `email`, `password`.

- [ ] **Step 1: Write failing tests:** `FullName_Over200_IsRejected`, `Email_Over255_IsRejected`, `Email_NoDot_IsRejected` (`a@b`), `Password_Common_IsRejected`, `Password_73Bytes_IsRejected`, `Valid_Passes`. Run `dotnet test --filter StartRegistrationValidationTests` Expected: FAIL.

- [ ] **Step 2: Implement** by replacing the hand-written regex with `System.Net.Mail.MailAddress` parse plus the length checks, and `PasswordPolicy` for the password.

- [ ] **Step 3: Run** `dotnet test --filter "IndividualCommerce"` Expected: PASS.

- [ ] **Step 4: Cổng kiểm tra A.** Chạy cổng A. Ghi kết quả vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 5: Commit** `fix(commerce): validate individual registration like the other sign-ups`

---

### Task 9: Validators for Login, ForgotPassword, tokens; remove dead essay code

**Files:**
- Create: `backend/src/DigiTalent.Application/UseCases/Auth/ForgotPassword/ForgotPasswordUseCaseValidator.cs`
- Modify: `.../Auth/Login/LoginUseCaseValidator.cs`, the `RefreshToken` and `Logout` validators (create if missing), `.../TrialProgram/SubmitMyTrialAssessment/SubmitMyTrialAssessmentUseCaseValidator.cs` and its Input
- Test: `backend/tests/DigiTalent.Tests/Auth/AuthValidatorsTests.cs`

**Interfaces:** Produces `ForgotPasswordUseCaseValidator : AbstractValidator<ForgotPasswordInput>`.

- [ ] **Step 1: Write failing tests:** `ForgotPassword_EmptyEmail_Fails`, `ForgotPassword_BadEmail_Fails`, `ForgotPassword_Over255_Fails`, `Login_PasswordOver256_Fails`, `Refresh_TokenOver512_Fails`. Run `dotnet test --filter AuthValidatorsTests` Expected: FAIL.

- [ ] **Step 2: Implement the rules** per spec D.11 using `NotEmpty`, `EmailAddress`, `MaximumLength`.

- [ ] **Step 3: Dead code.** `grep -rn "EssayBasic\|EssayIntermediate\|EssayAdvanced\|Essay(" backend frontend/src` to confirm nothing sends or reads them; delete the `Essay(...)` helper and the three Input properties; fix tests referencing them.

- [ ] **Step 4: Run** `dotnet build && dotnet test --filter "Auth|Trial"` Expected: PASS.

- [ ] **Step 5: Cổng kiểm tra A.** Chạy cổng A. Thêm: toàn bộ `dotnet test`. Ghi kết quả vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 6: Commit** `fix(auth): bound auth inputs, drop unused essay validation`

---

### Task 10: Map database errors to 4xx

**Files:**
- Modify: `backend/src/DigiTalent.Api/Middlewares/ExceptionHandlingMiddleware.cs` (around line 82)
- Test: `backend/tests/DigiTalent.Tests/Common/DbErrorMappingTests.cs`

**Interfaces:** Consumes `PostgresException.SqlState`. Produces 400 `VALUE_TOO_LONG` for `22001`, 409 `REFERENCE_CONFLICT` for `23503`, 400 `INVALID_VALUE` for `23514`, keeping the existing `23505` → 409.

- [ ] **Step 1: Write failing tests** driving the middleware with a `DbUpdateException` whose inner is `new PostgresException("m", "ERROR", "ERROR", "22001", tableName: "users", columnName: "full_name")` and asserting status 400, `code` `VALUE_TOO_LONG`, and that the body does **not** contain `users` or `full_name`; same for `23503`, `23514`.
Run: `dotnet test --filter DbErrorMappingTests` Expected: FAIL (500).

- [ ] **Step 2: Implement** a `switch` on `SqlState`, logging the full exception server side (`logger.LogWarning(ex, ...)`) and returning only the generic Vietnamese message.

- [ ] **Step 3: Run** `dotnet test --filter "DbErrorMappingTests|ExceptionHandling"` Expected: PASS.

- [ ] **Step 4: Cổng kiểm tra A.** Chạy cổng A. Thêm: toàn bộ `dotnet test`, và một lần gọi API thật với họ tên 300 ký tự thấy 400 chứ không phải 500. Ghi kết quả vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 5: Commit** `fix(api): map constraint errors to 4xx without leaking schema`

---

### Task 11: Frontend validation (checkout, import, email, shared password list)

**Files:**
- Create: `frontend/src/lib/validators.ts` (`isEmail`, `isVnPhone`)
- Modify: `frontend/src/features/organization/pages/CourseCheckoutPage.tsx` (~266), `frontend/src/features/members/utils/employee-import-helper.ts`, `frontend/src/features/auth/validation.ts`
- Test: `frontend/src/lib/__tests__/validators.test.ts`, `frontend/src/features/organization/__tests__/CourseCheckoutValidation.test.tsx`

**Interfaces:** Produces `isEmail(value: string): boolean`, `isVnPhone(value: string): boolean` (same patterns as `CreateCoursePaymentUseCaseValidator`: read that file for the exact phone regex and copy it). `validation.ts` `passwordSchema` is rewritten by the change-password plan T1; here only the email and phone rules are shared.

- [ ] **Step 1: Write failing tests:** `isEmail` rejects `a@b`, accepts `a@b.vn`; `isVnPhone` accepts `0912345678`, `+84912345678`, rejects `12345`; checkout test: typing a bad phone shows the field error and `createPayment` is not called; import test: a file over 5 MB is rejected with "Tệp quá lớn (tối đa 5 MB)".
Run: `npx vitest run src/lib/__tests__/validators.test.ts src/features/organization/__tests__/CourseCheckoutValidation.test.tsx` Expected: FAIL.

- [ ] **Step 2: Implement** the helpers and use them in the three files; checkout shows errors under each field (name, email, phone) with `aria-invalid`.

- [ ] **Step 3: Run** `npx tsc -b && npx vitest run src/features/organization src/features/members src/lib` Expected: PASS.

- [ ] **Step 4: Cổng kiểm tra B + C.** Chạy cổng B rồi C (Playwright MCP): đăng nhập `owner@digitalent.ai`, vào `/enterprise/courses`, thêm một khóa vào giỏ, mở `/enterprise/courses/checkout`, thử email sai, số điện thoại sai, ô trống: lỗi hiện dưới đúng ô, nút không gửi; sửa đúng thì qua bước thanh toán. Mở màn nhập thành viên bằng file, chọn file lớn hơn 5 MB thấy thông báo. Ghi kết quả và ảnh vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 5: Commit** `fix(frontend): validate checkout and member import like the API`

---

### Task 12: Proctoring consent and retention (needs the user's OK first)

**Files:** schema `docs/database/DigiTalent_AI_Canonical_v3_17.sql`, entity `ProctoringSession`, its EF configuration, a new migration `AddProctoringConsent`, the start-session use case, `frontend/src/features/pulse-employee/exam/ProctoredExam.tsx`, `backend/src/DigiTalent.Infrastructure/Proctoring/ProctoringRetentionBackgroundService.cs` (new), settings section `Proctoring:RetentionDays`.
Test: `backend/tests/DigiTalent.Tests/Pulse/ProctoringConsentTests.cs`, `ProctoringRetentionTests.cs`.

**Interfaces:** Produces columns `consent_at timestamptz null`, `consent_version varchar(20) null` on `proctoring_sessions`; `StartProctoringInput.ConsentVersion : string`; `IProctoringRetentionService.PurgeAsync(DateTimeOffset now, CancellationToken) : Task<int>` returning rows purged.

- [ ] **Step 0: Ask the user to confirm** the retention period (default 90 days) and the consent text version before writing code.
- [ ] **Step 1: Write failing tests:** `Start_WithoutConsentVersion_Throws400` (`CONSENT_REQUIRED`), `Start_WithConsent_StoresTimeAndVersion`, `Purge_RemovesRecordingsOlderThanRetention_KeepsEventsAndReports` (InMemory plus a fake `IFileStorageService` asserting delete calls), `Purge_WritesAuditEntry`.
- [ ] **Step 2: Change the schema SQL first, then entity, configuration and migration** (`dotnet ef migrations add AddProctoringConsent --project src/DigiTalent.Infrastructure --startup-project src/DigiTalent.Api --output-dir Persistence/Migrations`).
- [ ] **Step 3: Implement** the validation in the start use case, the frontend sending `consentVersion` with the existing checkbox, and the hosted service running daily; recordings rows are marked `PURGED` with `purged_at`, files deleted through `IFileStorageService`.
- [ ] **Step 4: Run** `dotnet test --filter "Pulse|Proctoring"` and `npx vitest run src/features/pulse-employee` Expected: PASS.
- [ ] **Step 5: Cổng kiểm tra A + B + C.** Chạy cổng A, B rồi C (Playwright MCP): đăng nhập `employee@digitalent.ai`, mở màn làm bài giám thị, xác nhận bắt đầu bị chặn khi chưa tick đồng ý và gửi `consentVersion` khi đã tick (`browser_network_requests`); sau đó kiểm job xóa bằng test và bản ghi mẫu quá hạn. Ghi kết quả và ảnh vào `docs/verification/2026-12-15-security-validation-hardening.md`.
- [ ] **Step 6: Commit** `feat(proctoring): store consent and purge old recordings`

---

### Task 13: Record the open items

**Files:** Modify `docs/specs/2026-12-15-security-validation-hardening.md` (section F), add a "Hạn chế đã biết" paragraph to the project report notes.

- [ ] **Step 1:** Run the two vulnerability scans and the full test suites; paste the results (pass counts, scan output) into a new section "Kết quả sau khi sửa" of the spec.
- [ ] **Step 2:** For the two R5 findings and the 129 org-scope use cases, write a one-line status each ("đã tái hiện và sửa" / "chưa tái hiện, lý do"). Do not claim a fix that was not made.
- [ ] **Step 3: Commit** `docs: record security hardening results and known limits`
