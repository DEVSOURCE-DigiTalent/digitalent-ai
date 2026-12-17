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

## Task 4: liên kết an toàn cho `pageUrl` và `doc.url` (2026-12-16)

**Cổng:** A + B + C.

**Lỗ hổng:** `PlatformFeedbacksPage` đặt `href={viewingItem.pageUrl}` và `CoursePathwayManager` đặt `href={doc.url}` cho văn bản do người dùng nhập. Một báo lỗi có `pageUrl = javascript:...` thành liên kết chạy mã khi Platform Admin bấm "Mở trang"; `CreateFeedbackValidator` chỉ giới hạn độ dài.

**Lệch so với plan (có chủ ý):** plan bắt `PageUrl` phải là http(s) hoặc đường dẫn tương đối. Nhưng ô "Gặp lỗi ở đâu?" là **văn bản tự do** (gợi ý: "Trang Lộ trình, khi bấm Bắt đầu khóa An toàn thông tin"; dữ liệu mock cũng có "trang cá nhân"), nên luật của plan sẽ trả 400 cho mô tả bình thường. Cách làm: 
- Lưu trữ: `SafeUrl.HasDangerousScheme` chặn văn bản bắt đầu bằng `javascript:`, `data:`, `vbscript:`, `file:`, `blob:` (bỏ khoảng trắng, tab, xuống dòng giữa tên scheme vì trình duyệt cũng bỏ chúng); thông báo "Địa chỉ trang không hợp lệ.".
- Hiển thị: `SafeUrl.IsHttpOrRelative` (C#) và `safeHref` (TS) là danh sách cho phép: chỉ http(s) có host hoặc một đường dẫn bắt đầu bằng đúng một `/` (không `//`, không `/\`). Chuỗi khác hiện là chữ, không là liên kết; dữ liệu cũ có sẵn trong DB cũng được vô hiệu theo cách này.

**Thay đổi:** `SafeUrl.cs`, `lib/safe-url.ts`; `CreateFeedbackValidator`; `PlatformFeedbacksPage` (nút "Mở trang" chỉ có khi `safeHref` trả giá trị; thêm `rel="noopener noreferrer"`); `CoursePathwayManager` (`href={safeHref(doc.url)}`, và thêm tài liệu không phải http(s) bị từ chối với thông báo); `FeedbackDialog` (báo lỗi dưới ô, nút Gửi khóa).

**Lỗi tìm ra bằng test:** `FeedbackDialog.handleSubmit` không tự kiểm tra hợp lệ, chỉ nút Gửi bị `disabled`; gửi form trực tiếp (Enter trong ô, hoặc submit bằng mã) vẫn gọi API. Đã thêm `if (!isValid) return;`.

**Test mới (94):** `SafeUrlTests` (C#, 48 trường hợp gồm validator) · `safe-url.test.ts` (38) · `FeedbackDialog.pageUrl.test.tsx` (8: bốn giá trị nguy hiểm bị chặn và không gọi `create`, bốn giá trị hợp lệ gửi nguyên văn).

| Lệnh | Kết quả |
|---|---|
| `dotnet test --filter Feedback` | 65 qua / 65 |
| `dotnet test` toàn bộ | 1204 qua, 136 lỗi: cả 136 vẫn là thiếu `DIGITALENT_TEST_POSTGRES_CONNECTION` |
| `npx tsc -b` | sạch |
| `npm run lint` | 0 lỗi, 110 cảnh báo (không tăng) |
| `npx vitest run` | 238 file, 1690 test qua |

**Cổng C (giao diện), dùng trình duyệt tích hợp của ứng dụng, mock mode `http://localhost:5174`, 1440x900:** Playwright MCP không kết nối được (cần tiện ích Chrome và người dùng cho phép nối), nên dùng trình duyệt tích hợp thay thế. Đăng nhập `platform@digitalent.ai` (tài khoản demo), mở `/platform/bug-reports`:
- Báo lỗi có `pageUrl = javascript:alert(document.domain)` (thêm tạm vào dữ liệu mock rồi **đã gỡ**, `git diff` của file mock rỗng): ngăn kéo hiện đoạn chữ, **không có nút "Mở trang"**, DOM không có `<a href^="javascript">`. Ảnh: `docs/verification/2026-12-15-security-validation-hardening/task-4/1-javascript-url-no-link.jpg`.
- Báo lỗi `#BUG-0009` có `pageUrl = /enterprise/me/courses`: nút "Mở trang" có `href="/enterprise/me/courses"`, `target="_blank"`, `rel="noopener noreferrer"`. Ảnh: `.../2-valid-path-link.jpg`.
- Không có lỗi console liên quan (không đọc thêm console vì không đổi mã tải trang).

**Chưa kiểm bằng mắt:** hộp thoại "Báo lỗi" ở tài khoản người dùng. Ở mock mode, `employee@` và `owner@` đều ra "Truy cập bị từ chối" tại `/enterprise/me/bug-reports` và `/enterprise/bug-reports` (mock RBAC không có quyền `feedback.*`; không do thay đổi này). Hành vi của hộp thoại được kiểm bằng test thành phần ở trên (thông báo, `aria-invalid`, nút khóa, không gọi API). Chưa chụp ảnh breakpoint 768/390 và sáng/tối vì thay đổi giao diện chỉ là một dòng lỗi và một nút ẩn có điều kiện.

**Còn lại, ghi nhận:** (1) mock RBAC thiếu quyền `feedback.*` nên màn hình góp ý của người dùng không mở được ở mock mode; sửa ở `mock-rbac.ts` nằm ngoài task này. (2) `PlatformFeedbacksPage` xuất CSV ghi `pageUrl` thô; một ô bắt đầu bằng `=` có thể thành công thức khi mở bằng Excel (CSV injection), cân nhắc ở Task kiểm tra đầu vào. (3) Mục `frontend-mock` được thêm vào `.claude/launch.json` (thư mục chưa theo dõi, không commit) để các cổng giao diện sau chạy được ở mock mode.

## Rà soát sau Task 4 (2026-12-16)

**Lỗi do Task 2 gây ra, tìm thấy khi rà lại và đã sửa:** `LocalFileStorageService.UploadAsync` giữ nguyên đuôi tệp do client chọn. Tên như `anh.p:ng` hoặc `a.<b>` tải lên được nhưng khóa lưu trữ sinh ra bị chính bộ chuẩn hóa mới từ chối khi tải lại (400 `INVALID_PATH`), tức tệp mất khả năng đọc. Thêm test `Upload_then_download_works_whatever_the_client_file_name` (5 tên, 2 tên đỏ trước khi sửa) và `SafeExtension` (chỉ giữ đuôi `.` + 1 đến 10 chữ hoặc số, còn lại bỏ). 63 test liên quan (`FileStorage`, `PlatformCatalog`, `FileSignature`) qua.

**Việc còn mở:** xem phần trả lời trong cuộc trò chuyện (136 test PostgreSQL, chạy CI trên GitHub, MinIO thật, chạy trên Linux, HtmlSanitizer 11 với nội dung khóa học thật).

## Kiểm chứng bổ sung bốn task đầu (2026-12-16)

Môi trường: PostgreSQL 16 và MinIO (`minio/minio:latest`) chạy bằng Docker, tạm thời, đã xóa sau khi xong; mật khẩu sinh ngẫu nhiên, không ghi vào kho mã.

**1. Toàn bộ backend với PostgreSQL thật.** Trước đó 136 test không chạy được. Kết quả: **1345 qua, 0 lỗi, 7 bỏ qua** (cả 7 là test FFmpeg, máy không có `ffmpeg`, `FfmpegFact` tự bỏ qua). Sau khi thêm test mới: **1349 qua, 0 lỗi, 7 bỏ qua**, build 0 cảnh báo. Smoke test API sống của CI (`backend/scripts/smoke_api.py`: health, đăng nhập, tạo phòng ban, quyền nhân viên) qua trên cùng DB.

**2. MinIO thật, lỗi tìm thấy ở Task 3 và đã sửa.** `ReadHeadAsync` dùng `GetObject` có khoảng byte của Minio 7.0.0. Với máy chủ thật, client ném `PartialContentException` vì xem phản hồi HTTP 206 là lỗi, nên **mọi lần tải thẳng lên MinIO đều hỏng ở bước hoàn tất**; mock không bắt được. Đã thay bằng URL ký sẵn ngắn hạn (60 giây) cộng header `Range: bytes=0-15`, chỉ đọc đúng số byte cần kể cả khi máy chủ bỏ qua `Range`. Bốn test mới `MinioIntegrationTests` (thuộc `Category=Minio`, tự bỏ qua nếu không đặt `DIGITALENT_TEST_MINIO_ENDPOINT`, `..._ACCESS_KEY`, `..._SECRET_KEY`): đọc 16 byte đầu của tệp 5 MB, tệp ngắn hơn 16 byte, tệp `.exe` mang tên `logo.png` tải thẳng lên bị từ chối `FILE_CONTENT_MISMATCH` và **đối tượng bị xóa khỏi MinIO**, PNG thật được nhận. Cả bốn qua.

**3. Cổng quét lỗ hổng của CI.** Dự án thử với `System.Text.Json 8.0.4` (có lỗ hổng High, GHSA-8g4q-xg66-9fp4): `dotnet list package --vulnerable` liệt kê, bước kiểm tra trong `backend-ci.yml` ra FAIL như mong muốn. Chưa chạy trên GitHub Actions thật.

**4. HtmlSanitizer 8.1.870 so với 11.0.88.** Hai bản chạy cùng cấu hình `HtmlContentSanitizer` trên 53 đầu vào (nội dung trình soạn: đoạn, tiêu đề, danh sách lồng, căn lề, trích dẫn, link http/mailto/tương đối, thực thể HTML, tiếng Việt, HTML hỏng, 50 000 ký tự; và 30 vector tấn công). Kết quả: **giống hệt nhau ở cả 53**, bản 11 không để lọt thẻ hoặc thuộc tính thực thi nào. Hành vi cũ được ghim thành 25 test mới trong `HtmlContentSanitizerTests` (9 kết quả chính xác, 16 vector tấn công); 29/29 qua. Không còn nghi ngờ gì về việc nâng bản làm đổi nội dung khóa học đã lưu, với tập này.

**5. Lỗi Task 2 (đuôi tệp lạ)** đã sửa ở mục trên, giữ nguyên.

**Chưa làm được:** chạy test đường dẫn trên Linux (CI ubuntu), vì máy chưa có image .NET Linux; bước quét CI trên GitHub thật; dịch vụ FFmpeg (7 test); MinIO thật chỉ kiểm bằng khóa thử, chưa kiểm cấu hình nginx / CORS của bản triển khai.

## Task 5: lọc HTML của quản trị viên bằng DOMPurify (2026-12-16)

**Cổng:** B + C.

**Điểm nguy hiểm:** năm chỗ ghi chuỗi HTML thẳng vào trang: `BlockCard` (khối chữ), `FinalEditor` (đề cuối khóa), `LearnerPreview` (xem thử đề), `ModuleAiPanel` (bản AI viết lại), `SuggestionBoard` (`innerHTML`, trang AI gợi ý). Server đã lọc khi lưu (`HtmlContentSanitizer`), nhưng dòng dữ liệu cũ, hay đường đi khác, đến thẳng trang mà không qua lớp đó. Con đường người học đọc (`RichText`) vốn an toàn: dựng lại bằng React, bỏ mọi thuộc tính. Các điểm khác trong mã nguồn: `CertificateDocument` (SVG mã QR do thư viện `qrcode` vẽ, không phải chữ người dùng), `RichTextEditor.setContent` (TipTap đọc qua schema của nó), `CatalogLessonContent` / `lesson-sections.ts` (đi qua `RichText`).

**Lệch so với plan (có chủ ý, đã nêu):** plan cho phép `img` và `table`. Bỏ cả hai: server cũng bỏ chúng, trình soạn không tạo ra, và `img` còn tải tài nguyên ngoài khi xem. Giữ đúng bộ thẻ và quy tắc của server (đoạn, tiêu đề, danh sách, in đậm/nghiêng, trích dẫn, `a`, `span`, thêm `code`/`pre`/`hr` vì trình soạn tạo ra chúng); `style` chỉ còn `text-align`; link chỉ http(s), mailto hoặc đường dẫn không có scheme, luôn thêm `target="_blank" rel="noopener noreferrer"`; mọi thuộc tính khác (`id`, `class`, `data-*`, `aria-*`, `on*`) bị bỏ.

**Thay đổi:** `frontend/src/lib/sanitize-html.ts` (`sanitizeHtml`), thêm `dompurify ^3.5.1` (kéo thêm `@types/trusted-types`, tùy chọn); bọc 5 điểm ghi bằng `sanitizeHtml(...)`, mỗi file đúng 2 dòng (import và chỗ ghi). `npm audit --omit=dev`: 0 lỗ hổng.

**Test mới (16):**
- `sanitize-html.test.ts` (11): `strips_script_tags`, `strips_event_handlers`, `strips_javascript_href` (7 biến thể: hoa thường, tab chen giữa, `&#10;`, `&#x6A;`, `data:`, `vbscript:`), `keeps_basic_formatting`, `forces_links_safe_rel`, link hợp lệ giữ nguyên, chỉ giữ `text-align`, bỏ thuộc tính khác, 11 vector tấn công (iframe, object, svg, math, style, img theo dõi, form, base/meta, noscript, mXSS, video/template), ổn định khi lọc hai lần, đầu vào rỗng.
- `html-sinks.test.ts` (2): quét mã nguồn `src/**`, mọi chỗ `dangerouslySetInnerHTML` / `innerHTML =` / `insertAdjacentHTML` / `document.write` / `outerHTML =` phải được bọc `sanitizeHtml(` (trừ SVG mã QR, có ghi lý do); chỗ ghi HTML thô mới thêm vào sẽ làm test đỏ. Test thứ hai khẳng định quét đúng 5 file đã biết.
- `FinalEditor.test.tsx` (+1), `ModuleAiPanel.test.tsx` (+1, bản viết lại và trang gợi ý stream): render HTML độc, xác nhận còn chữ và `<strong>`, không còn `img`/`script`, link `javascript:` mất `href`, HTML không chứa `onerror`.

**Kiểm tra đột biến (test có bắt lỗi thật không):** phá từng quy tắc của `sanitizeHtml` (cho mọi URI, giữ nguyên style, bỏ `rel`, cho `img`, cho `data-*`) làm 1 đến 2 test đỏ mỗi lần; gỡ lớp lọc ở `BlockCard` làm cả hai test quét đỏ; gỡ ở `FinalEditor`, `ModuleAiPanel`, `SuggestionBoard` mỗi lần làm đúng 1 test hành vi đỏ. Khôi phục xong tất cả xanh, `git diff` đối chiếu đúng.

| Lệnh | Kết quả |
|---|---|
| `npx tsc -b` | sạch |
| `npm run lint` | 0 lỗi, 111 cảnh báo; nền (không có thay đổi này) cũng 111 theo cùng cách đếm, nên Task 5 thêm 0 |
| `npx vitest run` | 240 file, 1705 test qua (trước 238 file, 1690) |
| `npm audit --omit=dev --audit-level=high` | 0 lỗ hổng |

**Cổng C (trình duyệt tích hợp, mock mode `localhost:5174`, 1440x900, `platform@digitalent.ai` demo):** Playwright MCP không kết nối được (như Task 4). Tạm tiêm vào dữ liệu giả của khối chữ khóa A1-F (`/platform/versions/5/courses/crs-A1-F?s=0`) đoạn: căn giữa kèm `color:red`, chữ đậm, link `javascript:`, link https, `<img src=x onerror="window.__xss=1">`, `<script>window.__xss=2</script>`, danh sách. Dữ liệu giả đã hoàn tác (`git diff` file mock rỗng, `grep XSS-TEST` 0).
- **Trước (tạm gỡ lớp lọc ở `BlockCard` để chứng minh mối nguy):** có `img`, có `onerror`, có link `javascript:`, và **`window.__xss === 1`: mã đã chạy**.
- **Sau (mã đã sửa):** `img`, `script`, `iframe`, `svg`, `style` = 0; thuộc tính `on*` = 0; link `javascript:` = 0 (thẻ `<a>` mất `href`); `window.__xss` rỗng. `style="text-align: center"` còn, `color:red` bị bỏ; link https có `target="_blank" rel="noopener noreferrer"`; `<strong>` và `<li>` hiển thị bình thường. Ảnh: `docs/verification/2026-12-15-security-validation-hardening/task-5/1-after-sanitized-block.jpg`.
- Đã hoàn lại cửa sổ về mặc định và dừng máy chủ xem trước tôi bật.

**Chưa kiểm bằng mắt / giới hạn:** `FinalEditor`, `ModuleAiPanel`, `SuggestionBoard` chỉ kiểm bằng test hành vi cộng đột biến (bản AI cần khóa Gemini nên mock mode không dựng được); `LearnerPreview` chỉ nằm trong test quét mã nguồn vì dựng cả khóa mới có chỗ ghi đó; chỉ đo ở 1440 px (thay đổi không đổi bố cục, `div` giữ nguyên lớp CSS). `sanitizeHtml` dùng `window` nên chỉ chạy ở trình duyệt, dự án chưa có SSR.


## Task 6: Giới hạn đăng nhập, băm giả, header nginx

**Phát hiện thêm:** backend chưa đọc `X-Forwarded-For` (không có `UseForwardedHeaders`), nên sau nginx mọi người dùng cùng một IP và giới hạn theo IP của plan sẽ khóa cả hệ thống. Thêm `ProxyHeaders.Options` (`Api/Extensions/ProxyHeaders.cs`) và `app.UseForwardedHeaders(...)` làm bước đầu tiên: chỉ tin header từ loopback, 10/8, 172.16/12, 192.168/16, fc00::/7 (thêm mạng khác bằng `ForwardedHeaders:KnownNetworks`), `ForwardLimit = 1`.

**Đã sửa:**
- `Api/Extensions/AuthRateLimitPolicies.cs` (mới): policy `auth-login` (30 lần/phút/IP) và `auth-email` (12, giữ nguyên).
- `AuthController`: `auth-login` cho `login`, `reset-password`, `reset-password/validate`, `verify-email`; ba lệnh gửi email vẫn `auth-email`.
- `LoginUseCase`: email không có tài khoản vẫn chạy `Verify(password, DummyPasswordHash)` (hash BCrypt cost 11 thật, cùng độ dài với hash do `PasswordHasher` tạo), cùng thông báo với sai mật khẩu.
- `docker/nginx/conf.d/default.conf`: vùng `limit_req` 60 lần/phút/IP, burst 30, trả 429, chỉ cho các đường login / forgot / reset / verify (không cho `/auth/me`, `/auth/refresh`); header HSTS (không `preload`), `nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy` (camera, micro, chia sẻ màn hình của chính trang), `Content-Security-Policy-Report-Only` (nguồn lấy từ `grep https://` trong `frontend/src`).

**Lệch plan có chủ ý:** (1) 30 lần/phút thay vì 10: một công ty vài trăm người cùng một địa chỉ mạng vào làm bài cùng giờ không bị chặn oan, tài khoản vẫn bị khóa riêng sau 5 lần sai; (2) không khóa thêm theo email ở bộ giới hạn vì `LoginPolicy` đã làm; (3) `SAMEORIGIN` thay vì `DENY` vì trình soạn khóa học nhúng PDF của hệ thống bằng iframe; (4) nginx chỉ giới hạn các đường nhạy cảm của `/api/v1/auth/`, không giới hạn cả thư mục.

**Cổng A (PostgreSQL 16 thật trong Docker tạm, đã xóa):**
| Lệnh | Kết quả |
|---|---|
| `dotnet test --filter "AuthRateLimitTests\|LoginUseCaseTests"` | 20 qua (12 + 8), 0 lỗi |
| Thử phá: bỏ dòng `Verify(..., DummyPasswordHash)` | `UnknownEmail_StillVerifiesAHash` đỏ; khôi phục thì xanh |
| Thử đỏ trước: hash giả giữ chỗ | `DummyPasswordHash_HasTheCostOfARealHash` báo độ dài 18 thay vì 60 |
| `dotnet test` toàn bộ | **1385 qua, 0 lỗi, 11 bỏ qua** (7 FFmpeg, 4 MinIO: không bật dịch vụ). Cảnh báo CS8629 ở `GetCourseAssignmentByIdUseCase.cs` có từ trước |

Test: mỗi action có đúng policy (7), 30 lần qua rồi từ chối, mỗi IP đếm riêng, địa chỉ lấy từ `X-Forwarded-For` khi peer là mạng Docker, header tự gửi từ peer công khai bị bỏ qua, mục giả đầu chuỗi (`1.2.3.4, 198.51.100.23`) không đổi địa chỉ bị đếm, khác thông báo giữa email lạ và sai mật khẩu = không.

**Cổng D (nginx 1.27-alpine, đúng image của compose; chứng chỉ tự ký dùng một lần; API thật `dotnet run` trên cơ sở dữ liệu tạm):**
- `nginx -t` với đúng `docker/nginx/conf.d/default.conf`: `syntax is ok`, `test is successful`.
- `curl -skI https://localhost:8443/`: có đủ 6 header (HSTS, nosniff, SAMEORIGIN, Referrer-Policy, Permissions-Policy, CSP-Report-Only).
- Đăng nhập đúng `owner@digitalent.ai` qua nginx: **200**.
- 40 lần `GET /auth/me` qua nginx: không lần nào 429 (tất cả 401 vì chưa có token).
- 70 lần đăng nhập email lạ qua nginx: 29 lần đầu **401**, từ lần 30 trở đi **429**.
- Gọi thẳng API với `X-Forwarded-For: 198.51.100.1` 35 lần: 30 lần **401** rồi 5 lần **429**; địa chỉ `198.51.100.2`: **401** (đếm riêng); `9.9.9.9, 198.51.100.1`: **429** (mục giả bị bỏ qua).
- `forgot-password` 14 lần: 12 lần **200**, 2 lần **429** (`auth-email` vẫn đúng).
- Đã xóa container nginx, dừng API, xóa PostgreSQL tạm và chứng chỉ.

**Chưa kiểm được / giới hạn:** CSP đang ở chế độ chỉ báo cáo và chưa có vòng duyệt trình duyệt thật trên bản dựng (cần mở các màn hình dùng MediaPipe, video nhúng, PDF với bản dựng có nginx rồi đọc console trước khi đổi sang chặn); `limit_req` đếm theo `$binary_remote_addr` nên khi nginx đứng sau một bộ cân bằng tải khác cần `real_ip` đúng; backend chỉ tin mạng riêng + `KnownNetworks` cấu hình; chưa chạy trên Linux/GitHub Actions.


## Task 7: Một luật mật khẩu, tính theo byte

**Đã sửa:**
- `Application/Common/PasswordPolicy.cs`: `MinLength = 8` ký tự, `MaxBytes = 72` (UTF-8), `HasValidLength`, `IsCommon`, `IsSameAsEmail`, `EnsureValid(password, email, field)` (ném 400 kèm mã `PASSWORD_TOO_SHORT|TOO_LONG|TOO_COMMON|SAME_AS_EMAIL`), `LengthMessage` / `CommonMessage` / `EmailMessage`. Lý do tính byte: BCrypt chỉ đọc 72 byte đầu; 30 chữ "ế" dài 90 byte, 18 ký tự cuối không được kiểm khi đăng nhập.
- Danh sách mật khẩu phổ biến: một file `Application/Common/common-passwords.json` (hợp của danh sách backend và frontend, 26 mục, chữ thường), nhúng vào assembly; `frontend/src/lib/common-passwords.json` là bản sao mà `features/auth/validation.ts` import. Test `FrontendCopyOfTheList_IsTheSameAsTheBackendOne` làm hai bản không lệch được.
- Mọi nơi dùng chung luật: đổi mật khẩu (`ChangePasswordUseCase`), đặt lại (`ResetPasswordUseCase`, thêm kiểm "không trùng email"), kích hoạt lời mời (validator + use case), đăng ký doanh nghiệp dùng thử và nhận lời mời dùng thử (`TrialService`, hàm `Password()` cũ đã xóa). Đăng ký cá nhân làm ở Task 8.
- Đổi mật khẩu: kiểm "trùng email" nay trả mã `PASSWORD_SAME_AS_EMAIL`; "trùng mật khẩu hiện tại" vẫn `PASSWORD_REUSED` (trước đây gộp một mã, không có test hay nơi nào ở frontend dựa vào mã đó).

**Lệch plan có chủ ý:**
1. File danh sách đặt trong `backend/src/DigiTalent.Application/Common/` thay vì `docs/security/`: Docker build của API chỉ có `backend/src` trong ngữ cảnh build (`docker/docker-compose.yml`, `context: ../backend`), nhúng file ở `docs/` sẽ làm hỏng bản dựng.
2. Tối thiểu 8 **ký tự**, tối đa 72 **byte** (plan ghi cả hai theo byte): theo byte thì 3 chữ có dấu (9 byte) đã đạt mức tối thiểu. Thông báo: "Mật khẩu phải từ 8 ký tự và không quá 72 byte; chữ có dấu chiếm nhiều byte hơn."
3. Giới hạn trên đổi từ 128 ký tự xuống 72 byte cho lời mời, đặt lại, đổi mật khẩu (trước đó mật khẩu 73 đến 128 ký tự được nhận nhưng BCrypt cắt bớt).

**Cổng A (PostgreSQL 16 thật trong Docker tạm, đã xóa):**
| Lệnh | Kết quả |
|---|---|
| `dotnet build` | 0 lỗi; một cảnh báo CS8629 ở `GetCourseAssignmentByIdUseCase.cs` có từ trước |
| `dotnet test --filter "PasswordPolicyTests\|AccountRecoveryRulesTests\|TrialLifecycleTests\|Invitation"` | 64 qua, 0 lỗi |
| Thử phá 1: đếm ký tự thay vì byte | 5 test đỏ (2 ở `PasswordPolicyTests`, 1 reset, 1 đổi mật khẩu, 1 đăng ký dùng thử) |
| Thử phá 2: bản frontend của danh sách thiếu một mục | `FrontendCopyOfTheList_IsTheSameAsTheBackendOne` đỏ |
| `dotnet test` toàn bộ | **1410 qua, 0 lỗi, 11 bỏ qua** (7 FFmpeg, 4 MinIO) |

Test mới: 72 byte qua, 73 byte không; 24 chữ "ệ" (72 byte) qua, 25 (75 byte) không; 30 chữ "ế" báo đúng thông báo byte; dưới 8 ký tự, rỗng, toàn khoảng trắng, null không qua; so khớp danh sách không phân biệt hoa thường và khoảng trắng; mọi mục của file danh sách đều `IsCommon`; mật khẩu trùng email (hoa thường, có khoảng trắng) bị từ chối ở `EnsureValid`; đặt lại, đổi mật khẩu, đăng ký dùng thử và kích hoạt lời mời cùng từ chối 73 byte; đặt lại và đổi mật khẩu từ chối 30 chữ "ế" và email.

**Cổng B (frontend, vì `validation.ts` đổi nguồn danh sách):**
| Lệnh | Kết quả |
|---|---|
| `npx tsc -b` | thoát 0 |
| `npm run lint` | 0 lỗi, 111 cảnh báo (bằng mức nền) |
| `npx vitest run` | **240 file, 1705 test qua** |

Một test cũ (`enterprise-trial.test.tsx`) dùng `Admin@123456` làm ví dụ "mật khẩu mạnh"; chuỗi này nằm trong danh sách backend nên nay là mật khẩu phổ biến (đúng theo luật hợp nhất). Đổi test sang `Kh0a-Hoc#Nang-Luc`; tìm không thấy chỗ nào khác trong mã dùng chuỗi đó.

**Chưa làm / giới hạn:** form frontend (trang dùng thử `PublicTrialPages.tsx`, `validation.ts` tối đa 128) vẫn đếm 8 đến 72 hoặc 128 **ký tự**, chưa đếm byte: đó là việc của plan đổi mật khẩu (Task 1 mirror hằng số sang TypeScript), nên hiện người dùng gõ chữ có dấu quá 72 byte sẽ thấy lỗi từ server chứ chưa thấy ngay trên form. Chưa thêm gì vào đăng nhập (không áp luật). Chưa chạy trên Linux/GitHub Actions.


## Task 8: Kiểm tra đăng ký cá nhân

**Đã sửa:** `IndividualCommerceService.StartRegistrationAsync` gọi `ValidateRegistration` (private, cùng file) thay cho các kiểm tra viết tay:
- họ tên sau khi cắt khoảng trắng: rỗng → 400 `fullName` / `REQUIRED`, quá 200 → `TOO_LONG`;
- email (cắt, chữ thường): quá 255 → `email` / `EMAIL_TOO_LONG`; sai định dạng → `INVALID_EMAIL`. Cách kiểm: `MailAddress.TryCreate`, `Address` phải bằng đúng chuỗi nhập (loại dạng `Tên <a@b.vn>`), miền phải có dấu chấm (loại `a@b`), cùng cách `TrialService.NormalizeEmail` đang dùng; bỏ regex cũ;
- mật khẩu: `PasswordPolicy.EnsureValid` (Task 7): `PASSWORD_TOO_SHORT|TOO_LONG|TOO_COMMON|SAME_AS_EMAIL`. Trước đây chỉ kiểm `Length >= 8`, không trần, không danh sách phổ biến.

Lệch nhỏ so với plan: plan nêu "email hợp lệ cùng quy tắc FluentValidation `EmailAddress`" ở spec và "MailAddress" ở plan; dùng `MailAddress` như plan (cùng quy tắc với đăng ký doanh nghiệp dùng thử). Để dùng chung `TestFixture` riêng tư của `IndividualCommerceServiceTests`, lớp này thành `partial` và test mới nằm ở `StartRegistrationValidationTests.cs` trong cùng lớp.

**Cổng A (PostgreSQL 16 thật trong Docker tạm, đã xóa):**
| Lệnh | Kết quả |
|---|---|
| Thử đỏ trước khi sửa | 7 trường hợp đỏ (họ tên 201, email quá dài, `<a@c.vn>`, mật khẩu phổ biến, 73 byte, 30 chữ "ế", trùng email); 11 còn lại đã qua nhờ regex cũ |
| `dotnet test --filter "IndividualCommerce\|PersonalLearning"` | 90 qua, 0 lỗi (kể cả 8 test PayOS webhook trên PostgreSQL) |
| Thử phá: bỏ `EnsureValid` và luật dấu chấm của miền | 6 test đỏ |
| `dotnet build` | 0 lỗi; cảnh báo CS8629 có từ trước |
| `dotnet test` toàn bộ | **1422 qua, 0 lỗi, 11 bỏ qua** (7 FFmpeg, 4 MinIO) |

Test mới (`StartRegistrationValidationTests`, 12 ca): họ tên 201 ký tự và toàn khoảng trắng; email 256 ký tự, `a@b`, `a b@c.vn`, `<a@c.vn>`; mật khẩu `12345678`, 73 byte, 30 chữ "ế", 7 ký tự, trùng email khác hoa thường; và một ca hợp lệ ở biên (tên 200 ký tự, mật khẩu 24 chữ "ệ" = 72 byte). Mọi ca bị từ chối đều kiểm không tạo bản ghi đăng ký và không gửi email xác minh.

**Chưa làm / giới hạn:** form đăng ký cá nhân ở frontend dùng `passwordSchema` (tối đa 128 ký tự, đếm ký tự) nên một mật khẩu 73 đến 128 byte chỉ bị server từ chối; sửa ở plan đổi mật khẩu. Không có kiểm tra giao diện vì không đổi màn hình.


## Task 9: Giới hạn đầu vào xác thực, xóa mã chết của bài đánh giá thử

**Đã sửa:**
- `ForgotPasswordUseCaseValidator` (mới): email bắt buộc, `EmailAddress`, tối đa 255.
- `LoginUseCaseValidator`: email tối đa 255, mật khẩu tối đa 256 (chỉ chặn payload lớn; đăng nhập không áp `PasswordPolicy` vì mật khẩu cũ có thể khác luật hiện hành).
- `RefreshTokenUseCaseValidator`, `LogoutUseCaseValidator`: token tối đa 512.
- Mã chết: xóa hàm `Essay(...)` của `SubmitMyTrialAssessmentUseCaseValidator`, ba thuộc tính `EssayBasic/Intermediate/Advanced` của `SubmitMyTrialAssessmentUseCaseInput`, và hai hằng `MinEssayLength` / `MaxEssayLength` của `TrialProgramRules` (chỉ hàm vừa xóa còn dùng chúng).

**Kiểm trước khi xóa** (`grep -rn "EssayBasic|EssayIntermediate|EssayAdvanced|Essay("`): không nơi nào của frontend gửi hay đọc ba trường của Input; các test chỉ gán `EssayBasic` trên **thực thể** `TrialAssessment`, không phải Input. Giữ nguyên ba cột `EssayBasic/Intermediate/Advanced` của thực thể và bảng (bắt buộc, use case ghi chuỗi rỗng; điểm tự luận cũ và màn chấm của mentor vẫn đọc chúng), nên không có migration.

**Lệch nhỏ:** test "email sai" không có ca `two words@b.vn`: `EmailAddress` của FluentValidation 12 theo kiểu ASP.NET chỉ đòi có `@` ở giữa nên chấp nhận chuỗi đó; plan và spec yêu cầu đúng `EmailAddress`, nên giữ. Email thật sự không tồn tại thì chỉ không tìm thấy tài khoản.

**Cổng A (PostgreSQL 16 thật trong Docker tạm, đã xóa):**
| Lệnh | Kết quả |
|---|---|
| Thử đỏ trước: test viết khi chưa có `ForgotPasswordUseCaseValidator` | không biên dịch được (thiếu kiểu) |
| `dotnet build` | 0 lỗi; cảnh báo CS8629 có từ trước |
| `dotnet test --filter "Auth\|Trial"` | 419 qua, 0 lỗi (sau khi bỏ ca `two words`, `AuthValidatorsTests` 12 qua) |
| Thử phá: bỏ các `MaximumLength` của Login và Logout | 3 test đỏ (`Login_EmailOver255`, `Login_PasswordOver256`, `Logout_TokenOver512`) |
| `dotnet test` toàn bộ | **1434 qua, 0 lỗi, 11 bỏ qua** (7 FFmpeg, 4 MinIO) |

Test mới (`AuthValidatorsTests`, 12): quên mật khẩu với email rỗng / toàn khoảng trắng / sai định dạng / 256 ký tự (đỏ), 255 ký tự và email thường (qua); đăng nhập mật khẩu 257 (đỏ) và 256 + email 255 (qua), email 256 (đỏ); token 513 đỏ và 512 qua cho refresh và logout; và `IValidator<ForgotPasswordInput>` lấy từ `AddApplication()` đúng là validator mới (vì validator được đăng ký bằng quét assembly, cái nào không đăng ký được thì decorator âm thầm không chạy).

**Chưa làm / giới hạn:** `ResetPassword.Token`, `VerifyEmail.Token` chưa có giới hạn độ dài (không nằm trong spec D.11); chưa kiểm qua HTTP vì thay đổi chỉ ở validator, đã chứng minh qua container DI. Không đổi giao diện nên không có cổng C.


## Task 10: Lỗi ràng buộc cơ sở dữ liệu trả về 4xx

**Đã sửa** `ExceptionHandlingMiddleware`: một nhánh `catch (Exception) when (ConstraintFailureOf(ex) is {} failure)` đọc `SqlState` của `PostgresException` (bọc trong `DbUpdateException` khi qua `SaveChanges`, hoặc ném thẳng khi qua `ExecuteUpdate` / lệnh thô):
| SQLSTATE | HTTP | `errors[0].message` |
|---|---|---|
| 22001 (quá dài) | 400 | `VALUE_TOO_LONG` |
| 23514 (CHECK) | 400 | `INVALID_VALUE` |
| 23503 (khóa ngoại) | 409 | `REFERENCE_CONFLICT` |
| 23505 (trùng) | 409 | `DUPLICATE_VALUE` (trước đây 409 không mã) |
Thông báo tiếng Việt chung; tên bảng, cột, ràng buộc, schema không vào thân phản hồi, toàn bộ ngoại lệ ghi `LogWarning` phía máy chủ. Mã khác (vd. 40P01) vẫn 500 và `LogError`.

**Lệch plan, nêu rõ:** bước 4 của plan đòi "gọi API thật với họ tên 300 ký tự thấy 400". Tôi đã thử trên API thật (PostgreSQL Docker tạm, cổng 5077): tên 300 ký tự ở `PUT /job-grades/G1` trả 400 do validator (đúng, nhưng không qua DB), tên 600 ký tự ở `POST /feedbacks`, `POST /job-positions` cũng 400 do validator, `POST /members/invitations` trả 200 vì từng dòng bị từ chối riêng. Tức không còn endpoint nào dễ để lọt xuống DB, đó là kết quả tốt của Task 7 đến 9, nên không có cuộc gọi HTTP nào chứng minh được nhánh mới. Thay bằng test tích hợp trên **PostgreSQL thật** đi qua chính middleware: ghi `User` có tên 300 ký tự, `status` ngoài CHECK, `UserRole` trỏ user không tồn tại, và email trùng; bốn trường hợp đều ra đúng mã và không lộ `display_name`, `users`, `ck_users_status`, `user_roles`, `ix_users`.

**Cổng A (PostgreSQL 16 thật trong Docker tạm, đã xóa; API tạm cổng 5077 đã dừng):**
| Lệnh | Kết quả |
|---|---|
| Thử đỏ trước khi sửa | 5/6 test đỏ (trường hợp 500 giữ nguyên vẫn qua) |
| `dotnet test --filter DbErrorMapping` | 10 qua (6 ngoại lệ dựng tay + 4 trên PostgreSQL thật) |
| Thử phá: bỏ ánh xạ 22001 và 23514 | 5 test đỏ |
| `dotnet test` toàn bộ | **1444 qua, 0 lỗi, 11 bỏ qua** (7 FFmpeg, 4 MinIO) |

**Giới hạn:** chưa ánh xạ 23502 (NOT NULL), 22003, 22P02: chúng thường là lỗi lập trình nên giữ 500 để thấy trong log. Thông báo 409 của 23505 vẫn bằng tiếng Anh như cũ. Không đổi giao diện nên không có cổng C.


## Task 11: Kiểm tra phía giao diện (thanh toán, nhập file, email)

**Đã sửa:**
- `lib/validators.ts` (mới): `isEmail` (địa chỉ trần có dấu chấm ở miền, tối đa 254), `isVnPhone` (đúng regex của `CreateCoursePaymentUseCaseValidator`: `^[0-9+()\s.-]{8,30}$`), hằng `MAX_EMAIL_LENGTH`, `MAX_PHONE_LENGTH`.
- `features/organization/lib/buyer-validation.ts` (mới): `buyerErrors` cho họ tên (1 đến 200), số điện thoại, email; thứ tự ô `BUYER_FIELD_ORDER`.
- `CourseCheckoutPage`: các toast "thiếu họ tên / thiếu số điện thoại" thay bằng lỗi dưới từng ô (`role="alert"`, `aria-invalid`, `aria-describedby`, viền đỏ, nhãn gắn `htmlFor`); bấm gửi khi sai thì focus ô sai đầu tiên và không gọi `createPayment`; lỗi cập nhật theo lúc gõ; email nay bắt buộc đúng như dấu * trên nhãn (trước đây để trống vẫn gửi). Nhánh "tạo mã mới" sau khi tải lại trang cũng kiểm tra, nếu thiếu thì quay về form.
- Nhập file: `MAX_IMPORT_FILE_BYTES` = 5 MB, `IMPORT_FILE_TOO_LARGE` = "Tệp quá lớn (tối đa 5 MB).", `importFileError(file)` trong `employee-import-helper.ts`, dùng ở hộp "Mời thành viên" (`InviteMembersModal`) và ở khảo sát dùng thử (`readParticipantFile` + `ParticipantsEditor` giữ nguyên câu báo). Email từng dòng nhập file dùng `isEmail` thay regex riêng.

**Lệch plan:** (1) email thanh toán: API chấp nhận `a@b`, giao diện chặt hơn (cần dấu chấm), giống đăng ký dùng thử; (2) danh sách mật khẩu dùng chung đã làm ở Task 7, nên Task này chỉ chia sẻ email và số điện thoại như plan nói; (3) test nhập file đặt ở `features/members/__tests__/ImportFileLimit.test.ts` (plan không nêu tên file); (4) tên hàm `isVnPhone` theo plan, nhưng luật là của API (8 đến 30 ký tự số, `+`, dấu cách, ngoặc, chấm, gạch), không riêng số Việt Nam.

**Cổng B:**
| Lệnh | Kết quả |
|---|---|
| Thử đỏ trước khi sửa | 3 file, 8 test đỏ (thiếu `validators`, thiếu `importFileError`, ô chưa có lỗi) |
| `npx tsc -b` | 0 lỗi |
| `npm run lint` | 0 lỗi, 111 cảnh báo (bằng mức nền) |
| `npx vitest run` toàn bộ | **243 file, 1735 test qua** (trước đó 240 file, 1705 test: thêm 3 file, 30 test) |
| Thử phá: nới regex email và điện thoại | 12 test đỏ |

Một lỗi của chính test đã sửa: mock `useCourseCatalog` ban đầu trả đối tượng mới mỗi lần render nên trang khởi tạo lại giỏ liên tục và vitest treo; mock nay trả đối tượng cố định.

**Cổng C (app mock, `owner@digitalent.ai`, ảnh trong `docs/verification/2026-12-15-security-validation-hardening/task-11/`):**
- `/enterprise/courses/checkout` ở 1440: điện thoại `12345` + email `a@b` rồi bấm "Ký duyệt & Mở thanh toán": hiện "Số điện thoại không hợp lệ." và "Email không hợp lệ." dưới đúng ô, ô điện thoại được focus (`checkout-1440-bad-phone-email.jpg`). Xóa cả ba ô thì lỗi đổi thành "Nhập ...", sửa đúng thì lỗi biến mất.
- Sửa đúng, ký tên, tick điều khoản, bấm gửi: sang màn "Ký hợp đồng & Mở rộng phạm vi thành công" (`checkout-1440-valid-goes-to-completed.jpg`). Mock không có cổng thanh toán nên PAID ngay, không có mã QR.
- 768 và 390: cùng kết quả, không tràn ngang (`scrollWidth` bằng `clientWidth`), lỗi đúng ô (`checkout-768-…`, `checkout-390-…`).
- `/enterprise/members` → "Mời thành viên": gán file 6 MB vào ô chọn file thì hiện "Cần lưu ý khi xử lý file: Tệp quá lớn (tối đa 5 MB).", không có bảng xem trước, nút Xác nhận vẫn tắt (`members-import-1440-file-over-5mb.jpg`).
- Console không có lỗi.

**Giới hạn:** file đúng 5 MB và file nhỏ chỉ được kiểm trong test đơn vị, không thử bằng tay. Thanh toán thật qua payOS không thử trong Task này. Ảnh chụp chưa đo tương phản màu lỗi bằng công cụ. Cổng C đã tạo một đơn "mua" khóa M1-I trong localStorage của app mock (dữ liệu giả của trình duyệt xem trước, không phải cơ sở dữ liệu thật).


## Task 12: Đồng ý ghi hình và thời hạn lưu bản ghi bài làm có giám sát

**Xác nhận:** plan yêu cầu hỏi lại mốc lưu trước khi làm. Ở tin nhắn trước tôi nêu rõ mốc mặc định 90 ngày và người dùng trả lời "Commit, làm Task 12", nên coi là đồng ý. Mốc đặt ở `Proctoring:RetentionDays` (mặc định 90, đổi bằng biến môi trường `Proctoring__RetentionDays`), phiên bản nội dung đồng ý là `2026-12-v1`.

**Đã sửa:**
- Schema `docs/database/DigiTalent_AI_Canonical_v3_17.sql` và migration `AddProctoringConsent`: `proctoring_sessions.consent_at`, `consent_version varchar(20)` (CHECK cả hai cùng null hoặc cùng có giá trị), `proctoring_recordings.purged_at`, chỉ mục cục bộ `ix_proctoring_recordings_purge`. Phiên cũ giữ null.
- `ProctoringConsent.CurrentVersion` (Domain). `PulseProctoring.RequireConsent` chạy đầu tiên trong `StartPulseProctoringUseCase` (bài đầu vào và bài cuối khóa) và `StartMyTrialAssessmentUseCase` (bài dùng thử): thiếu, rỗng hay sai phiên bản thì 400 `CONSENT_REQUIRED`, không tạo phiên. Hợp lệ thì lưu `ConsentAt = StartedAt` và phiên bản. `POST /me/trial-assessment/proctoring` nay nhận body `{ consentVersion }`.
- **Thay thế khi gộp `develop` (2026-12-18):** `develop` đã có bản xóa ghi hình riêng của nhóm (`ProctoringRetention` + `ProctoringRecordingRetentionService`: 90 ngày sau quyết định chấm, không cấu hình). Hai bản làm cùng việc nên **bản bên dưới đã được gỡ**, giữ bản của `develop`; chỉ thêm một dòng ghi `purged_at` vào bản đó. Không còn `Proctoring:RetentionDays` và không còn dòng nhật ký kiểm toán `PROCTORING_RECORDINGS_PURGED`. Mô tả dưới đây giữ lại làm lịch sử.
- `ProctoringRetentionService` (`IProctoringRetentionService.PurgeAsync(now, ct)`) và `ProctoringRecordingRetentionBackgroundService` (mỗi 24 giờ, chờ 2 phút sau khi khởi động): xóa tệp của phiên đã kết thúc quá hạn, bỏ qua phiên đang ghi và phiên còn chờ chấm (bài cuối khóa chưa có quyết định, đánh giá đầu vào cũ chưa quyết định, bài dùng thử mentor chưa công bố). Hàng ghi hình được giữ, `storage_path = NULL`, `purged_at = now`; sự kiện giám sát và báo cáo hành vi không đụng tới. Xóa lỗi một tệp thì bỏ qua và thử lại lần sau. `RetentionDays <= 0` thì không xóa gì. Mỗi lần chạy có xóa ghi một dòng audit `PROCTORING_RECORDINGS_PURGED`.
- Frontend: `exam/consent.ts` (`PROCTORING_CONSENT_VERSION`), `startProctoring(courseId, kind, consentVersion)` và `startExam(consentVersion)` gửi phiên bản; nhãn ô cam kết của bài cuối khóa nói rõ việc ghi màn hình, camera, micro (ô của bài dùng thử đã nói "đồng ý ghi hình giám sát"). Mock server từ chối khi thiếu phiên bản như máy chủ thật.

**Lệch plan:**
1. Plan viết "đánh dấu `PURGED` với `purged_at`": tôi dùng cột `purged_at` (không thêm trạng thái), vì playback đã coi `storage_path = NULL` là không có tệp.
2. Test IT-20 cũ ghi "hàng và tệp biến mất sau 90 ngày": tôi giữ hàng làm dấu vết (loại ghi, độ dài, kích thước), chỉ xóa tệp; đã sửa lại mô tả của test.
3. Mốc tính từ lúc phiên kết thúc và chỉ khi bài đã chấm (đúng ý spec "sau khi được chấm"), không chỉ theo ngày.
4. Phiên cũ (trước v3.17) giữ `consent_at` và `consent_version` là null, không bịa bản ghi đồng ý; nhãn mới chỉ đổi ở `ProctoredExam`.

**Cổng A (backend):**
| Lệnh | Kết quả |
|---|---|
| Thử phá: bỏ kiểm tra đồng ý, bỏ lọc "còn chờ chấm" | 4 test đỏ (3 ca đồng ý, 1 ca bỏ qua phiên chờ chấm), đã khôi phục |
| `dotnet test` toàn bộ với PostgreSQL 16 thật (container tạm, đã xóa) | **1456 qua, 0 lỗi, 10 bỏ qua** (trước đó 1444 qua, 11 bỏ qua: test IT-20 không còn bị bỏ qua) |
| `ProctoringRetentionPostgresTests` (thêm sau, chạy riêng trên PostgreSQL, rollback) | 2 qua: câu truy vấn xóa dịch đúng sang SQL và chỉ xóa phiên đã chấm quá hạn; CHECK `consent_at` không có phiên bản bị chặn (23514) |

Test mới: `ProctoringConsentTests` (4 ca), `ProctoringRecordingRetentionTests` (8 ca, thay test bị bỏ qua), thêm kiểm tra vào luồng `TrialProgramFlowTests` (thiếu đồng ý bị chặn, phiên lưu đồng ý). Migration được áp trên PostgreSQL thật qua các test tích hợp có sẵn.

**Cổng B (frontend):** `npx tsc -b` 0 lỗi; `npm run lint` 0 lỗi, 111 cảnh báo (bằng mức nền). `npx vitest run` toàn bộ: 244 file, 1738 test; lần đầu 3 file đỏ: `owner-survey-flow` (do tôi, kỳ vọng sai dạng phản hồi mock, đã sửa), `PlatformTrialsPage` và `PlatformPages` (không liên quan, đỏ do máy tải nặng, chạy riêng cả ba file đều qua, 29 test). Chưa chạy lại toàn bộ lần hai.

**Cổng C (app mock, `employee@digitalent.ai`, ảnh trong `docs/verification/2026-12-15-security-validation-hardening/task-12/`):** phòng thi dùng thử `/enterprise/me/trial-test/exam`: bật đủ màn hình, camera, micro (trình duyệt của khung xem trước không cấp được nên tôi thay `getDisplayMedia` và `getUserMedia` bằng luồng canvas giả) mà chưa tick cam kết thì nút "Bắt đầu làm bài đánh giá" vẫn tắt, hiện "Cần bật đủ 3 thiết bị và tích chọn cam kết" (`trial-exam-start-blocked-without-consent.jpg`). Tick xong, bấm bắt đầu: phòng thi mở, "Đang ghi hình", một phiên được tạo trong mock; mock từ chối mọi yêu cầu thiếu `consentVersion`, nên việc mở được chứng minh yêu cầu đã mang phiên bản (`trial-exam-started-with-consent.jpg`). Để mở được phòng thi tôi đã sửa dữ liệu mock trong localStorage của khung xem trước (xóa kết quả của nhân viên mẫu), sau đó xóa sạch localStorage và dừng máy chủ xem trước.

**Giới hạn:** chưa thử phiên ghi hình thật qua MinIO (`DeleteAsync` của MinIO có test riêng nhưng bị bỏ qua khi không có MinIO); job nền 24 giờ chưa chạy trong API thật, chỉ chạy qua service; bài cuối khóa và bài đầu vào cũ không có màn hình trong mock nên chưa kiểm bằng giao diện (cùng thành phần `ProctoredExam`, đã có test controller); bài dùng thử cũ không có nhãn mới vì giữ nguyên; chưa có màn hình thông báo "bản ghi đã hết thời hạn lưu" cho người chấm (playback chỉ thiếu video).


## Task 13: Ghi lại kết quả và các việc còn mở

Chỉ sửa tài liệu: `docs/specs/2026-12-15-security-validation-hardening.md` có thêm mục "Kết quả sau khi sửa" (số liệu quét và test, hạn chế đã biết, trạng thái từng việc của mục F). Bằng chứng chạy lại sau Task 12:

| Lệnh | Kết quả |
|---|---|
| `dotnet list DigiTalent.sln package --vulnerable --include-transitive` | 5 dự án đều "has no vulnerable packages" |
| `npm audit --omit=dev --audit-level=high` | `found 0 vulnerabilities` |
| `dotnet test` (PostgreSQL 16 thật, container tạm đã xóa) | 1458 qua, 0 lỗi, 10 bỏ qua |
| `npx tsc -b` | 0 lỗi |
| `npm run lint` | 0 lỗi, 111 cảnh báo |
| `npx vitest run` | 244 file, 1738 test, tất cả qua (lần chạy đầy đủ đầu tiên không có file đỏ) |

Các điều **không** khẳng định đã sửa: 152 use case không nhắc `OrganizationId` chưa được đọc từng cái; hai lỗi R5 chưa tái hiện (lỗi Manager đọc lịch sử yêu cầu vị trí được xác nhận là quyền mặc định có thật, không đọc chéo tổ chức, chưa đổi quyền vì cần quyết định). Phần "Hạn chế đã biết" nằm trong spec, chưa chép vào file báo cáo Word vì file đó nằm ngoài repo.
