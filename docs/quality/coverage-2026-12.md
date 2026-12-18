# Độ phủ kiểm thử (đo 2026-12-17)

Đo trên máy phát triển, commit `bdfd003a` cộng thay đổi chưa commit của nhánh `feature/DT-security-validation-password-redesign`. Cả hai bộ đều **xanh** khi đo. Chưa đặt ngưỡng bắt buộc (cố ý: để thấy số thật trước).

## Frontend (Vitest + v8)

Lệnh: `cd frontend && npm run test:coverage` (cấu hình ở `vitest.config.ts`; loại `src/services/mock/**`, tệp kiểm thử, `src/test`, `main.tsx`).

| Chỉ số | Kết quả |
|---|---:|
| Dòng / câu lệnh | **79,68%** (125 070 / 156 963) |
| Nhánh | 76,81% (16 831 / 21 912) |
| Hàm | 60,94% (3 288 / 5 395) |
| Kiểm thử | 1 814 đạt, 0 trượt, 250 tệp |

## Backend (xUnit + Coverlet)

Lệnh: `cd backend && dotnet test -c Release --collect:"XPlat Code Coverage"` (cần `DIGITALENT_TEST_POSTGRES_CONNECTION` trỏ vào cơ sở dữ liệu có tên kết thúc bằng `_test`, nếu không các bài kiểm thử PostgreSQL trượt). 1 485 đạt, 0 trượt, 10 bỏ qua (đa số cần FFmpeg; chưa rà từng bài), 7 phút 52 giây.

Cobertura gộp mọi tệp, kể cả migration sinh tự động (khoảng 360 000 dòng) và thư mục `obj`, nên con số thô 10,0% **không nói lên gì**. Số dưới đây đã loại `Migrations/` và `obj/`, tính theo dòng duy nhất:

| Dự án | Dòng phủ / tổng | Tỷ lệ |
|---|---:|---:|
| `DigiTalent.Application` (use case, luật nghiệp vụ) | 29 826 / 36 741 | **81,2%** |
| `DigiTalent.Domain` | 1 488 / 1 672 | 89,0% |
| `DigiTalent.Infrastructure` | 8 976 / 11 393 | 78,8% |
| `DigiTalent.Api` (controller, middleware, `Program.cs`) | 131 / 1 756 | **7,5%** |
| **Tổng** | 40 421 / 51 562 | **78,4%** |

## Cách đọc

- Phần nghiệp vụ (`Application`) vượt 80%. Phần lõi `Infrastructure` gần 80%: `GeminiService.cs` 60%, `PersonalLearningService.cs` 75% là hai tệp lớn thấp nhất.
- **`Api` chỉ 7,5%**: controller và `Program.cs` hầu như không được chạy trong bài kiểm thử đơn vị (use case được gọi trực tiếp, không qua HTTP). Việc kiểm tra qua HTTP thật được thay bằng các lần chạy trên API đang chạy (quét cách ly tenant 186 điểm cuối GET, k6, ZAP), không nằm trong con số này. Lớp `[HasPermission]` được phủ bằng các bài kiểm thử ma trận quyền riêng, không đo ở đây.
- Mục tiêu 80% của quy ước dự án đạt ở `Application` và frontend (dòng), chưa đạt ở tổng thể backend (78,4%) và `Api`. Nhánh frontend 76,8% và hàm 60,9% thấp hơn số dòng.
- Một lần đo, một máy: chưa biết độ dao động giữa các lần.
- Số nhánh của backend (Cobertura `branch-rate` 66,4%) tính trên cả migration nên cũng chưa dùng được.

## Việc nên làm tiếp (chưa làm)

1. Bài kiểm thử tích hợp qua HTTP (`WebApplicationFactory`) cho các controller quan trọng, để `Api` có số đo thật.
2. Loại `Migrations` khỏi báo cáo trong cấu hình Coverlet (`ExcludeByFile`) để số thô đúng ngay.
3. Đưa `npm run test:coverage` vào CI khi đã chọn ngưỡng.
