# Performance and Operations Evidence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce measured evidence (load test, query plans, ZAP scan, backup and restore) and fix only what the measurements show.

**Architecture:** Scripts and documents under `scripts/loadtest/`, `docs/performance/`, `docs/security/`, `docs/operations/`; the only production code change allowed is an index migration justified by an `EXPLAIN` result, and a CI sharding change.

**Tech Stack:** k6, PostgreSQL 16 (`EXPLAIN (ANALYZE, BUFFERS)`), OWASP ZAP baseline (Docker image), Docker Compose, bash, GitHub Actions.

**Spec:** `docs/specs/2026-12-15-performance-ops-evidence.md`

## Global Constraints

- Never invent numbers: a metric not measured is written "chưa đo". Every result file states date, machine (CPU, RAM), data size and commit hash.
- Measure against the local Docker stack only, never a shared or production server.
- Use demo accounts (`*@digitalent.ai`, `Admin@1234`) created by the Development seeder; do not use real user data.
- Index changes: new migration, never edit a pushed one; record before/after timing in the document.
- Work only on the single review branch `feature/DT-security-validation-password-redesign` (already created); do not create other branches; commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; commit only when the user says so.

## Cổng kiểm tra sau mỗi task (bắt buộc)

Không bắt đầu task kế tiếp khi cổng của task trước chưa xanh. Mỗi task có một bước "Cổng kiểm tra" ngay trước bước commit, ghi loại cổng. Kết quả ghi vào `docs/verification/2026-12-15-performance-ops-evidence.md` (một dòng mỗi task: task, cổng đã chạy, lệnh, kết quả thật, ảnh chụp nếu có) để người duyệt đọc lại.

- **Cổng A (backend):** `cd backend && dotnet build` không lỗi và không thêm cảnh báo mới; `dotnet test tests/DigiTalent.Tests --filter "<vùng đã sửa>"` xanh; sau đó `dotnet test` toàn bộ trước khi đóng task có đổi hợp đồng dùng chung (policy, middleware, validator, DbContext). Đọc `git diff` của task một lần, xóa mã gỡ lỗi.
- **Cổng B (frontend logic):** `cd frontend && npx tsc -b` sạch; `npm run lint` 0 lỗi và số cảnh báo không tăng so với 111; `npx vitest run <vùng đã sửa>` xanh; toàn bộ `npx vitest run` trước khi đóng task có đổi thành phần dùng chung.
- **Cổng C (giao diện, Playwright MCP):** chạy sau cổng B với mọi task đụng màn hình. Quy trình: `preview_start` dev server (chế độ mock, tài khoản demo `*@digitalent.ai`, mật khẩu `Admin@1234`); `browser_navigate` tới màn hình đã đổi; `browser_snapshot` (có `boxes`) để kiểm cây truy cập và kích thước; `browser_resize` 1440x900, 768x1024, 390x844 và `browser_take_screenshot` ở mỗi cỡ rồi mở ảnh xem tận mắt; đi hết luồng đã đổi bằng `browser_click`, `browser_fill_form`, `browser_press_key` (Tab, Enter, Esc), cả đường lỗi và đường thành công; `browser_console_messages` không có lỗi mới; `browser_network_requests` đúng lệnh gọi đã định; `browser_emulate_media` thử tối/sáng và `reducedMotion: reduce` khi màn hình hỗ trợ. Ảnh lưu `docs/verification/2026-12-15-performance-ops-evidence/<task>/`. Thấy lỗi hiển thị thì sửa rồi chụp lại, không chuyển task. Tắt dev server đã bật khi xong.
- **Cổng D (vận hành, số đo):** chạy lại đúng lệnh vừa viết (script, k6, `nginx -t`, `docker compose config`) từ trạng thái sạch, đối chiếu đầu ra thật với tiêu chí; không điền số chưa đo.

Một task chỉ "xong" khi: bước kiểm tra riêng của task xanh, cổng của nó xanh, dòng ghi trong `docs/verification/2026-12-15-performance-ops-evidence.md` đã có, và người dùng chưa yêu cầu dừng. Commit chỉ khi người dùng bảo (xem Global Constraints).

## Review Focus

- A k6 run that fails the threshold must exit non-zero and say which scenario failed, not print a green summary (Task 1).
- Seed data must be created in a disposable database whose name ends with `_test`/`_load`, never in `digitalent` (Task 1).
- A restore drill that was not actually executed must not be written up as done (Task 4).
- A new index must not slow the write-heavy proctoring event insert more than the read gain justifies: measure insert rate before and after (Task 2).
- ZAP findings about the dev server (missing HSTS on http) must be separated from findings that apply to production (Task 3).

---

### Task 1: k6 load scenarios and seed data

**Files:**
- Create: `scripts/loadtest/seed.sql`, `scripts/loadtest/login.js`, `pulse-overview.js`, `owner-dashboard.js`, `module-quiz.js`, `scripts/loadtest/README.md`, `docs/performance/load-test-2026-12.md`

**Interfaces:** Each script exports `options` with `thresholds: { http_req_duration: ['p(95)<800'], http_req_failed: ['rate<0.01'] }` and reads `BASE_URL`, `USER_EMAIL`, `USER_PASSWORD` from `__ENV`. `seed.sql` is idempotent and refuses to run unless `current_database()` ends with `_load`.

- [ ] **Step 1: Create a disposable database** `digitalent_load` in the local compose Postgres, run migrations with `ConnectionStrings__Default` pointing at it (`dotnet run --project backend/src/DigiTalent.Api` in Development seeds demo accounts).
- [ ] **Step 2: Write `seed.sql`** inserting ≥ 200 users with employee profiles for the demo organization, ≥ 20 000 `audit_logs`, ≥ 50 000 `proctoring_events` (use `generate_series`); begin with `DO $$ BEGIN IF right(current_database(), 5) <> '_load' THEN RAISE EXCEPTION 'not a load database'; END IF; END $$;`.
- [ ] **Step 3: Write the four scripts.** `login.js` posts `/api/v1/auth/login` for rotating demo users; `pulse-overview.js` logs in as the employee and GETs `/api/v1/me/pulse/overview`; `owner-dashboard.js` as the owner GETs `/api/v1/intelligence/reports/learning-activity` and `/api/v1/intelligence/reports/course-progress`; `module-quiz.js` GETs a module then POSTs a quiz attempt (read `MyPulseController` for the exact routes and body). Ramp 0 → 50 virtual users over 1 min, hold 3 min.
- [ ] **Step 4: Run** `k6 run scripts/loadtest/login.js` (and the other three). Expected: a summary with p95 and error rate; exit code 0 only when thresholds pass. If k6 is not installed, run it through `docker run --rm -i --network host grafana/k6 run - < scripts/loadtest/login.js` and say which was used.
- [ ] **Step 5: Write `docs/performance/load-test-2026-12.md`** with a table per scenario: virtual users, requests/s, p50, p95, p99, error rate, pass/fail, and a "Nghẽn quan sát" paragraph only from real observations (slow endpoints named from the k6 per-tag output).
- [ ] **Step 6: Cổng kiểm tra D.** Chạy cổng D. Chạy lại một kịch bản k6 từ đầu và xem mã thoát; `seed.sql` chạy trên database không kết thúc bằng `_load` phải báo lỗi. Ghi kết quả vào `docs/verification/2026-12-15-performance-ops-evidence.md`.
- [ ] **Step 7: Commit** `test(perf): k6 scenarios and first load results`

---

### Task 2: Query plans and indexes

**Files:**
- Create: `docs/performance/query-plans-2026-12.md`; migration `AddPerformanceIndexes` only if justified.
- Modify (if justified): `backend/src/DigiTalent.Infrastructure/Persistence/Configurations/**` for the touched entity.

**Interfaces:** Consumes the loaded `digitalent_load` database (Task 1).

- [ ] **Step 1: Capture the statements.** Enable `log_min_duration_statement = 100` for the load run or use `pg_stat_statements`; list the top 10 by total time. Add the audit list query (`audit_logs` by organization and `created_at` descending, paged) and the two Owner report queries.
- [ ] **Step 2: Run `EXPLAIN (ANALYZE, BUFFERS)`** for each and paste the plan and total time into the document.
- [ ] **Step 3: For every plan with a sequential scan over a large table that costs more than 50 ms,** write the index (for example `audit_logs (organization_id, created_at desc)` if the column exists; verify names against the real schema first), add it in the EF configuration, create the migration with `dotnet ef migrations add AddPerformanceIndexes --project src/DigiTalent.Infrastructure --startup-project src/DigiTalent.Api --output-dir Persistence/Migrations`.
- [ ] **Step 4: Re-measure** the query and the insert rate of `proctoring_events` (`INSERT ... SELECT generate_series` of 50 000 rows) before and after; keep the index only if the read gain is clear and insert slowdown is under 10%.
- [ ] **Step 5: Run** `cd backend && dotnet test` Expected: PASS.
- [ ] **Step 6: Cổng kiểm tra A + D.** Chạy cổng A và cổng D: `dotnet test` toàn bộ; chạy lại `EXPLAIN` sau migration và so với số ghi trong tài liệu. Ghi kết quả vào `docs/verification/2026-12-15-performance-ops-evidence.md`.
- [ ] **Step 7: Commit** `perf(db): indexes backed by query plans` (or `docs(perf): query plans, no index needed` when nothing was justified).

---

### Task 3: ZAP baseline scan

**Files:**
- Create: `scripts/loadtest/zap-baseline.sh`, `docs/security/zap-baseline-2026-12.md`, `docs/security/zap-report-2026-12.html`

**Interfaces:** Produces a script taking `TARGET_URL`.

- [ ] **Step 1: Write `zap-baseline.sh`** running `docker run --rm -v "$PWD/docs/security:/zap/wrk" ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t "$TARGET_URL" -r zap-report-2026-12.html -J zap.json -I` against the local stack (frontend through nginx on HTTPS if `enable-ssl.sh` was used, else http and note it).
- [ ] **Step 2: Run it** against the public pages, then once more with an API definition (`-t http://localhost:5000/swagger/v1/swagger.json -f openapi`) and an authenticated header for the demo owner (`-z "-config replacer.full_list(0).description=auth -config replacer.full_list(0).enabled=true -config replacer.full_list(0).matchtype=REQ_HEADER -config replacer.full_list(0).matchstr=Authorization -config replacer.full_list(0).replacement=Bearer <token>"`).
- [ ] **Step 3: Classify** every Medium and High alert in the markdown file: "Sửa" with the task or commit, or "Chấp nhận" with the reason; mark findings that only apply to the dev server separately.
- [ ] **Step 4: Fix** quick wins already covered by the hardening plan Task 6 (headers) and re-run to show the alert count dropped.
- [ ] **Step 5: Cổng kiểm tra D.** Chạy cổng D. Chạy lại ZAP và so số cảnh báo trước/sau. Ghi kết quả vào `docs/verification/2026-12-15-performance-ops-evidence.md`.
- [ ] **Step 6: Commit** `docs(security): ZAP baseline results`

---

### Task 4: Automated backup and a real restore drill

**Files:**
- Create: `scripts/backup-daily.sh`, `scripts/restore-drill.sh`, `docs/operations/backup-restore.md`
- Modify: `docker/docker-compose.yml` or the server crontab documented in the file (choose after reading `scripts/backup-server-data.sh` and `scripts/deploy-develop.sh`)

**Interfaces:** `backup-daily.sh` writes `backups/db-YYYY-MM-DD.dump` (`pg_dump -Fc`) and `backups/files-YYYY-MM-DD.tar.gz`, keeps 7 daily and 4 weekly, exits non-zero on failure. `restore-drill.sh <dump>` restores into a new database `digitalent_restore_check`, counts rows of five key tables against the source, prints OK or the differences, then drops the check database.

- [ ] **Step 1: Read** the two existing scripts and reuse their paths and container names.
- [ ] **Step 2: Write both scripts** with `set -euo pipefail`, no secrets in the files (password via the container environment).
- [ ] **Step 3: Run the backup, then the drill** on the local stack; record duration, dump size and the row-count comparison.
- [ ] **Step 4: Document** in `backup-restore.md`: schedule (cron line or compose service), retention, restore steps, and the measured drill result with date. State clearly if the drill was run only on a local copy.
- [ ] **Step 5: Cổng kiểm tra D.** Chạy cổng D. Chạy lại `backup-daily.sh` rồi `restore-drill.sh` từ đầu. Ghi kết quả vào `docs/verification/2026-12-15-performance-ops-evidence.md`.
- [ ] **Step 6: Commit** `ops(backup): daily backup, retention and restore drill`

---

### Task 5: Known limits and build quality

**Files:**
- Create: `docs/operations/known-limits.md`
- Modify: `.github/workflows/frontend-ci.yml`, files with `react-hooks/exhaustive-deps` warnings (start with `features/organization/components/DepartmentAudienceSelector.tsx` line ~58)

**Interfaces:** CI test job runs `npx vitest run --shard=${{ matrix.shard }}/3` over a `matrix.shard: [1, 2, 3]`.

- [ ] **Step 1: Write `known-limits.md`** from the spec (SignalR single instance and the Redis backplane path, in-process queues for captions, sign videos, behaviour analysis, monolith rationale, token storage) each with "what happens at scale" and "what we would change".
- [ ] **Step 2: Shard the frontend tests** in `frontend-ci.yml` (lint, build and `check:no-mock` stay in one job; tests in a three-shard matrix). Run `npx vitest run --shard=1/3` locally to confirm it works.
- [ ] **Step 3: Lint warnings.** `npm run lint` and fix the `exhaustive-deps` group first, a file at a time with its test; stop when warnings drop under 60 or time-box reached; do not silence a rule without a comment.
- [ ] **Step 4: Run** `npx tsc -b && npm run lint && npx vitest run` Expected: 0 errors, tests green.
- [ ] **Step 5: Cổng kiểm tra B + D.** Chạy cổng B; xem `frontend-ci.yml` bằng `actionlint` nếu có, hoặc chạy ba shard cục bộ `npx vitest run --shard=1/3` đến `3/3` và cộng số test bằng tổng. Ghi kết quả vào `docs/verification/2026-12-15-performance-ops-evidence.md`.
- [ ] **Step 6: Commit** `chore: known limits, sharded frontend tests, fewer lint warnings`
