# Đo tải bằng k6

Bốn kịch bản đo hệ thống chạy cục bộ. Kết quả và cách đọc nằm ở `docs/performance/load-test-2026-12.md`.

| Tệp | Đo gì |
| --- | --- |
| `login.js` | `POST /auth/login`, mỗi người dùng ảo một tài khoản mẫu và một IP giả lập |
| `pulse-overview.js` | nhân viên mở trang học: `GET /me/pulse/overview` |
| `owner-dashboard.js` | Owner mở bảng điều khiển: `learning-activity` và `course-progress` |
| `module-quiz.js` | nhân viên làm câu hỏi ôn tập: mở mô đun, nộp bài, mở lại trang của câu sai |

Mỗi kịch bản tăng dần lên 50 người dùng ảo trong 1 phút, giữ 3 phút, giảm 15 giây. Ngưỡng: p95 dưới 800 ms và lỗi dưới 1%,
tính riêng cho kịch bản và cho từng điểm cuối (số đo của lệnh chuẩn bị trong `setup()` không được tính). Không đạt thì k6
thoát với mã 99 và bản tóm tắt in dòng `TRƯỢT ngưỡng: <số đo>` nêu đúng chỗ trượt.

## An toàn

- Chỉ chạy trên máy cục bộ, không trỏ vào máy chủ dùng chung hay máy chủ thật.
- `seed.sql` từ chối chạy nếu tên cơ sở dữ liệu không kết thúc bằng `_load`. Dùng một cơ sở dữ liệu riêng, ví dụ
  `digitalent_load`, không dùng `digitalent`.
- Tài khoản dùng là tài khoản mẫu `*@digitalent.ai` (mật khẩu `Admin@1234`), không có dữ liệu người thật.

## Chuẩn bị

1. Một PostgreSQL tạm có cơ sở dữ liệu `digitalent_load` (ví dụ một container `postgres:16-alpine` ở cổng 55433).
2. Chạy API ở chế độ Development, trỏ vào cơ sở dữ liệu đó, để migration và bộ nạp dữ liệu demo chạy một lần:

   ```bash
   cd backend
   ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS=http://localhost:5000 \
   ConnectionStrings__DefaultConnection="Host=127.0.0.1;Port=55433;Database=digitalent_load;Username=digitalent_app;Password=..." \
   dotnet run --project src/DigiTalent.Api --no-launch-profile -c Release
   ```

   Nên chạy bản Release: bản Debug chậm hơn và làm số đo kém đại diện.
3. Nạp dữ liệu mẫu (chạy lại nhiều lần không nhân đôi dữ liệu):

   ```bash
   docker exec -i <container-postgres> psql -U digitalent_app -d digitalent_load -v ON_ERROR_STOP=1 < scripts/loadtest/seed.sql
   ```

   Chỉ tiêu: 200 người dùng `load0001..load0200@digitalent.ai`, 25 000 dòng `audit_logs`, 500 phiên giám thị với 50 000 dòng
   `proctoring_events`, 1 đến 3 lượt học mỗi người.

## Chạy

```bash
scripts/loadtest/run.sh                 # cả bốn kịch bản
QUICK=1 scripts/loadtest/run.sh login   # bản rút gọn 35 giây để thử một kịch bản
```

`run.sh` dùng `k6` nếu đã cài, không thì dùng image `grafana/k6` qua Docker (cần có sẵn image, script không tự tải).
Kết quả JSON (kèm ngày, máy, commit, số người dùng ảo) lưu ở `scripts/loadtest/results/<ngày>/`. Lệnh thoát khác 0 khi có
kịch bản trượt.

Biến đổi được: `BASE_URL`, `VUS` (mặc định 50), `QUICK=1`, `P95_MS` (800), `MAX_ERROR_RATE` (0.01), `COURSE_CODE` (`M1-F`),
`USER_EMAIL` và `USER_PASSWORD` (cho `owner-dashboard.js`), `DATA_SIZE` và `MACHINE` (ghi vào kết quả).

## Công cụ phụ

- `import-members.py`: đo `POST /members/invitations` với N người (mặc định 200). `--demo-addresses` bỏ qua SMTP; `--base https://localhost:8443 --insecure` để đi qua nginx dựng bằng `zap-stack.sh`. Chỉ chạy với địa chỉ cục bộ.
- `fake-smtp.py`: máy chủ SMTP giả trên 127.0.0.1:2525, trả lời sau `--delay-ms`, không lưu và không gửi thư. Trỏ API vào đó bằng `IndividualCommerce__Smtp__Host=127.0.0.1`, `__Port=2525`, `__EnableSsl=false` (đặt luôn `__UserName`, `__Password` giả để không dùng thông tin thật).
- Tăng tải: `VUS=100 scripts/loadtest/run.sh pulse-overview` (tối đa 200 người dùng mẫu). Kết quả chép đè cùng tên tệp trong ngày: đổi tên sau mỗi lần chạy.

## Hai điều cần biết khi đọc số đo

- **Giới hạn đăng nhập.** API cho tối đa 30 lần đăng nhập mỗi phút cho mỗi IP (`AuthRateLimitPolicies`). Từ một máy, mọi
  người dùng ảo cùng một IP nên chỉ đo được bộ giới hạn. Kịch bản gửi `X-Forwarded-For` riêng cho từng người dùng ảo; API tin
  header này từ loopback và mạng nội bộ (`ProxyHeaders`), nhờ vậy mỗi người dùng ảo giống một máy khách thật. Nghỉ 2,5 giây
  giữa hai lần đăng nhập để mỗi IP ở mức 24 lần mỗi phút.
- **Quiz cố ý nộp phương án đầu.** Kịch bản không biết đáp án nên thường chưa đạt, rồi mở lại các trang của câu sai để được
  làm tiếp. Đường đi này đúng với người học thật và ghi một `assessment_attempt` mỗi lần nộp.
