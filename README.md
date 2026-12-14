# DigiTalent AI

**Nền tảng đào tạo, đánh giá năng lực số và cấp chứng nhận nội bộ cho nhân viên doanh nghiệp**

_Digital Competency Training, Internal Certification and Work-Based Assessment Platform_

Đồ án tốt nghiệp SEP490, Trường Đại học FPT Đà Nẵng, nhóm SE_46, mã đề tài DCT-ICWA.

---

## 📋 Giới thiệu

DigiTalent AI là nền tảng web giúp doanh nghiệp phát triển năng lực số của nhân viên theo khung năng lực số của Thông tư 02/2025/TT-BGDĐT. Doanh nghiệp đặt mức năng lực cần đạt cho từng vị trí, đo mức hiện tại của nhân viên bằng bài khảo sát đầu vào có giám sát, rồi cho nhân viên học theo lộ trình 18 khóa (6 lĩnh vực × 3 cấp độ). Bài cuối khóa được ghi màn hình, camera và micro, Mentor chấm và quyết định; khi đạt, nhân viên nhận chứng nhận nội bộ và mức năng lực đã xác nhận được cập nhật.

AI chỉ gợi ý (gợi ý chấm cho Mentor, báo cáo hành vi khi thi, gợi ý và kiểm tra nội dung khóa học, nhận xét báo cáo, trợ lý chỉ đọc) và không bao giờ quyết định kết quả.

## 👥 Vai trò

| Vai trò | Việc chính |
| --- | --- |
| **Platform Admin** | Quản lý danh mục khóa học, đơn giá, tổ chức, người dùng, Mentor và nhật ký kiểm tra |
| **Mentor** | Chấm bài cuối khóa của các tổ chức được giao |
| **Owner** | Đăng ký tổ chức, mời thành viên, đặt mức năng lực theo vị trí, mua khóa học, theo dõi báo cáo |
| **Manager** | Theo dõi năng lực và kết quả học của phòng ban, giao task thực hành |
| **Employee** | Làm khảo sát đầu vào, học theo lộ trình, làm bài cuối khóa, xem chứng nhận |
| **R&D Staff** | Duyệt khóa học đã mua và tạo phiên bản khóa học riêng của doanh nghiệp |

## 🎯 Chức năng chính

| Mã | Chức năng | Mô tả |
| --- | --- | --- |
| FE-01 | Tài khoản và phân quyền | Đăng nhập có khóa tài khoản, đặt lại và đổi mật khẩu, hồ sơ, 6 vai trò với phạm vi dữ liệu riêng |
| FE-02 | Đăng ký tổ chức và cơ cấu | Đăng ký dùng thử, phòng ban, 5 vị trí chuẩn, mời thành viên, nhập từ Excel hoặc CSV, tài khoản R&D |
| FE-03 | Khung năng lực và yêu cầu vị trí | 24 năng lực của Thông tư 02/2025, mức cần đạt của từng vị trí và lịch sử thay đổi |
| FE-04 | Khảo sát đầu vào và khoảng trống năng lực | Khảo sát 90 câu có giám sát, chấm theo luật; lộ trình học và khoảng trống năng lực |
| FE-05 | Danh mục và mua khóa học | 18 khóa; 6 khóa Cơ bản miễn phí; mua khóa Trung cấp, Nâng cao qua PayOS; phiên bản khóa học của doanh nghiệp |
| FE-06 | Học tập và bài cuối khóa | Mô-đun, bài ôn tập, Confirmation Final, Course Final có giám sát, video ngôn ngữ ký hiệu |
| FE-07 | Mentor chấm bài cuối khóa | Hàng chờ chấm, xem bản ghi và điểm rủi ro, quyết định Passed hoặc Not yet, chứng nhận nội bộ |
| FE-08 | Theo dõi, hỗ trợ và vận hành | Dashboard, báo cáo chu kỳ, thông báo, trợ lý AI, góp ý và báo lỗi, nhật ký kiểm tra |
| FE-09 | Task thực hành sau khóa học | Giao task có 3 đến 7 tiêu chí, nộp bằng chứng, xác nhận kết quả (đang tích hợp vào `develop`) |

## 🛠️ Công nghệ

| Thành phần | Công nghệ |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite, TailwindCSS 4, shadcn/ui |
| **Backend** | ASP.NET Core 8 Web API, Clean Architecture, EF Core 8 |
| **Database** | PostgreSQL 16 |
| **Lưu trữ file** | MinIO (S3) hoặc ổ đĩa máy chủ |
| **Realtime** | SignalR |
| **AI** | Google Gemini API (mặc định), Anthropic Claude API; MediaPipe trong trình duyệt |
| **Thanh toán** | PayOS (VietQR) |
| **Tài liệu API** | Swagger / OpenAPI |
| **Triển khai** | Docker Compose, Nginx, AWS EC2 |
| **CI/CD** | GitHub Actions: `backend-ci`, `frontend-ci`, `deploy` |

## 📁 Cấu trúc thư mục

```
digitalent-ai/
├── backend/
│   ├── src/               # DigiTalent.Api, Application, Domain, Infrastructure
│   └── tests/             # DigiTalent.Tests (xUnit)
├── frontend/              # React + TypeScript + Vite
├── docker/                # docker-compose.yml, cấu hình Nginx
├── infra/                 # Script triển khai, Terraform (AWS EC2)
├── docs/                  # Tài liệu kỹ thuật, schema CSDL (docs/database)
├── scripts/               # Script hỗ trợ: setup, sao lưu, nạp dữ liệu
├── .github/workflows/     # backend-ci.yml, frontend-ci.yml, deploy.yml
└── .env.example
```

## 🚀 Chạy trên máy

### Yêu cầu

- [.NET SDK 8.0](https://dotnet.microsoft.com/download)
- [Node.js 20+](https://nodejs.org/)
- PostgreSQL 16, hoặc [Docker](https://docker.com/)

### Backend

```bash
cd backend
dotnet restore
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Host=localhost;Port=5432;Database=digitalent;Username=<user>;Password=<password>" --project src/DigiTalent.Api
dotnet run --project src/DigiTalent.Api    # Swagger: http://localhost:5000/swagger
```

Ở môi trường Development, backend tự chạy migration và nạp dữ liệu mẫu.

### Frontend

```bash
cd frontend
npm install
npm run dev                                # http://localhost:5173
```

### Docker Compose

```bash
cp .env.example .env                       # điền mật khẩu và khóa bắt buộc
docker compose --env-file .env -f docker/docker-compose.yml up -d
```

## 🌿 Quy tắc nhánh

| Nhánh | Mục đích |
| --- | --- |
| `main` | Bản phát hành đã kiểm thử, gắn tag `vX.Y.Z` |
| `develop` | Nhánh tích hợp, tự triển khai lên máy chủ demo |
| `feature/DT-<key>-<mô-tả>` | Chức năng mới, theo story Jira |
| `fix/<ID>-<mô-tả>` | Sửa lỗi |
| `hotfix/<mô-tả>` | Sửa gấp bản phát hành |

Code vào `develop` hoặc `main` chỉ qua Pull Request, cần một approval của thành viên khác và CI chạy xanh. Commit theo Conventional Commits: `type(scope): mô tả`.

---

**DigiTalent AI** © 2026 DEVSOURCE
