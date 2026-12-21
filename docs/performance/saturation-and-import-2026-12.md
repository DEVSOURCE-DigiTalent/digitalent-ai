# Điểm bão hòa và nhập hàng loạt (đo 2026-12-17)

Đo trên **máy phát triển**, không phải máy chủ thật (VPS 4 vCPU / 4 GB). Điều kiện giống `load-test-2026-12.md`: i5-10300H 4 nhân / 8 luồng, 8 GB RAM, API `dotnet run -c Release` ở môi trường Development, PostgreSQL 16 trong Docker, k6 trong Docker, 200 người dùng mẫu, mỗi người dùng ảo một IP giả lập, 1 phút tăng + 3 phút giữ. API, PostgreSQL, k6 và các chương trình khác dùng chung 4 nhân. **CPU/RAM từng thành phần: chưa đo.** Commit `bdfd003a` cộng thay đổi chưa commit (không chạm đường xử lý được đo). Số liệu gốc: `scripts/loadtest/results/2026-12-17/*-vus100.json`, `*-vus200.json`.

## 1. Tăng người dùng ảo lên 100 và 200

p95 (ms); ngưỡng 800 ms; lỗi HTTP **0,00% ở mọi lần chạy**.

| Kịch bản | 50 ảo (đo 16/12) | 100 ảo | 200 ảo |
|---|---:|---:|---:|
| `pulse-overview` | 150,7 | 403,3 · 49,1 req/s | **2 091,7** · 58,1 req/s |
| `owner-dashboard` | 89,1 | 362,9 · 76,2 req/s | **2 729,1** · 88,9 req/s |
| `module-quiz` | 652,3 | **1 116,5** · 62,4 req/s | **4 900,6** · 41,8 req/s |

Theo điểm cuối (p95 ms): `course-progress` 105,6 → 530,1 → **3 090,6**; `learning-activity` 43,5 → 126,3 → 521,9; ở `module-quiz` bốn điểm cuối lần lượt 1 079 đến 1 200 (100 ảo) và 2 321 đến 5 030 (200 ảo).

Đọc số:

- **Ngưỡng 800 ms đạt ở 100 người dùng ảo cho `pulse-overview` và `owner-dashboard`, trượt ở `module-quiz`** (đã sát ngưỡng từ 50 ảo). Ở 200 ảo trượt cả ba.
- **Điểm bão hòa nằm giữa 50 và 100 người dùng ảo đối với làm bài ôn tập, giữa 100 và 200 đối với hai kịch bản đọc.** Dấu hiệu: số yêu cầu mỗi giây gần như không tăng (pulse-overview 49 → 58, module-quiz **giảm** 62 → 42) trong khi độ trễ nhân lên; hệ thống chỉ xếp hàng chứ không hỏng, không có lỗi nào.
- Trên máy này mỗi người dùng ảo nghỉ 1 đến 2 giây giữa hai thao tác, nên 100 người dùng ảo gần với 100 người đang thao tác liên tục chứ không phải 100 người "đăng nhập" nói chung. Số người dùng thật chịu được cao hơn, nhưng **chưa quy đổi**.
- Máy chủ thật có cấu hình khác (4 vCPU / 4 GB, Linux, nginx, TLS) nên **không dùng các con số này làm cam kết cho máy chủ thật**. Chúng cho biết hình dạng đường cong (đạt đến đâu thì bắt đầu xếp hàng) và điểm cần theo dõi: làm bài ôn tập, rồi báo cáo tiến độ khóa học của Owner (`course-progress`).
- Nguyên nhân của độ chậm ở `module-quiz` và `course-progress`: **chưa xác định** (cần CPU API và PostgreSQL trong lúc đo, `EXPLAIN` ở tải cao). Một lần chạy cho mỗi mức.
- `module-quiz` ở 200 ảo ghi 1 912 lần nộp bài, 4 208 vòng không nộp vì người dùng mẫu đã đạt (giới hạn cũ của kịch bản).

## 2. Nhập 200 nhân viên (`POST /members/invitations`)

Công cụ: `scripts/loadtest/import-members.py` (chỉ chạy với địa chỉ cục bộ) và `scripts/loadtest/fake-smtp.py` (máy chủ SMTP giả nghe 127.0.0.1, trả lời sau độ trễ cố định, không lưu thư, không gửi cho ai). Trước khi đo, gói demo (50 chỗ) được nâng lên 1 000 chỗ **trong cơ sở dữ liệu đo tải riêng**; với 50 chỗ thì 200 lời mời bị từ chối `Đã hết quyền sử dụng của gói.`.

| Tình huống | Thời gian | Kết quả |
|---|---:|---|
| 200 địa chỉ `@demo.nanglucso.pro.vn` (bỏ qua SMTP, chỉ cơ sở dữ liệu) | **1,5 giây** (7,5 ms mỗi lời mời) | 200 tạo, 0 từ chối |
| 200 địa chỉ thật, SMTP giả trả lời sau 300 ms, gọi thẳng API | **63,0 giây** (315 ms mỗi lời mời) | 200 tạo |
| Như trên, qua nginx dựng từ **cấu hình cũ** (`proxy_read_timeout` mặc định 60 giây) | 62,1 giây rồi **HTTP 504** | người dùng thấy lỗi, nhưng API vẫn tiếp tục gửi (máy chủ SMTP giả nhận thêm thư sau đó) và tạo lời mời |
| Như trên, qua nginx với **cấu hình mới** (location riêng, 300 giây) | 64,2 giây, **HTTP 200** | 200 tạo |

Điều rút ra:

1. Thời gian gần tuyến tính theo độ trễ của máy chủ thư vì **thư gửi lần lượt từng cái trong cùng một yêu cầu** (`InviteMembersUseCase`). Với Gmail thật độ trễ mỗi thư thường lớn hơn 300 ms (chưa đo), nên 200 người có thể mất vài phút.
2. **Lỗi thật đã bắt được:** với cấu hình nginx cũ, nhập từ 200 người trở xuống nhưng đủ chậm sẽ cho 504 dù việc vẫn chạy tiếp phía sau. Người dùng bấm lại sẽ gửi trùng (chưa thử lần bấm lại; lời mời trùng email có thể bị từ chối là "đã mời", **chưa kiểm**).
3. Đã sửa phần rẻ nhất: `docker/nginx/conf.d/default.conf` thêm `location = /api/v1/members/invitations` với `proxy_read_timeout` / `proxy_send_timeout` 300 giây (đã kiểm `nginx -t` và chạy lại như bảng trên). Đây là giảm nhẹ, không phải lời giải.
4. **Lời giải đúng, chưa làm:** đưa việc gửi thư ra hàng đợi nền (cùng hướng với mục O7 hàng đợi thử lại thư): API trả ngay sau khi tạo lời mời, thư gửi sau, trạng thái hiện trên danh sách. Ngoài phạm vi lần này vì đổi hành vi (lời mời "đã gửi" thành "đang gửi").
5. Giới hạn của lần đo: SMTP giả không mô phỏng lỗi tạm thời, giới hạn tần suất hay xác thực của Gmail.

## 3. Chưa đo

- Bảng điều khiển Owner với **500 nhân viên**: dữ liệu mẫu hiện cố định 200 người (`seed.sql`); chưa mở rộng.
- Tải lên theo từng đoạn (chunk upload) của video giám thị và tệp lớn: chưa đo.
- CPU/RAM của API và PostgreSQL trong lúc tải; ảnh hưởng của việc k6 chiếm CPU cùng máy.
- Cả bốn kịch bản chạy đồng thời.
