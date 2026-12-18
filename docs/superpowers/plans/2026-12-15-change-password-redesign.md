# Change Password Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the three separate change-password forms (Owner/Manager, Platform/Mentor, Employee) with one shared `ChangePasswordCard` that matches the sign-in pages' look, follows the server's real rules and maps server errors to the right field.

**Architecture:** A pure rules module (`lib/password-policy.ts`), two presentational pieces (`PasswordInput`, `PasswordRequirements`) and one container (`ChangePasswordCard`) in `features/account/components/`, styled by one stylesheet with `cpw-*` classes on the host portal's tokens. The three pages only mount the card. No API change.

**Tech Stack:** React 19, TypeScript, TanStack Query (`useChangePassword`), lucide-react, plain CSS with portal tokens, Vitest + Testing Library, Playwright MCP for visual checks.

**Spec:** `docs/specs/2026-12-15-change-password-redesign.md`

## Global Constraints

- Mandatory first read for any UI work: `AGENTS.md` and `.agents/FRONTEND_DESIGN_ORCHESTRATOR.md`; surface mode is **Operate**; run `npx.cmd -y modern-web-guidance@latest search "form password input autocomplete"` before writing CSS/HTML.
- Password rule (must equal backend `PasswordPolicy` after the hardening plan Task 7): 8 to 72 bytes UTF-8, not in the common list, not equal to the account email, not equal to the current password.
- API: only `useChangePassword()` from `hooks/use-platform.ts` (`POST /account/change-password` with `{currentPassword, newPassword}`, refresh token added by the service). Server codes: `WRONG_CURRENT_PASSWORD`, `PASSWORD_LENGTH`, `PASSWORD_TOO_COMMON`, `PASSWORD_REUSED`.
- Copy: Vietnamese, no em dash or en dash, buttons name the action ("Đổi mật khẩu"), no words from the `AGENTS.md` blacklist.
- Motion: 80 to 150 ms hover/press, 150 to 300 ms state, only `opacity`/`transform`/`color`, with `@media (prefers-reduced-motion: reduce)`; never `transition: all`.
- No hardcoded hex outside the portal tokens (`--aw-*`/`ent-*` for Owner and Manager, `pa-*` for console, `pu-*` for the employee portal); no gradient text, no card inside a card, no thick left border, no eyebrow badge.
- Work only on the single review branch `feature/DT-security-validation-password-redesign` (already created); do not create other branches; commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; commit only when the user says so.

## Cổng kiểm tra sau mỗi task (bắt buộc)

Không bắt đầu task kế tiếp khi cổng của task trước chưa xanh. Mỗi task có một bước "Cổng kiểm tra" ngay trước bước commit, ghi loại cổng. Kết quả ghi vào `docs/verification/2026-12-15-change-password-redesign.md` (một dòng mỗi task: task, cổng đã chạy, lệnh, kết quả thật, ảnh chụp nếu có) để người duyệt đọc lại.

- **Cổng A (backend):** `cd backend && dotnet build` không lỗi và không thêm cảnh báo mới; `dotnet test tests/DigiTalent.Tests --filter "<vùng đã sửa>"` xanh; sau đó `dotnet test` toàn bộ trước khi đóng task có đổi hợp đồng dùng chung (policy, middleware, validator, DbContext). Đọc `git diff` của task một lần, xóa mã gỡ lỗi.
- **Cổng B (frontend logic):** `cd frontend && npx tsc -b` sạch; `npm run lint` 0 lỗi và số cảnh báo không tăng so với 111; `npx vitest run <vùng đã sửa>` xanh; toàn bộ `npx vitest run` trước khi đóng task có đổi thành phần dùng chung.
- **Cổng C (giao diện, Playwright MCP):** chạy sau cổng B với mọi task đụng màn hình. Quy trình: `preview_start` dev server (chế độ mock, tài khoản demo `*@digitalent.ai`, mật khẩu `Admin@1234`); `browser_navigate` tới màn hình đã đổi; `browser_snapshot` (có `boxes`) để kiểm cây truy cập và kích thước; `browser_resize` 1440x900, 768x1024, 390x844 và `browser_take_screenshot` ở mỗi cỡ rồi mở ảnh xem tận mắt; đi hết luồng đã đổi bằng `browser_click`, `browser_fill_form`, `browser_press_key` (Tab, Enter, Esc), cả đường lỗi và đường thành công; `browser_console_messages` không có lỗi mới; `browser_network_requests` đúng lệnh gọi đã định; `browser_emulate_media` thử tối/sáng và `reducedMotion: reduce` khi màn hình hỗ trợ. Ảnh lưu `docs/verification/2026-12-15-change-password-redesign/<task>/`. Thấy lỗi hiển thị thì sửa rồi chụp lại, không chuyển task. Tắt dev server đã bật khi xong.
- **Cổng D (vận hành, số đo):** chạy lại đúng lệnh vừa viết (script, k6, `nginx -t`, `docker compose config`) từ trạng thái sạch, đối chiếu đầu ra thật với tiêu chí; không điền số chưa đo.

Một task chỉ "xong" khi: bước kiểm tra riêng của task xanh, cổng của nó xanh, dòng ghi trong `docs/verification/2026-12-15-change-password-redesign.md` đã có, và người dùng chưa yêu cầu dừng. Commit chỉ khi người dùng bảo (xem Global Constraints).

## Review Focus

- A Vietnamese password of 25 accented characters (75 bytes) is rejected with the byte message, while 24 (72 bytes) passes (Task 1).
- Double click on the submit button sends one request (Task 3).
- Server `WRONG_CURRENT_PASSWORD` lands under the current-password field and focuses it; an unknown error code shows one banner and keeps the typed values (Task 3).
- Employee who previously needed 12 characters can now set 8 to 11, and is told the real rules (Task 6).
- Screen reader: each field announces its error, requirement list changes are not announced on every key press, success is a `role="status"` message (Task 2, Task 3).
- 390 px wide screen: no horizontal scroll, eye button at least 40 px square, labels do not wrap under the icon (Task 7).

## File Structure

- Create `frontend/src/lib/password-policy.ts`: rules only, no React.
- Create `frontend/src/features/account/components/PasswordInput.tsx`, `PasswordRequirements.tsx`, `ChangePasswordCard.tsx`, `change-password.css`.
- Modify `features/account/pages/OwnerSecuritySettings.tsx`, `features/account/pages/SecuritySettingsPage.tsx`, `features/pulse-employee/pages/PulseProfilePage.tsx`, `features/auth/validation.ts`.
- Tests in `frontend/src/lib/__tests__/password-policy.test.ts`, `frontend/src/features/account/__tests__/ChangePasswordCard.test.tsx`; update `owner-account-workspace.test.tsx`.

---

### Task 1: Password rules module

**Files:**
- Create: `frontend/src/lib/password-policy.ts`
- Modify: `frontend/src/features/auth/validation.ts`
- Test: `frontend/src/lib/__tests__/password-policy.test.ts`

**Interfaces:** Produces
`PASSWORD_MIN_LENGTH = 8`, `PASSWORD_MAX_BYTES = 72`,
`type PasswordIssue = 'LENGTH' | 'COMMON' | 'SAME_AS_EMAIL' | 'SAME_AS_CURRENT'`,
`checkNewPassword(password: string, ctx?: { email?: string; current?: string }): PasswordIssue[]`,
`utf8Bytes(value: string): number`,
`PASSWORD_ISSUE_MESSAGES: Record<PasswordIssue, string>`.
`passwordSchema` in `validation.ts` is rebuilt on `checkNewPassword` so sign-up and reset use the same rule; its `COMMON_PASSWORDS` export becomes a re-export of the shared list.

- [ ] **Step 1: Write the failing tests** (`password-policy.test.ts`): `accepts_72_bytes` (`'a'.repeat(72)` → `[]`), `rejects_73_bytes` (→ `['LENGTH']`), `counts_accented_chars_as_bytes` (`'ệ'.repeat(24)` → `[]`, `'ệ'.repeat(25)` → `['LENGTH']`), `rejects_7_chars`, `rejects_common` (`'Password1'` lower-cased match → `['COMMON']`), `rejects_email_equal_ignoring_case`, `rejects_same_as_current`, `returns_all_issues_in_stable_order`.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/lib/__tests__/password-policy.test.ts` Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `password-policy.ts` with the byte count from `new TextEncoder().encode(value).length`; read the common list from the shared file `docs/security/common-passwords.json` through a generated or copied module `lib/common-passwords.ts` (if the hardening plan Task 7 has not run yet, copy the current `COMMON_PASSWORDS` array there and leave a test that compares it to the JSON once it exists). Messages: LENGTH "Mật khẩu phải từ 8 đến 72 byte (chữ có dấu chiếm nhiều byte hơn).", COMMON "Mật khẩu quá phổ biến, hãy chọn mật khẩu khác.", SAME_AS_EMAIL "Mật khẩu không được trùng email đăng nhập.", SAME_AS_CURRENT "Mật khẩu mới phải khác mật khẩu hiện tại."
- [ ] **Step 4: Rebuild `passwordSchema` in `features/auth/validation.ts`** on `checkNewPassword`; run `npx vitest run src/features/auth src/lib/__tests__/password-policy.test.ts` Expected: PASS (update auth tests that expected 128).
- [ ] **Step 5: Cổng kiểm tra B.** Chạy cổng B. Ghi kết quả vào `docs/verification/2026-12-15-change-password-redesign.md`.
- [ ] **Step 6: Commit** `feat(auth): one password rule module for the frontend`

---

### Task 2: `PasswordInput` and `PasswordRequirements`

**Files:**
- Create: `frontend/src/features/account/components/PasswordInput.tsx`, `PasswordRequirements.tsx`, start `change-password.css`
- Test: `frontend/src/features/account/__tests__/PasswordInput.test.tsx`

**Interfaces:** Consumes `checkNewPassword`, `PasswordIssue` (Task 1). Produces
`PasswordInput(props: { id: string; label: string; value: string; onChange: (v: string) => void; onBlur?: () => void; autoComplete: 'current-password' | 'new-password'; error?: string; describedBy?: string; inputRef?: React.Ref<HTMLInputElement> })`,
`PasswordRequirements(props: { password: string; email?: string; current?: string })`.
Before naming the stylesheet classes run `grep -rn "\.cpw-" frontend/src` to confirm the `cpw-` prefix is unused.

- [ ] **Step 1: Write failing tests:** `PasswordInput` toggles type with a button named "Hiện mật khẩu" / "Ẩn mật khẩu" and `aria-pressed`; renders the error with `role="alert"` and links it by `aria-describedby`; sets `aria-invalid` when `error` exists. `PasswordRequirements` lists four rules; with `'abc'` the length rule is unmet, with a valid string all four are met; each item has text "Đạt" or "Chưa đạt" for screen readers (visually hidden) in addition to the icon; the list container is not `aria-live`.
- [ ] **Step 2: Run** `npx vitest run src/features/account/__tests__/PasswordInput.test.tsx` Expected: FAIL.
- [ ] **Step 3: Implement the two components** following the sign-in look: lock icon (lucide `Lock`, 16 px) inside the field at the start, eye button at the end (40 px hit area), visible `<label>` above. CSS: `.cpw-field`, `.cpw-control`, `.cpw-input`, `.cpw-eye`, `.cpw-error`, `.cpw-req`, `.cpw-req[data-met="true"]`; colours from `var(--cpw-*)` custom properties with fallbacks to the host tokens; focus ring on `:focus-visible`; 150 ms colour transition; reduced-motion block.
- [ ] **Step 4: Run** the test file again, Expected: PASS. Run `npx tsc -b`.
- [ ] **Step 5: Cổng kiểm tra B.** Chạy cổng B. Thêm: kiểm bằng mắt sau cổng C ở Task 4 (thành phần chưa gắn vào trang nên chưa chụp được). Ghi kết quả vào `docs/verification/2026-12-15-change-password-redesign.md`.
- [ ] **Step 6: Commit** `feat(account): password input and live requirements`

---

### Task 3: `ChangePasswordCard`

**Files:**
- Create: `frontend/src/features/account/components/ChangePasswordCard.tsx`
- Modify: `frontend/src/features/account/components/change-password.css`
- Test: `frontend/src/features/account/__tests__/ChangePasswordCard.test.tsx`

**Interfaces:** Consumes `PasswordInput`, `PasswordRequirements`, `checkNewPassword`, `useChangePassword()` and `apiErrorMessage` from `@/lib/utils`. Produces `ChangePasswordCard(props: { email: string; onChanged?: () => void })` rendering a `<form>` titled "Đổi mật khẩu" with the sentence from the spec.

- [ ] **Step 1: Write failing tests** (mock `@/hooks/use-platform` like `owner-account-workspace.test.tsx` does): `submit_disabled_until_all_fields_valid`; `mismatch_shows_error_under_confirm_field` ("Mật khẩu xác nhận không khớp."); `valid_submit_calls_mutate_once_with_current_and_new` and `double_click_sends_one_request` (mutation pending); `wrong_current_password_error_goes_under_first_field_and_focuses_it` (rejects with `{ response: { data: { errors: [{ field: 'currentPassword', message: 'WRONG_CURRENT_PASSWORD' }] } } }` — read `apiErrorMessage` and the exception shape in `lib/utils.ts` to build the mock exactly); `password_too_common_goes_under_new_field`; `unknown_error_shows_banner_keeps_values`; `success_clears_fields_shows_status_and_focuses_title`.
- [ ] **Step 2: Run** `npx vitest run src/features/account/__tests__/ChangePasswordCard.test.tsx` Expected: FAIL.
- [ ] **Step 3: Implement.** Local state per field with touched flags; validate on blur and submit; map server codes (`WRONG_CURRENT_PASSWORD` → current, `PASSWORD_LENGTH`/`PASSWORD_TOO_COMMON`/`PASSWORD_REUSED` → new, else banner); guard with `isPending`; on success reset state, `role="status"` banner "Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.", move focus to the heading (`tabIndex={-1}`). Button text "Đổi mật khẩu" / "Đang lưu…" with `Loader2` icon.
- [ ] **Step 4: Run** the test file, Expected: PASS; `npx tsc -b` clean.
- [ ] **Step 5: Cổng kiểm tra B.** Chạy cổng B. Ghi kết quả vào `docs/verification/2026-12-15-change-password-redesign.md`.
- [ ] **Step 6: Commit** `feat(account): shared change password card`

---

### Task 4: Owner and Manager page

**Files:**
- Modify: `frontend/src/features/account/pages/OwnerSecuritySettings.tsx`, `frontend/src/features/account/account-workspace.css` (remove unused `.aw-strength*`, `.aw-password*` only after grep shows no other use)
- Test: update `frontend/src/features/account/__tests__/owner-account-workspace.test.tsx`

**Interfaces:** Consumes `ChangePasswordCard` (Task 3) with `email = useCurrentUser(s => s.user?.email)`.

- [ ] **Step 1: Update the existing tests first** so they describe the new behaviour: the mismatch test now expects the error under the confirm field (`getByText('Mật khẩu xác nhận không khớp.')`) and no `alert` banner; the submit test keeps the expected `passwordSave` call and the cleared field; the button name stays "Đổi mật khẩu". Run `npx vitest run src/features/account` Expected: FAIL.
- [ ] **Step 2: Replace** the local `PasswordField`, strength block and form in `EnterpriseSecuritySettings` with `<ChangePasswordCard email=... />`; keep the login history table and the `compact` expand behaviour for Manager.
- [ ] **Step 3: Run** `npx vitest run src/features/account` and `npx tsc -b` Expected: PASS.
- [ ] **Step 4: Cổng kiểm tra B + C.** Chạy cổng B rồi cổng C (Playwright MCP). Màn hình: đăng nhập `owner@digitalent.ai` rồi `manager@digitalent.ai`, mở `/enterprise/account/security`; thử sai mật khẩu hiện tại, mật khẩu phổ biến, không khớp, đúng. Ghi kết quả và đường dẫn ảnh vào `docs/verification/2026-12-15-change-password-redesign.md`.
- [ ] **Step 5: Commit** `refactor(account): owner security page uses the shared card`

---

### Task 5: Platform Admin and Mentor page

**Files:**
- Modify: `frontend/src/features/account/pages/SecuritySettingsPage.tsx` (`SharedSecuritySettings`)
- Test: `frontend/src/features/account/__tests__/SharedSecuritySettings.test.tsx` (new)

**Interfaces:** Consumes `ChangePasswordCard`.

- [ ] **Step 1: Write failing tests:** the platform page renders one form named "Đổi mật khẩu" and no button "Đăng xuất các thiết bị khác"; login history rows still render; mentor workspace shows the mentor subtitle.
- [ ] **Step 2: Replace** the inline-styled form, the strength meter, the success/error divs and the fake `handleRevokeSessions` (it only showed a toast) with the card; convert the remaining inline styles of the page header and history into existing `pa-*` classes or the card's stylesheet; keep `isMentor` copy.
- [ ] **Step 3: Run** `npx vitest run src/features/account src/app` (the router tests touch SHR-02) and `npx tsc -b` Expected: PASS.
- [ ] **Step 4: Cổng kiểm tra B + C.** Chạy cổng B rồi cổng C (Playwright MCP). Màn hình: đăng nhập `platform@digitalent.ai` rồi mentor (nếu mock có), mở `/platform/account/security`; xác nhận không còn nút đăng xuất thiết bị giả. Ghi kết quả và đường dẫn ảnh vào `docs/verification/2026-12-15-change-password-redesign.md`.
- [ ] **Step 5: Commit** `refactor(account): platform and mentor security page use the shared card`

---

### Task 6: Employee profile tab

**Files:**
- Modify: `frontend/src/features/pulse-employee/pages/PulseProfilePage.tsx` (security tab state at ~lines 130 to 230 and its JSX)
- Test: extend the existing PulseProfilePage test if present (`grep -rln PulseProfilePage frontend/src`), else `frontend/src/features/pulse-employee/__tests__/PulseProfileSecurity.test.tsx`

**Interfaces:** Consumes `ChangePasswordCard`.

- [ ] **Step 1: Write failing test:** on the security tab a password of 9 characters is accepted (previously "từ 12 đến 128 ký tự"), the old strength labels are gone, and the card heading is present.
- [ ] **Step 2: Remove** the tab's own password state, `getPasswordStrength`, `handlePasswordSubmit` and form JSX; mount the card inside the tab; keep the login history list.
- [ ] **Step 3: Run** `npx vitest run src/features/pulse-employee` and `npx tsc -b` Expected: PASS.
- [ ] **Step 4: Cổng kiểm tra B + C.** Chạy cổng B rồi cổng C (Playwright MCP). Màn hình: đăng nhập `employee@digitalent.ai`, mở `/enterprise/me/profile` (EM-11) tab Bảo mật; mật khẩu 9 ký tự được chấp nhận. Ghi kết quả và đường dẫn ảnh vào `docs/verification/2026-12-15-change-password-redesign.md`.
- [ ] **Step 5: Commit** `refactor(pulse): employee security tab uses the shared card`

---

### Task 7: Visual verification and critique

**Files:** images in `docs/ui-redesign/change-password/`, fixes in `change-password.css`.

- [ ] **Step 1: Start the app** with `preview_start` (dev server from `.claude/launch.json`; create the entry if missing) using demo accounts in mock mode (`owner@`, `manager@`, `employee@`, `platform@digitalent.ai`, password `Admin@1234`; `mentor@` if the mock has it).
- [ ] **Step 2: For each of the four portals** open the security page, then with Playwright MCP `browser_resize` to 1440x900, 768x1024, 390x844; `browser_take_screenshot` and view each image; `browser_snapshot` with boxes to confirm the eye button is at least 40x40 and nothing overflows; Owner in dark and light (`browser_emulate_media`); `reducedMotion: reduce`.
- [ ] **Step 3: Keyboard pass:** Tab order label → input → eye → next; Enter submits only when valid; error focus lands on the wrong field.
- [ ] **Step 4: Score** against `.agents/skills/impeccable/reference/critique.md` (Nielsen heuristics 0 to 4, cognitive load) and run the `anti-ai-writing` checklist on every string; fix the three weakest points in `change-password.css`; re-shoot.
- [ ] **Step 5: Final checks:** `npx tsc -b && npm run lint && npx vitest run`, expected 0 errors and all tests green.
- [ ] **Step 6: Commit** `docs(ui): change password screenshots and polish`
