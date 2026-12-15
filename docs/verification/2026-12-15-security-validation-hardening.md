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
