# Kết quả kiểm tra: hiệu năng và vận hành (plan 2026-12-15-performance-ops-evidence)

Nhánh: `feature/DT-security-validation-password-redesign`. Mỗi dòng là một task đã chạy cổng kiểm tra; chưa commit khi ghi.

## Task 1: kịch bản k6 và dữ liệu mẫu (2026-12-16)

**Cổng:** D (chạy đo thật). A và B không áp dụng: không đổi mã backend hay frontend. C không áp dụng: không có giao diện.

| Hạng mục | Lệnh | Kết quả thật |
|---|---|---|
| Chốt `_load` của seed | `psql -d digitalent_notload -f scripts/loadtest/seed.sql` | Từ chối: `digitalent_notload không phải cơ sở dữ liệu đo tải`; mã thoát 3; DB đó vẫn 0 bảng |
| Chốt `_load` của reset | như trên với `reset-learning.sql` | Từ chối cùng thông báo |
| Seed chạy hai lần | `psql -d digitalent_load -f scripts/loadtest/seed.sql` (2 lần) | Lần 1: 5,3 giây; lần 2 giữ nguyên: 200 người dùng, 200 nhân viên, 395 lượt học, 25 000 `audit_logs`, 500 phiên, 50 000 sự kiện |
| Đăng nhập tài khoản seed | `POST /auth/login` `load0007@digitalent.ai` | 200 (mã băm bcrypt tạo bằng pgcrypto được API chấp nhận) |
| Giới hạn đăng nhập | 35 lần đăng nhập liên tiếp một IP | 30 lần 200, 5 lần 429; thêm `X-Forwarded-For` khác thì 200 trở lại |
| Ngưỡng trượt thì thoát khác 0 | `P95_MS=50 QUICK=1 scripts/loadtest/run.sh login` | In `TRƯỢT ngưỡng: http_req_duration{…} p(95)<50`, `run.sh` thoát 1. (Lần đầu thử ngưỡng vẫn "đạt" vì `run.sh` không chuyển biến `P95_MS`; đã sửa) |
| Chạy đủ bốn kịch bản | `scripts/loadtest/run.sh` | 4/4 đạt; số liệu ở `docs/performance/load-test-2026-12.md` |

**Đã tải về (được hỏi và đồng ý):** image `grafana/k6` (111 MB, k6 v2.4.0). k6 chưa cài trên máy.

**Lỗi tìm thấy khi chạy thử và đã sửa:** `module-quiz` ban đầu có 46% lỗi vì kịch bản không gọi `POST …/viewed` khi `viewed` còn false (API trả 400 `SLIDES_NOT_VIEWED`); sửa theo hợp đồng thật rồi chạy lại, 0% lỗi.

**Không kiểm:** CPU/RAM của API và PostgreSQL trong lúc đo; chạy ngoài Docker Desktop; chạy qua nginx.

## Task 2: kế hoạch truy vấn và chỉ mục (2026-12-17)

**Cổng:** A + D (không có giao diện nên không cần C; không đổi frontend nên không cần B).

| Hạng mục | Lệnh / cách đo | Kết quả thật |
|---|---|---|
| Bắt câu SQL | `pg_stat_statements` bật cho container đo tải, chạy `pulse-overview`, `owner-dashboard`, `module-quiz` đủ 4 phút | 99 câu, tổng 392 960 ms; câu #1 (`PulseModuleReader`, đếm câu hỏi theo mô đun) chiếm 54%; không có truy vấn `audit_logs` / `proctoring_events` |
| Kế hoạch top 10 | `EXPLAIN (GENERIC_PLAN)` từng câu | Chỉ quét tuần tự bảng 24 đến 450 dòng (chi phí < 150) và `Bitmap Index Scan` trên khóa chính; không cần chỉ mục |
| Kế hoạch `audit_logs` | `EXPLAIN (ANALYZE, BUFFERS)` 7 truy vấn, trung vị 9 lần | Danh sách tổ chức trang 1: 33 ms, quét tuần tự + sắp xếp; trang 500: 125 ms; hoạt động gần đây: 29 ms |
| Chỉ mục thử 1: `(organization_id, created_at DESC, id DESC)` | chèn 50 000 dòng xen kẽ ABBA, 18 lần mỗi bên | `audit_logs` **+19,8%** (đối chứng +0,4%): vượt 10%, bỏ |
| Chỉ mục thử 2: `(organization_id, created_at DESC)` | như trên | `audit_logs` **+1,0%** (đối chứng -6,5%): giữ |
| Migration | `dotnet ef migrations add AddPerformanceIndexes`; API Release khởi động áp migration | `__EFMigrationsHistory` có `20261217045308_AddPerformanceIndexes`; bỏ `ix_audit_logs_organization_id`, tạo `ix_audit_logs_organization_created_desc (organization_id, created_at DESC)` |
| Đo lại sau migration (máy rảnh) | `EXPLAIN ANALYZE` trung vị 9 lần | A2 0,24 ms, C 0,36 ms, A3 17,9 ms, A1 4,11 ms (chậm hơn 3,7 ms), B1 19,97 ms (đối chứng không đổi hình dạng) |
| Test mới | `PerformanceIndexesTests` (2 test, PostgreSQL thật) | Xanh; khôi phục chỉ mục cũ thì cả 2 đỏ; trả lại thì xanh |
| `dotnet test` toàn bộ (cổng A) | `DIGITALENT_TEST_POSTGRES_CONNECTION` trỏ DB `*_test` trong container đo tải | **1 465 qua, 0 lỗi, 10 bỏ qua** (ffmpeg / MinIO). Lần này 136 test tích hợp PostgreSQL trước đây luôn bị bỏ qua thật sự chạy |

Chi tiết và kế hoạch đầy đủ: `docs/performance/query-plans-2026-12.md`.

**Lỗi tự bắt được khi đo:** phép đo chèn đầu tiên cho `audit_logs` +29,7% nhưng bảng đối chứng không đổi gì cũng +20,5%: thứ tự chạy làm lệch; đo lại theo ABBA mới tách được ảnh hưởng thật. Mốc đọc "trước" đo lúc máy nhiễu hơn (đối chứng B1 từ 33 xuống 20 ms mà không đổi gì); đã ghi trong tài liệu.

**Phát hiện chưa sửa (ngoài phạm vi chỉ mục):** `PulseModuleReader.cs:82-98` tính số câu hỏi cho mọi mô đun của danh mục ở mỗi yêu cầu của người học; chiếm 54% thời gian DB khi đo tải.

**Sự cố trong lúc làm:** Docker Desktop tắt giữa chừng (không do tôi); sau khi bạn bật lại, dữ liệu đo tải còn nguyên, tôi chạy lại API và các phép đo dở.

**Không kiểm:** quy mô lớn hơn 25 000 dòng `audit_logs`; dữ liệu nhiều tổ chức; CPU/RAM của PostgreSQL.
