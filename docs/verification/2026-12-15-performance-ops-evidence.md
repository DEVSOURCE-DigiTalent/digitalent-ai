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
