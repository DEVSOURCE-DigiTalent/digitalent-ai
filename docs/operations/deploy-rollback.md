# Triển khai và quay lại bản trước

Luồng: GitHub Actions (`.github/workflows/deploy.yml`) vào máy chủ qua SSH và chạy `bash /opt/digitalent-ai/scripts/deploy-develop.sh`. Script này viết lại ngày 2026-12-17 để **tự quay lại bản trước nếu bản mới không khỏe**.

## Cách chạy

1. Khóa `flock` (không chạy hai lần chồng nhau), ghi lại mã commit đang chạy.
2. Sao lưu tệp riêng của máy chủ (`.env`, cấu hình compose đã chỉnh), `git fetch` rồi `git reset --hard origin/develop`, trả lại tệp riêng, vá compose.
3. Dựng giao diện, `docker compose up -d --build`.
4. Chờ `GET /health/ready` (mặc định 15 lần, cách nhau 4 giây). Điểm này trả 200 khi cơ sở dữ liệu trả lời `SELECT 1` trong 3 giây **và** ổ đĩa còn trống từ `Health:MinFreeDiskMb` (mặc định 1024 MB); không thì 503 kèm `{"status":"NotReady","checks":{"database":"fail|ok","disk":"ok|low|fail"}}`. `/health` giữ nguyên là kiểm tra "tiến trình còn sống" (luôn 200 khi API chạy).
5. Không khỏe: `git reset --hard` về commit cũ, trả tệp riêng, dựng lại giao diện và container, chờ `/health/ready` lần nữa.

Mã thoát: **0** bản mới chạy tốt · **1** bản mới hỏng nhưng đã quay lại bản cũ và bản cũ khỏe · **2** quay lại xong mà vẫn không khỏe (cần người xử lý ngay), hoặc không có bản mới mà hệ thống vốn đã không khỏe. `docker image prune` chỉ chạy khi thành công.

Biến chỉnh được (để thử): `APP_DIR`, `LOCKFILE`, `BACKUP_DIR`, `HEALTH_ATTEMPTS`, `HEALTH_SLEEP_SECONDS`, `HEALTH_PATH`.

## Điều cần biết

- **Chỉ quay lại mã, không quay lại dữ liệu.** Migration cơ sở dữ liệu chỉ đi tới. Nếu bản mới đã chạy một migration rồi hỏng, bản cũ chạy trên lược đồ mới: phải viết migration theo kiểu mở rộng trước, bỏ sau (thêm cột trước, bỏ cột ở lần phát hành sau), và có bản sao lưu đêm hôm trước (xem `backup-restore.md`) cho trường hợp xấu nhất.
- **Script trong repo chưa tự có hiệu lực trên máy chủ.** Bản cũ của script sao lưu chính nó vào `/tmp/deploy-develop.sh.bak` rồi trả lại sau `git reset --hard`, nên bản mới trong repo bị ghi đè bởi bản cũ cho tới khi ai đó chép tay: `cp /opt/digitalent-ai/scripts/deploy-develop.sh /tmp/deploy-develop.sh.bak` sau lần `git pull` đầu, hoặc chép thẳng bản mới vào đúng vị trí. Tôi không có quyền vào máy chủ nên **chưa kiểm chứng** việc này trên máy thật.
- Nginx chuyển `/health/ready` được (location `/health` khớp theo tiền tố).

## Bằng chứng

`scripts/tests/deploy-develop.test.sh` chạy script thật với git, docker, curl, flock, sleep giả (5 tình huống, 21 kiểm tra): triển khai tốt; bản mới hỏng rồi quay lại tốt (mã 1, đã `reset` về đúng commit cũ, tệp riêng được trả); quay lại cũng hỏng (mã 2); khóa đang bị giữ; không có gì mới. Đổi `HEALTH_PATH` sang `/health` thì kiểm tra tương ứng trượt, tức bài thử bắt được lỗi.

Chạy thật trên API cục bộ: `/health/ready` → `{"status":"Ready","checks":{"database":"ok","disk":"ok"}}` (200); API trỏ vào cơ sở dữ liệu không với tới → `{"status":"NotReady","checks":{"database":"fail","disk":"ok"}}` (503, sau khoảng 3,1 giây) trong khi `/health` vẫn 200. Bảy bài kiểm tra đơn vị của `ReadinessChecker` đạt.
