# Giới hạn đã biết của hệ thống (2026-12-17)

Mỗi mục có ba phần: **hiện trạng** (đã kiểm trong mã hoặc đã đo), **khi mở rộng thì chuyện gì xảy ra**, **sẽ đổi gì**. Mục nào chưa được thử thì ghi "chưa thử". Số liệu đo nằm ở `docs/performance/load-test-2026-12.md`, `docs/performance/query-plans-2026-12.md`, `docs/security/zap-baseline-2026-12.md`, `docs/operations/backup-restore.md`.

**Nơi chạy thật:** một VPS (4 nhân, 4 GB RAM, 30 GB ổ đĩa) chạy Docker Compose: PostgreSQL, MinIO, nginx, API. Mọi giới hạn dưới đây đều giả định đúng một máy, một bản API.

## A. Chỉ chạy đúng với một bản API

### 1. SignalR không có backplane
- **Hiện trạng:** `Program.cs` gọi `AddSignalR()` không kèm Redis. Thông báo thời gian thực (`/hubs/notifications`) chỉ tới được người đang kết nối với **cùng** tiến trình đã gửi.
- **Khi mở rộng:** chạy hai bản API thì người kết nối bản A không nhận thông báo do bản B phát. Thông báo vẫn nằm trong cơ sở dữ liệu nên không mất, chỉ không hiện tức thời. Chưa thử.
- **Sẽ đổi:** thêm Redis backplane cho SignalR (Redis đã có sẵn trong compose ở profile `optional`) và giữ kết nối WebSocket dính vào một bản ở nginx.

### 2. Hàng đợi việc nặng nằm trong tiến trình
- **Hiện trạng:** `CaptionWorker` (lời thoại), `SignVideoWorker` (video ký hiệu, `MaxConcurrentJobs: 1`) và `BehaviorAnalysisBackgroundService` (phân tích hành vi thi) giữ hàng đợi bằng `Channel` trong bộ nhớ. Việc đang dở trong cơ sở dữ liệu (`PROCESSING`, `PENDING`) được nhặt lại khi API khởi động.
- **Khi mở rộng:** khởi động lại mất hàng đợi trong bộ nhớ nhưng việc được nhặt lại (đúng thiết kế). Chạy hai bản thì cả hai cùng nhặt một việc vì chưa có khóa phân tán. Chưa thử.
- **Sẽ đổi:** nhận việc bằng cách khóa dòng (`FOR UPDATE SKIP LOCKED`) hoặc dùng hàng đợi ngoài; tách worker thành tiến trình riêng.

### 3. Dịch vụ chạy theo giờ
- **Hiện trạng:** `CourseGraceBackgroundService`, `DeadlineReminderBackgroundService`, `DigitalNewsBackgroundService`, `ProctoringRecordingRetentionBackgroundService` và `CoursePaymentReconciliationService` chạy trong chính API.
- **Khi mở rộng:** hai bản chạy mỗi việc hai lần (nhắc hạn gửi trùng, đọc tin hai lần). Riêng thanh toán có `row_version` nên chỉ một bên mở khóa học. Chưa thử hai bản.
- **Sẽ đổi:** chỉ một bản (hoặc một tiến trình riêng) chạy nhóm này, hoặc khóa theo tư vấn của PostgreSQL (`pg_try_advisory_lock`).

### 4. Bộ nhớ trong tiến trình
- **Hiện trạng:** giới hạn tần suất đăng nhập (`AuthRateLimitPolicies`, `EnterpriseTrialExtensions`) đếm trong bộ nhớ; bộ đệm tin tức và phân tích AI (`DigitalNewsCorpusCache`, `DigitalNewsInsightCache`, `AddMemoryCache`) cũng vậy. nginx có thêm giới hạn riêng cho các lệnh đăng nhập.
- **Khi mở rộng:** mỗi bản đếm riêng nên giới hạn thực tế nhân với số bản; bộ đệm mất khi khởi động lại và mỗi bản gọi AI riêng (tốn tiền, không sai kết quả).
- **Sẽ đổi:** giới hạn tần suất và bộ đệm dùng Redis.

## B. Kiến trúc

### 5. Một khối (monolith)
- **Lý do giữ:** một đội, một cơ sở dữ liệu, sự kiện miền chạy cùng giao dịch với lệnh lưu (nhất quán), triển khai một lần. Ở quy mô hiện tại chi phí tách dịch vụ lớn hơn lợi ích.
- **Khi mở rộng:** việc nặng (FFmpeg dựng video ký hiệu, phụ đề) tranh CPU với yêu cầu của người dùng trên cùng 4 nhân. Chưa đo mức tranh chấp này.
- **Sẽ đổi:** tách trước hết các worker nặng thành tiến trình riêng dùng chung cơ sở dữ liệu; các phần còn lại giữ nguyên.

### 6. Token đăng nhập trong `localStorage`
- **Hiện trạng:** `frontend/src/services/api-client.ts` đọc và ghi `accessToken`, `refreshToken` ở `localStorage`. Mã XSS chạy được trên trang thì đọc được token. CSP đang ở chế độ **chỉ báo cáo**, chưa chặn.
- **Sẽ đổi:** refresh token vào cookie `HttpOnly; Secure; SameSite` kèm chống CSRF, rồi bật CSP chặn thật sau một vòng duyệt trình duyệt (xem `docs/security/zap-baseline-2026-12.md`).

## C. Hạ tầng một máy

### 7. Ổ đĩa 30 GB
- **Hiện trạng:** video bài giảng (tối đa 500 MB mỗi video), video ký hiệu dựng ra, bản ghi bài thi, ảnh Docker và sao lưu cùng nằm trên một ổ. Chưa có hạn mức dung lượng và **chưa có cảnh báo đầy ổ**.
- **Khi mở rộng:** đầy ổ làm PostgreSQL ngừng ghi và hệ thống hỏng cùng lúc. `backup-daily.sh` giữ khoảng 11 bộ, mỗi bộ chép cả volume MinIO: với nhiều video có thể tự làm đầy ổ (chưa đo kích thước thật; mới đo với dữ liệu 1 MB).
- **Sẽ đổi:** giữ ít bản sao lưu tệp hơn, kiểm ổ trống trước khi sao lưu, cảnh báo khi ổ quá 80%, chuyển video sang kho ngoài.

### 8. Một máy, không dự phòng
- **Hiện trạng:** PostgreSQL, MinIO, nginx và API chung một VPS 4 GB RAM. **Chưa đo trên cấu hình này**; số liệu tải hiện có đo trên máy phát triển 8 GB, 4 nhân.
- **Khi mở rộng:** máy hỏng là sập toàn bộ; hết RAM thì hệ điều hành dừng một tiến trình bất kỳ.
- **Sẽ đổi:** đo trên bản sao cùng cấu hình, đặt giới hạn bộ nhớ cho container, tách cơ sở dữ liệu sang máy riêng khi cần.

### 9. Cổng của Docker
- **Hiện trạng:** `docker/docker-compose.yml` công bố `5432` (PostgreSQL), `9000` và `9001` (MinIO), `6379` (Redis) trên mọi giao diện mạng; Docker thường bỏ qua `ufw`. **Chưa kiểm trên VPS thật** cổng nào thực sự mở ra internet.
- **Sẽ đổi:** công bố các cổng này chỉ trên `127.0.0.1`; nginx và API gặp nhau qua mạng Docker nên không ảnh hưởng.

### 10. Sao lưu, giám sát, kiểm tra sức khỏe
- **Sao lưu** cùng máy với dữ liệu, không mã hóa, cron chưa cài (chi tiết ở `docs/operations/backup-restore.md`).
- **Giám sát:** chưa có theo dõi CPU, RAM, ổ đĩa, tỷ lệ lỗi 5xx và chưa có cảnh báo khi sập.
- **`/health`** chỉ trả "Healthy" cố định, không kiểm cơ sở dữ liệu, MinIO hay ổ đĩa; API chưa có healthcheck trong compose nên bước "deploy thành công" của `deploy-develop.sh` không chứng minh API chạy được.
- **Quay lại bản cũ khi deploy lỗi:** chưa có.

## D. Đã đo và chưa đo

| Đã đo (máy phát triển) | Chưa đo |
|---|---|
| 4 luồng chính với 50 người dùng ảo: 0% lỗi, p95 từ 89 đến 652 ms (dao động giữa các lần đo) | Trên VPS 4 nhân / 4 GB thật |
| Kế hoạch truy vấn, chỉ mục `audit_logs`, chi phí ghi | Chạy kéo dài nhiều giờ (soak), vượt ngưỡng (stress), nhiều tổ chức |
| Quét ZAP thụ động: không cảnh báo mức Cao | Quét có đăng nhập đủ vai trò; kiểm thử xâm nhập |
| Khôi phục thử từ sao lưu trên bản sao cục bộ | Khôi phục trên máy chủ thật; khôi phục đè lên cơ sở dữ liệu có sẵn |
| | Hai bản API chạy cùng lúc; mất điện giữa lúc ghi; đầy ổ đĩa; tắt PostgreSQL giữa chừng |
