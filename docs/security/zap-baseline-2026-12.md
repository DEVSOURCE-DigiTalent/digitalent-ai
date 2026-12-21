# Quét bảo mật ZAP baseline (2026-12-17)

Quét **thụ động** bằng OWASP ZAP (image `ghcr.io/zaproxy/zaproxy:stable`, người dùng đã đồng ý tải) trên hệ thống chạy cục bộ. Không có quét chủ động: không gửi mẫu tấn công.

## Phạm vi và cách chạy

| Mục | Giá trị |
|---|---|
| Web | `https://host.docker.internal:8443`: nginx 1.27.5 dựng từ **đúng** `docker/nginx/conf.d/default.conf` (chỉ đổi địa chỉ API, tên máy chủ, chứng chỉ tự ký bằng `sed` trên một bản sao; `scripts/loadtest/zap-stack.sh`), phục vụ bản dựng `vite build` của frontend |
| API | `http://host.docker.internal:5000/swagger/v1/swagger.json` (351 đường dẫn), API Release chạy `Development` trên cơ sở dữ liệu đo tải `digitalent_load`, kèm `Authorization: Bearer` của `owner@digitalent.ai` (tài khoản mẫu); SMTP trỏ vào cổng chết nên không gửi thư |
| Lệnh | `TARGET_URL=https://host.docker.internal:8443 scripts/loadtest/zap-baseline.sh` và `MODE=api TARGET_URL=…/swagger.json API_TOKEN=… scripts/loadtest/zap-baseline.sh` |
| Spider | web: 2 phút; API: ZAP đọc định nghĩa OpenAPI và gọi từng thao tác một lần với dữ liệu tự sinh |
| Báo cáo | `zap-report-2026-12.html`, `zap-api-report-2026-12.html` (sau), `…-before.html` (trước). Script xóa mọi chuỗi JWT khỏi báo cáo trước khi lưu: kiểm lại `grep` cả 4 file, 0 chuỗi JWT |

Script từ chối `TARGET_URL` không phải `localhost`, `127.0.0.1` hoặc `host.docker.internal`, và không tự tải image.

## Kết quả trước và sau

Số **loại** cảnh báo (mỗi loại có thể gặp ở nhiều URL):

| Quét | Lần | Cao | Trung bình | Thấp | Thông tin | WARN / PASS (ZAP) |
|---|---|--:|--:|--:|--:|---|
| Web | trước | 1 | 2 | 4 | 5 | 9 / 59 |
| Web | sau `server_tokens off` | **0** | 2 | **3** | 5 | 7 / 61 |
| API | trước | 0 | 0 | 3 | 4 | 3 / 117 |
| API | sau middleware `X-Content-Type-Options` | 0 | 0 | **2** | 4 | 2 / 118 |

Không có `FAIL` ở lần quét nào. Hai lần sửa dưới đây là các lần sửa duy nhất, mỗi lần quét lại một lần.

## Phân loại

### Đã sửa

| Cảnh báo | Mức | Nguyên nhân thật | Sửa |
|---|---|---|---|
| nginx Version with Known Vulnerabilities (20020) | Cao (độ tin cậy trung bình) | Header `Server: nginx/1.27.5`; ZAP tra phiên bản ra 32 lỗ hổng đã biết | `docker/nginx/conf.d/default.conf`: `server_tokens off;` → header chỉ còn `Server: nginx`, cảnh báo biến mất. **Chưa nói phiên bản đã vá**: ẩn phiên bản không vá lỗ hổng; xem "Việc còn lại" |
| Server Leaks Version Information via "Server" Header (10036) | Thấp | như trên | như trên (cùng một dòng cấu hình) |
| X-Content-Type-Options Header Missing (10021) | Thấp | Gọi thẳng API (không qua nginx) thì không có header | `Api/Extensions/SecurityHeaders.cs` + `Program.cs`: `UseApiSecurityHeaders()` đặt `nosniff` bằng `OnStarting`, nên có cả trên lỗi 4xx/5xx. Test `SecurityHeadersTests` (3 test): xanh, bỏ dòng đặt header thì cả 3 đỏ, trả lại thì xanh. Kiểm thật: `/health` 200 và `POST /auth/login` 415 đều có `X-Content-Type-Options: nosniff` |

### Chấp nhận (có lý do)

| Cảnh báo | Mức | Lý do |
|---|---|---|
| Content Security Policy (CSP) Header Not Set (10038) + CSP Report-Only Found | Trung bình / Thông tin | Chủ ý: CSP đang ở chế độ **chỉ báo cáo** (hardening Task 6), ZAP coi đó là "chưa đặt". Chuyển sang chặn thật cần một vòng duyệt trình duyệt (MediaPipe, video, PDF nhúng) chưa làm; ghi ở `docs/verification/2026-12-15-security-validation-hardening.md`. **Đây là việc còn mở, không phải đã xong** |
| Sub Resource Integrity Attribute Missing (90003) | Trung bình | Chỉ ở `<link>` tới `fonts.googleapis.com` (CSS phông). Google trả CSS khác nhau theo trình duyệt nên không có hash cố định để đặt `integrity`. Giảm rủi ro bằng CSP `style-src` giới hạn miền; nếu muốn bỏ hẳn, tự phục vụ phông (việc riêng) |
| Cross-Origin-Embedder / Opener / Resource-Policy Missing (90004) | Thấp | COEP `require-corp` làm hỏng tải tài nguyên từ `cdn.jsdelivr.net` (MediaPipe) và phông Google; COOP / CORP chưa có yêu cầu thật (không có dữ liệu nhạy cảm nạp chéo trang) và cần thử trên bài thi có camera. Không thêm khi chưa thử trình duyệt |
| Private IP Disclosure (API, `swagger.json`) | Thấp | `10.0.0.0` chỉ là ví dụ trong mô tả `X-Forwarded-For`; Swagger chỉ bật khi `Development`, môi trường thật không có tệp này |
| Re-examine Cache-control, Storable and Cacheable, Modern Web Application, Suspicious Comments (web); Non-Storable, Authentication Request Identified (API) | Thông tin | Chỉ để biết; tệp tĩnh được phép lưu đệm, các phản hồi API không được |
| Sensitive Information in URL (API, 3 URL) | Thông tin | Khớp chữ "pass" trong tham số lọc `Passed=true` và tham số `token=` của `GET /auth/reset-password/validate`. Cái sau là thiết kế cũ (liên kết đặt lại mật khẩu có token trong URL, một lần dùng, hết hạn); đổi sang POST là việc riêng và không có trong plan này |
| 403 (403 vị trí, API) | Thông tin | Token chủ doanh nghiệp không có quyền với các đường dẫn của quản trị nền tảng, và tham số tự sinh không đúng dữ liệu: đúng như mong đợi, chứng tỏ phân quyền chặn |

## Việc còn lại / giới hạn (không che)

- **Không phải kiểm thử xâm nhập.** ZAP baseline thụ động chỉ thấy header, cookie, bình luận và nội dung phản hồi. Nó **không** thử SQL injection, XSS, phá phân quyền theo từng vai trò hay giới hạn tần suất. Các mục đó đã được kiểm bằng test ở kế hoạch hardening.
- Quét API chỉ bằng **một** vai trò (chủ doanh nghiệp). Các thao tác dành cho quản trị nền tảng, mentor, quản lý, nhân viên chưa được quét có đăng nhập đúng vai trò.
- nginx quét là bản dựng cục bộ với chứng chỉ tự ký, không phải máy chủ thật: HSTS, chứng chỉ thật, `limit_req` trên mạng thật, tường lửa và phiên bản nginx của máy chủ thật **chưa quét**.
- Phiên bản nginx 1.27.5 là phiên bản image `nginx:1.27-alpine` tại thời điểm kéo. ZAP liệt kê 32 lỗ hổng đã biết cho bản này. **Chưa kiểm** bản trên máy chủ thật và chưa nâng; nên kéo lại image mới nhất của nhánh ổn định và quét lại. Ẩn phiên bản chỉ làm kẻ quét khó đoán, không vá được gì.
- Spider web chỉ 2 phút, SPA nên chủ yếu thấy `index.html`, `robots.txt`, `sitemap.xml` và tệp tĩnh: các màn hình sau đăng nhập **không** được quét thụ động qua trình duyệt.
- Quét API gọi mọi thao tác một lần bằng dữ liệu tự sinh trên cơ sở dữ liệu đo tải dùng một lần; sau quét: 209 người dùng, 0 đơn khóa học, không phát hiện thay đổi. Không chạy với cơ sở dữ liệu có dữ liệu thật.
- Khóa thanh toán payOS, mật khẩu SMTP trong `appsettings.json` **không** thuộc phạm vi này (đã hoãn theo yêu cầu).

## Chạy lại

```bash
cd frontend && npm run build
FRONTEND_DIST=frontend/dist scripts/loadtest/zap-stack.sh up
TARGET_URL=https://host.docker.internal:8443 scripts/loadtest/zap-baseline.sh
scripts/loadtest/zap-stack.sh down
```
