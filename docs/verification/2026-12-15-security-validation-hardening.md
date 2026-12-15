# Kết quả kiểm tra: bảo mật và validate (plan 2026-12-15)

Nhánh: `feature/DT-security-validation-password-redesign`. Mỗi dòng là một task đã chạy cổng kiểm tra; chưa commit khi ghi (người duyệt xem `git diff`).

## Task 1: gói có lỗ hổng và quét trong CI (2026-12-16)

**Cổng:** A + B (không có giao diện nên không cần cổng C).

| Hạng mục | Trước | Sau |
|---|---|---|
| `dotnet list DigiTalent.sln package --vulnerable --include-transitive` | `HtmlSanitizer` 8.1.870 (Moderate), `AngleSharp` 0.17.1 (Moderate), `System.Text.Json` 10.0.6 (High) | Không còn gói nào, cả 5 project |
| `npm audit --omit=dev --audit-level=high` | 11 lỗ hổng mức cao | 0 lỗ hổng, mã thoát 0 |
| `frontend/pnpm-lock.yaml`, `shadcn-ui` | Có | Đã xóa (không file nào nhập `shadcn-ui`) |

**Thay đổi:**
- `DigiTalent.Infrastructure.csproj`: `HtmlSanitizer` 8.1.870 → **11.0.88**; thêm `System.Text.Json` **10.0.16** (bản vá của GHSA-jhxf-6qff-p2jg; gói này vào qua `Anthropic` 13.1.0).
- Lệch so với plan: plan ghi "dòng 9.x", nhưng 9.0.967 vẫn kéo `AngleSharp` 0.17.1 (còn advisory Moderate, bản vá là AngleSharp ≥ 1.5.0). Chỉ dòng 10 trở lên dùng AngleSharp 1.x nên chọn 11.0.88 (AngleSharp 1.11.1).
- `frontend/package-lock.json` cập nhật bằng `npm audit fix` (không đổi khoảng phiên bản trong `package.json`, chỉ gỡ `shadcn-ui`).
- `backend-ci.yml`: bước "Scan packages for known vulnerabilities" (fail khi có `High` hoặc `Critical`). `frontend-ci.yml`: bước "Audit production dependencies" (`npm audit --omit=dev --audit-level=high`).
- Test mới `backend/tests/DigiTalent.Tests/Content/HtmlContentSanitizerTests.cs` (4 test) khóa hành vi lọc HTML qua lần nâng cấp: bỏ `script`, `onclick`, `onerror`, `<img>`, link `javascript:`; giữ định dạng khóa học, chỉ `text-align`; link https có `rel="noopener noreferrer"`.

**Kết quả đã chạy:**

| Lệnh | Kết quả |
|---|---|
| `dotnet build DigiTalent.sln` | 0 lỗi, 1 cảnh báo có sẵn (CS8629 ở `GetCourseAssignmentByIdUseCase.cs:57`, không do thay đổi này) |
| `dotnet test --filter "HtmlContentSanitizerTests\|PlatformCatalogTests\|EnterpriseResearchTests\|ContentAi"` | 30 qua / 30 |
| `dotnet test` toàn bộ | 1114 qua, 7 bỏ qua, **136 lỗi**: cả 136 cùng thông báo "PostgreSQL integration tests require DIGITALENT_TEST_POSTGRES_CONNECTION"; không có lỗi nào khác. Máy này không có PostgreSQL (Docker chưa chạy) nên **chưa chạy được 136 test này**; CI có PostgreSQL sẽ chạy. |
| `npx tsc -b` | sạch |
| `npm run lint` | 0 lỗi, 110 cảnh báo (nền trước đó 111) |
| `npx vitest run` | 1644 test qua / 1644, mã thoát 0 |
| Kiểm cổng CI | lệnh `grep` bắt chuỗi `High` chạy thử trên đầu ra thật: đi qua khi sạch, bắt đúng khi giả lập có `High`. Hai file workflow không có ký tự tab. Chưa chạy trên GitHub Actions. |

**Còn tồn tại, ghi nhận:**
- `npm audit` (kể cả dev) còn 5 phát hiện (2 moderate, 1 high, 2 critical) ở bộ công cụ test: `vitest`, `vite-node`, `esbuild` ≤ 0.24.2, `tinypool`. Chỉ có ở máy phát triển và CI, không vào bản build chạy thật. Sửa cần nâng `vitest` lên 5.x (đổi lớn), để làm riêng. Cổng CI chỉ quét dependency chạy thật nên không bị chặn bởi chúng.
- PyYAML không có trên máy nên không phân tích cú pháp YAML bằng thư viện; GitHub sẽ kiểm khi chạy.

## Task 2: đóng `FilesController`, chặn thoát đường dẫn lưu trữ (2026-12-16)

**Cổng:** A (backend, không có giao diện).

**Tìm nơi gọi:** `grep` trong `frontend/src`, `backend/src`, `backend/tests`, `docker`, `infra`, `scripts` không có nơi nào gọi `api/v1/files`. Chỉ hai chỗ tự sinh URL dạng `/api/v1/files/{key}` (`LocalFileStorageService.GetDownloadUrlAsync`, và nhánh dự phòng của `MinioFileStorageService`), và không mã nào dùng URL đó: mọi tệp đang phục vụ qua use case có kiểm quyền (đính kèm nhiệm vụ, tài liệu bài học, tài sản nền tảng, link ghi hình có chữ ký HMAC). Nên chọn phương án 3a: **xóa** `FilesController` (route cho mọi người dùng đã đăng nhập đọc bất kỳ khóa lưu trữ nào và tải lên thư mục tùy ý).

**Lỗi cũ chứng minh bằng test đỏ (15/20 test đỏ trước khi sửa):** `LocalFileStorageService` chỉ `Replace("..", "")` rồi cắt `/`, nên `C:/...`, `d:x`, `..\x`, `a/../../x` đều lọt hoặc bị viết lại thay vì bị chặn, và tên tệp hợp lệ `a..b.txt` bị xóa mất `..`.

**Sửa:** `LocalFileStorageService` đi qua một chỗ duy nhất: `NormalizeRelativePath` (chấp nhận cả `/` và `\`, bỏ phần rỗng và `.`, từ chối phần `..`, ký tự `:` và ký tự không hợp lệ trong tên tệp bằng 400 `INVALID_PATH`) rồi `ResolveFullPath` (`Path.GetFullPath` rồi kiểm tra còn nằm trong thư mục gốc, so sánh không phân biệt hoa thường trên Windows). `UploadAsync`, `AppendAsync`, `DownloadAsync`, `DeleteAsync`, `GetDownloadUrlAsync` đều dùng. Khác với plan: plan đặt tên `ResolveSafePath` và có bước URL-decode một lần; tôi **không** giải mã URL trong lớp lưu trữ, vì ASP.NET đã giải mã route trước đó và giải mã thêm lần nữa mới là lỗ hổng (`%252e%252e`). `%2e%2e` ở lớp này chỉ là một tên thư mục thường, test xác nhận kết quả là NotFound.

**Test mới (21):** `LocalFileStoragePathTests` (20 trường hợp: traversal bằng `/` và `\`, đường dẫn tuyệt đối, ổ đĩa, `%2e%2e`, xóa/nối tệp ngoài gốc không đụng tệp bí mật, thư mục upload thoát gốc không tạo gì, đường dẫn lồng nhau hợp lệ, `a..b.txt`, upload rồi tải lại) và `NoOpenFileEndpointTests` (không controller nào có route `api/v1/files`, để không ai thêm lại).

| Lệnh | Kết quả |
|---|---|
| `dotnet test --filter LocalFileStoragePathTests` trước khi sửa | 15 đỏ / 20 |
| cùng lệnh sau khi sửa | 20 qua / 20 |
| `dotnet build DigiTalent.sln` | 0 lỗi, 0 cảnh báo |
| `dotnet test --filter FileStorage` | 23 qua / 23 |
| `dotnet test` toàn bộ | 1135 qua (1114 trước + 21 mới), 136 lỗi: cả 136 vẫn là "PostgreSQL integration tests require DIGITALENT_TEST_POSTGRES_CONNECTION" như Task 1, không lỗi nào khác |

**Không làm được:** bước `curl` vào endpoint còn lại của plan không còn áp dụng vì endpoint đã bị xóa; chưa chạy API thật (cần PostgreSQL).

**Còn lại, ghi nhận:** `MinioFileStorageService.SanitizeKey` vẫn dùng `Replace("..", "")`. Khóa MinIO là khóa đối tượng, không phải đường dẫn tệp nên không thoát được thư mục, và chỉ nhận khóa do use case sinh ra, nên để nguyên; có thể đồng bộ cách chuẩn hóa sau.

## Task 3: kiểm tra nội dung tệp tải lên bằng magic bytes (2026-12-16)

**Cổng:** A (backend, không có giao diện).

**Lỗ hổng:** loại tệp chỉ lấy từ `Content-Type` và tên tệp do client gửi. Một tệp `.exe` hoặc HTML đặt tên `logo.png` với `image/png` được nhận và lưu như ảnh hợp lệ.

**Sửa:**
- `FileSignature.Matches(kind, head)` (mới, `Catalog/Common/FileSignature.cs`): ảnh = PNG, JPEG, GIF87a/89a, WebP (`RIFF....WEBP`); video = WebM (`1A45DFA3`) hoặc nguyên tử MP4/MOV (`ftyp`, `moov`, `mdat`, `wide`, `free`); PDF = bắt đầu bằng `%PDF-`; dưới 12 byte hoặc loại lạ thì sai.
- `UploadPlatformAssetUseCase` (đường tải qua API): đọc 16 byte đầu, trả stream về đầu, sai thì 400 `FILE_CONTENT_MISMATCH` và **chưa lưu gì**. Stream phải seekable (`IFormFile` luôn seekable), nếu không thì báo lỗi lập trình thay vì bỏ qua kiểm tra.
- Đường tải thẳng lên MinIO (trình duyệt PUT bằng URL ký sẵn, không qua API) là cửa thứ hai; plan chỉ nhắc đường API. `CompletePlatformAssetUploadUseCase` giờ đọc 16 byte đầu của đối tượng đã lưu bằng `IDirectFileStorageService.ReadHeadAsync` (mới, đọc theo khoảng `WithOffsetAndLength`, không tải cả video 500 MB về), sai thì xóa đối tượng đó và trả 400 `FILE_CONTENT_MISMATCH`.
- Hai test cũ dùng `new byte[10]` làm "ảnh/PDF" nên chuyển sang header thật (`PlatformCatalogTests`, `PlatformAssetDirectStorageTests`); đó là hành vi cố ý chặt hơn.

**Test mới (21):** `FileSignatureTests`: 7 header thật được nhận; 8 trường hợp nội dung sai loại bị từ chối (exe/HTML/PDF dưới dạng ảnh, PNG/exe dưới dạng video, exe/MP4 dưới dạng PDF, loại lạ); 3 độ dài ngắn; upload exe tên `.png` bị chặn và không gọi lưu trữ, không ghi DB; upload hợp lệ vẫn lưu đủ byte sau khi đọc đầu; tải thẳng sai nội dung bị chặn và xóa đối tượng. Test được viết trước, trạng thái "đỏ" là không biên dịch được vì chưa có `FileSignature`/`ReadHeadAsync`.

| Lệnh | Kết quả |
|---|---|
| `dotnet build DigiTalent.sln` | 0 lỗi, 0 cảnh báo |
| `dotnet test --filter "FileSignatureTests\|PlatformCatalogTests\|PlatformAssetDirectStorage\|EnterpriseResearch"` | 41 qua / 41 |
| `dotnet test` toàn bộ | 1156 qua (1135 trước + 21 mới), 136 lỗi: cả 136 vẫn là thiếu `DIGITALENT_TEST_POSTGRES_CONNECTION`, không lỗi nào khác |

**Chưa kiểm được:** `MinioFileStorageService.ReadHeadAsync` biên dịch và được mock trong test nhưng chưa chạy với MinIO thật (không có MinIO/Docker ở máy này). Cần thử một lần tải thẳng thật trên môi trường có MinIO.

**Giới hạn:** chỉ so 16 byte đầu, nên một tệp có đầu hợp lệ nhưng phần thân độc hại vẫn qua; đây là lớp chặn "đổi đuôi", không thay cho quét virus. PDF có rác trước `%PDF-` (hiếm, Acrobat cho phép trong 1024 byte đầu) sẽ bị từ chối. Các luồng tải khác (bài nộp nhiệm vụ `UploadMyTaskAttachment`, ghi hình thi) dùng quy tắc riêng và chưa nằm trong task này.
