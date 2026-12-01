# Thông tư cho AI — Platform quản lý nhiều thông tư, công ty chọn bản AI quét

Ngày: 2026-12-01 · Schema: v3.14 (`docs/database/DigiTalent_AI_Canonical_v3_14.sql`, migration `AddPlatformCirculars`)

## Bối cảnh

Trợ lý soạn nội dung (Gợi ý bằng AI, Kiểm tra theo Thông tư, Viết lại trang) trước đây đọc một tệp JSON nhúng trong
backend: `Infrastructure/AI/Frameworks/tt02-2025-framework.json` (Thông tư 02/2025/TT-BGDĐT). Có thông tư sửa đổi, bổ
sung hay thông tư mới thì phải sửa code và triển khai lại, và mọi công ty buộc phải quét theo cùng một bản.

## Mục tiêu

1. **Platform Admin quản lý thông tư** trên màn hình PA-19 "Thông tư cho AI": thêm, sửa, bổ sung, xuất bản, đặt mặc
   định, ngừng dùng. Sửa được cả thông tư đã xuất bản.
2. **Công ty chọn thông tư để AI quét** (một lựa chọn cho cả công ty): R&D, hoặc chủ doanh nghiệp khi công ty chưa có R&D.
3. AI vẫn chỉ nhận yêu cầu của năng lực của mô-đun, ở các bậc của mức khóa học, theo **thông tư đã chọn**.

## Dữ liệu

Bảng `platform_circulars`, mỗi dòng là một thông tư:

| Cột | Ý nghĩa |
|-----|---------|
| `document_number` | Số hiệu ("02/2025/TT-BGDĐT"), duy nhất trong các thông tư chưa ngừng dùng. Tên hiển thị = "Thông tư " + số hiệu |
| `title`, `issuer`, `issued_on`, `effective_on` | Trích yếu, cơ quan ban hành, ngày ban hành, ngày hiệu lực (hiệu lực ≥ ban hành) |
| `based_on_id`, `change_note` | Thông tư được sửa đổi, bổ sung (nội dung chép từ đó khi tạo) và ghi chú thay đổi |
| `status` | `DRAFT` (chỉ Platform thấy) / `PUBLISHED` (công ty chọn được) / `ARCHIVED` (ngừng dùng) |
| `is_default` | Đúng một thông tư đã xuất bản là mặc định |
| `content` (jsonb) | Khung năng lực, cùng cấu trúc tệp JSON cũ (xem dưới) |
| `revision` | Tăng mỗi lần lưu, dùng để chặn ghi đè khi hai người cùng sửa |

`content`:

```json
{
  "systemLevels": { "1": { "name": "Cơ bản", "bac": [1, 2] }, "2": { "name": "Trung cấp", "bac": [3, 4] }, "3": { "name": "Nâng cao", "bac": [5, 6] } },
  "note": "…",
  "domains": [
    { "number": 1, "name": "Khai thác dữ liệu và thông tin", "overview": "…", "description": "…",
      "competencies": [
        { "code": "1.1", "name": "…", "description": "…",
          "levels": [ { "bac": 1, "tier": "Cơ bản", "context": "Ở trình độ cơ bản …:", "outcomes": ["…", "…"] } ] } ] } ]
}
```

- `systemLevels` gắn 3 mức khóa học của DigiTalent (F, I, A) với các bậc của thông tư. Thông tư 02: 1–2, 3–4, 5–6.
  Thông tư khác có thể gắn khác.
- Khóa `M{n}-…` dạy miền `n`; mô-đun thứ `k` dạy năng lực `n.k` (không có thì cả miền), như trước.

**Lựa chọn của công ty** không cần bảng mới: `system_settings` (theo `organization_id`), key `content_ai.circular`, giá
trị là id thông tư (chuỗi JSON). Không có dòng nghĩa là dùng bản mặc định.

**Dữ liệu ban đầu**: `CircularSeeder` (chạy ở mọi môi trường cùng dữ liệu tham chiếu, kể cả Production khi triển khai
với `--migrate-only`) thêm Thông tư 02/2025/TT-BGDĐT từ tệp JSON cũ, `PUBLISHED`, mặc định, **chỉ khi bảng trống**. Sau
đó thông tư thuộc quyền Platform Admin, seeder không ghi đè. Tệp JSON chỉ còn dùng để khởi tạo.

## Quy tắc (`CircularRules`, FE `lib/circulars.ts`)

- **Lỗi** (`ERROR`, chặn mọi lần lưu): mã năng lực không theo dạng `n.k` hoặc không bắt đầu bằng số miền, trùng mã, trùng
  số miền, trùng bậc trong một năng lực, bậc ngoài 1–12, vượt giới hạn (12 miền, 30 năng lực/miền, 30 yêu cầu/bậc), chữ quá dài.
- **Chỗ thiếu** (`GAP`, chặn xuất bản và chặn lưu thông tư đang dùng): chưa có miền, miền chưa có tên hoặc chưa có năng lực,
  năng lực chưa có tên, một mức khóa học chưa gắn bậc, **năng lực thiếu yêu cầu cần đạt ở một bậc mà mức khóa học dùng**.
- **Lưu ý** (`WARNING`): thiếu miền 1–6, tức các khóa `M{n}` tương ứng không kiểm tra được theo thông tư này.
- Khi lưu: cắt khoảng trắng, bỏ dòng yêu cầu trống, sắp xếp miền, năng lực, bậc.

## Thao tác của Platform Admin (`PlatformCircularsController`, `platform.catalog.read|manage`)

| Thao tác | API | Ghi chú |
|----------|-----|---------|
| Danh sách | `GET /platform/circulars` | Bản mặc định trước, rồi đang dùng, đang soạn, ngừng dùng. Kèm số chỗ thiếu, số công ty đã chọn |
| Chi tiết | `GET /platform/circulars/{id}` | Kèm nội dung và danh sách lỗi / chỗ thiếu |
| Thêm | `POST /platform/circulars` | Luôn là bản đang soạn. Nội dung lấy từ `content` (file JSON đọc trên trình duyệt), từ `basedOnId` (sao chép), hoặc trống |
| Lưu | `PUT /platform/circulars/{id}` | Gửi `revision` đã đọc; khác thì 409 `CIRCULAR_REVISION_CHANGED`. Thông tư đang dùng phải đủ (`CIRCULAR_INCOMPLETE`); ngừng dùng thì không sửa (`CIRCULAR_ARCHIVED`) |
| Xuất bản | `POST …/{id}/publish` | Chỉ bản đang soạn và đủ. Thông tư đầu tiên được xuất bản thành mặc định |
| Đặt mặc định | `POST …/{id}/default` | Chỉ bản đang dùng; bỏ mặc định cũ trong cùng giao dịch |
| Ngừng dùng | `POST …/{id}/archive` | Không ngừng dùng bản mặc định (`CIRCULAR_IS_DEFAULT`). Công ty đang chọn quay về bản mặc định |
| Dùng lại | `POST …/{id}/restore` | Về `PUBLISHED` nếu đã từng xuất bản, không thì về `DRAFT`; số hiệu phải còn trống |

Mọi thao tác ghi nhật ký `PLATFORM_CIRCULAR_CREATED|UPDATED|PUBLISHED|DEFAULT_SET|ARCHIVED|RESTORED` (lần lưu ghi
revision và số miền / năng lực / yêu cầu trước và sau).

**Sửa thông tư đang dùng**: lưu là áp dụng từ lần quét sau của các công ty dùng bản đó. Màn hình nói rõ ai bị ảnh hưởng
(mặc định: mọi công ty chưa chọn bản khác; và N công ty đã chọn).

## Công ty chọn thông tư (`ContentAiController`)

- `GET /content-ai/circulars` (`platform.catalog.manage` hoặc `rnd.course.manage`): các thông tư AI quét được, lựa chọn
  của công ty (`chosenId`), bản mặc định, bản sẽ dùng (`effectiveId`), `chosenUnavailable` (bản đã chọn bị ngừng dùng),
  `canChoose`. Công ty chỉ thấy bản đã xuất bản; nhân viên DigiTalent thấy cả bản đang soạn để thử trước khi xuất bản.
  Ai xem được trang Tùy chỉnh khóa học thì xem được; chọn cần quyền sửa (`EnterpriseResearch.AccessAsync`).
- `PUT /content-ai/circular { circularId }` (`rnd.course.manage`): lưu cho cả công ty. `null` = theo bản mặc định
  (xóa lựa chọn). Chỉ chọn được bản đã xuất bản (`CIRCULAR_NOT_AVAILABLE`). Tài khoản DigiTalent không có công ty thì
  400 `CIRCULAR_CHOICE_NO_COMPANY` (họ chọn trên trình duyệt). Nhật ký `CONTENT_AI_CIRCULAR_CHOSEN`.
- Các API của Trợ lý (`/content-ai/module/suggest|suggest/stream|check|rewrite-page`) nhận thêm `circularId` (không bắt
  buộc). Thứ tự chọn (`ContentAiCirculars`): bản được gửi lên → lựa chọn của công ty nếu còn đang dùng → bản mặc định.
  Không có thông tư nào đã xuất bản thì 400 `CIRCULAR_NOT_CONFIGURED`. Thông tư không có miền của khóa thì 400
  `CIRCULAR_DOMAIN_MISSING`. Kết quả trả kèm `circular {id, name, title}`; luồng gợi ý gửi nó trong sự kiện `start`.
- Prompt Gemini ghi đúng tên thông tư đã chọn và chỉ gửi các bậc mà thông tư gắn với mức khóa học.

## Giao diện

- **PA-19** `/platform/circulars` (`features/platform/circulars/`, lớp CSS `pa-ci-*`): danh sách bên trái (trạng thái,
  mặc định, hiệu lực, số công ty đã chọn, số chỗ thiếu; bản ngừng dùng gom ở cuối), thông tư đang mở bên phải với 3 tab
  *Khung năng lực* (cây miền / năng lực, mỗi bậc một thẻ: trình độ, câu dẫn, yêu cầu cần đạt mỗi dòng một ý; bậc mức
  khóa học dùng được đánh dấu), *Mức khóa học* (bảng mức × bậc), *Thông tin*. Danh sách lỗi / chỗ thiếu bấm được để tới
  đúng chỗ. "Tải file JSON", "Thay bằng file", "Tạo bản sửa đổi", "Xuất bản", "Đặt làm mặc định", "Ngừng dùng" / "Dùng
  lại" (các thao tác ảnh hưởng công ty có hộp xác nhận). Thanh lưu hiện khi có thay đổi; rời trang khi chưa lưu thì hỏi
  lại. `?circular=` trên địa chỉ.
- **Trợ lý soạn nội dung** (`ModuleAiPanel`, dùng chung cho Platform và R&D): dòng "AI quét theo" ngay dưới tiêu đề.
  Công ty: chọn cho cả công ty ("Áp dụng cho cả công ty"); người chỉ xem (chủ doanh nghiệp khi đã có R&D) thấy tên bản
  đang dùng. Nhân viên DigiTalent: chọn trên trình duyệt này (localStorage `dt-ai-circular`), gồm cả bản đang soạn.
  Kết quả kiểm tra ghi "Kết quả theo …" và báo khi khác thông tư đang chọn.

## Tải xuống: Word, PDF, JSON

Menu "Tải xuống" của thông tư đang mở:

- **Word (.docx)**: `GET /platform/circulars/{id}/word` (`platform.catalog.read`, `ExportPlatformCircularWordUseCase` →
  `ICircularDocumentWriter` = `Infrastructure/Documents/CircularWordWriter`, Open XML): A4, Times New Roman 13, lề trái
  3 cm; số hiệu, trích yếu, cơ quan, ngày ban hành / hiệu lực, bảng mức khóa học → bậc, rồi miền (Heading 1), năng lực
  (Heading 2), bậc (Heading 3) với câu dẫn và yêu cầu dạng gạch đầu dòng; chân trang có số trang. Tên file
  `thong-tu-02-2025-tt-bgddt.docx` (`CircularRules.FileName`). Là bản **đã lưu**.
- **PDF**: trình duyệt mở bản in cùng bố cục (`lib/circular-print.ts`, in qua khung ẩn `print-html.ts`), người dùng chọn
  "Lưu dưới dạng PDF" trong hộp thoại in — như hợp đồng và chứng chỉ của ứng dụng; không cần thư viện PDF, chữ tiếng Việt
  hiển thị đúng; số trang ở chân trang trên trình duyệt hỗ trợ `@page` margin box (Chrome / Edge 131+). Là bản đã lưu.
- **JSON**: nội dung đang có trong trình soạn (để nhập lại).
- Có thay đổi chưa lưu thì Word và PDF tạm khóa ("Lưu thay đổi trước").

## Nhập từ file Word (AI đọc)

Cách tạo thứ tư trong "Thêm thông tư" (và nút "Nhập file Word" ở đầu trang): chọn file `.docx` (hoặc `.txt`), AI đọc
và điền khung năng lực theo mẫu JSON; **không lưu gì** cho tới khi admin bấm "Tạo thông tư" (bản đang soạn).

- `POST /content-ai/circulars/import` (multipart `file`, `platform.catalog.manage`; dưới `/content-ai/` để nginx không
  đệm và cho 150 giây giữa hai sự kiện) trả `text/event-stream`: `start {characters}` → `progress {label, step, steps}`
  → `done {info, content, problems, mismatches, mismatchCount, unreadDomains}`; `error {code, message}` nếu AI dừng.
  File và khóa AI được kiểm trước (400): chưa có khóa `AI_NOT_CONFIGURED`, `.doc` / định dạng khác
  `CIRCULAR_FILE_UNSUPPORTED`, file hỏng `CIRCULAR_FILE_UNREADABLE`, quá 20 MB `CIRCULAR_FILE_TOO_LARGE`, gần như không
  có chữ (bản scan) `CIRCULAR_FILE_NO_TEXT`, quá 400.000 ký tự `CIRCULAR_FILE_TOO_LONG`.
- Đọc chữ (`IDocumentTextReader` = `Infrastructure/Documents/DocumentTextReader`, Open XML): đoạn văn theo thứ tự, mục
  danh sách tự đánh số thành "- …", bảng theo từng hàng / cột, bỏ chữ bị xóa khi theo dõi thay đổi.
- AI (`ICircularAiReader`, cài trên `GeminiService`, file `GeminiService.Circulars.cs`): lượt 1 đọc khung (số hiệu,
  trích yếu, cơ quan, ngày, các miền và tên năng lực); lượt 2 đọc từng miền (3 miền cùng lúc, câu trả lời tối đa 32.768
  token), chép **nguyên văn** câu dẫn và yêu cầu cần đạt; miền nào không đọc được trong một lần thì đọc từng năng lực.
  Mỗi lần gửi cả văn bản (không cắt theo miền vì cách đặt tiêu đề mỗi thông tư mỗi khác).
- Sau AI (`CircularImport`): đánh lại số miền 1, 2, 3…, mã năng lực "n.k" theo miền, chuẩn hóa như khi lưu, rồi **so
  từng yêu cầu với văn bản gốc** (bỏ qua hoa thường, khoảng trắng, dấu câu): yêu cầu không có nguyên văn trong file được
  liệt kê để rà; miền không đọc được giữ tên năng lực, chưa có bậc (thành chỗ thiếu).
- Hộp thoại: thanh tiến độ có "Dừng", rồi tóm tắt (số miền / năng lực / yêu cầu, lỗi cấu trúc chặn tạo, số yêu cầu chép
  khác nguyên văn kèm 5 yêu cầu đầu, miền chưa đọc được, số chỗ thiếu), "Tải JSON AI vừa tạo"; thông tin số hiệu, tên,
  ngày điền vào các ô còn trống.

## Kiểm thử

- Backend: `Platform/CircularTests` (quy tắc, tệp khởi tạo, AI nhận đúng bậc và tên, công ty dùng lựa chọn / mặc định,
  bản đang soạn chỉ cho nhân viên DigiTalent, sao chép, chặn xuất bản khi thiếu, sửa bản đang dùng, chặn ghi đè, một bản
  mặc định, chọn cho công ty, seeder không ghi đè), `Learning/ContentAi*Tests` qua `FixedCircular`.
- Word / nhập file: `Platform/CircularWordTests` (file hợp lệ theo `OpenXmlValidator`, đủ 24 năng lực / 421 yêu cầu),
  `Platform/CircularImportTests` (đọc lại chính file Word xuất ra, AI giả: hai lượt, đọc từng năng lực khi một miền lỗi,
  phát hiện yêu cầu chép khác nguyên văn, kiểm file và khóa trước); FE `lib/circular-print.test.ts`,
  `circulars/DownloadMenu.test.tsx`, `circulars/CircularImport.test.tsx`.
- Frontend: `lib/circulars.test.ts` (quy tắc như backend, đọc đúng tệp JSON của backend), `ModuleAiPanel.test.tsx`
  (bộ chọn của nhân viên DigiTalent và của công ty), `ResearchCoursesPage.test.tsx`.

## Ngoài phạm vi (có thể làm sau)

- Nhập từ PDF hoặc bản scan (cần nhận dạng chữ).
- So sánh hai thông tư (năng lực / yêu cầu thêm, bớt, sửa).
- Lưu lựa chọn thông tư riêng cho từng khóa.
