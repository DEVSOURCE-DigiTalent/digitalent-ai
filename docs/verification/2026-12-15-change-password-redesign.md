# Bằng chứng kiểm tra: thiết kế lại trang đổi mật khẩu

Plan: `docs/superpowers/plans/2026-12-15-change-password-redesign.md`. Nhánh `feature/DT-security-validation-password-redesign`. Mỗi task một mục: đã sửa gì, lệnh đã chạy, kết quả thật.

## Task 1: Module luật mật khẩu cho frontend

**Đã sửa**
- `frontend/src/lib/password-policy.ts` (mới): `PASSWORD_MIN_LENGTH = 8`, `PASSWORD_MAX_BYTES = 72`, `PasswordIssue`, `PASSWORD_ISSUE_MESSAGES`, `utf8Bytes` (`TextEncoder`), `checkNewPassword(password, { email?, current? })` trả các lỗi theo thứ tự cố định `LENGTH, COMMON, SAME_AS_EMAIL, SAME_AS_CURRENT`. Ngữ nghĩa khớp `PasswordPolicy` của backend: tối thiểu 8 ký tự không tính khoảng trắng hai đầu, tối đa 72 byte UTF-8 tính trên chuỗi nguyên, mật khẩu phổ biến và email so không phân biệt hoa thường sau khi cắt khoảng trắng. Danh sách phổ biến vẫn là `src/lib/common-passwords.json` (đã có từ task bảo mật số 7, test backend giữ hai bản bằng nhau).
- `features/auth/validation.ts`: `passwordSchema` dựng trên `checkNewPassword` (đăng ký, đặt lại, lời mời dùng chung); `COMMON_PASSWORDS` thành re-export.
- Test mới `lib/__tests__/password-policy.test.ts` (11 ca: 72 byte qua, 73 byte lỗi, "ệ" × 24 qua và × 25 lỗi, 7 ký tự, cắt khoảng trắng, phổ biến, trùng email, trùng mật khẩu hiện tại, thứ tự lỗi, thông báo không có dấu gạch dài). Test cũ cập nhật: `pure-functions.test.ts` (luật 128 ký tự thành 72 byte, thêm ca chữ có dấu), `signup-journeys.test.tsx` (thông báo LENGTH mới).

**Lệch plan**
1. Thông báo `LENGTH` viết "Mật khẩu phải từ 8 ký tự và không quá 72 byte (chữ có dấu chiếm nhiều byte hơn)." thay vì "từ 8 đến 72 byte": tối thiểu là 8 **ký tự**, chỉ tối đa mới tính theo byte, câu trong plan sẽ nói sai.
2. Test "đủ mọi lỗi theo thứ tự" của plan không dựng được bằng một mật khẩu: không mật khẩu phổ biến nào ngắn hơn 8 ký tự nên `LENGTH` và `COMMON` không bao giờ cùng xuất hiện. Test chia hai ca: `abc` cho `LENGTH, SAME_AS_EMAIL, SAME_AS_CURRENT` và `12345678` cho `COMMON, SAME_AS_EMAIL, SAME_AS_CURRENT`.
3. Trang đăng ký dùng thử doanh nghiệp (`PublicTrialPages.tsx`) vẫn có bộ kiểm riêng đếm ký tự; không thuộc task này.

**Cổng B (frontend logic)**
| Bước | Kết quả |
|---|---|
| RED: `npx vitest run src/lib/__tests__/password-policy.test.ts` trước khi có module | Đỏ: "Failed to resolve import ../password-policy" |
| Sau khi cài đặt, cùng lệnh | 11 qua |
| Thử phá: đếm `password.length` thay vì byte | 2 test đỏ (ca chữ có dấu), đã khôi phục |
| Vùng liên quan (`features/auth`, `commerce`, `experience`, `lib`) | 17 file, 153 test qua |
| `npx tsc -b` | 0 lỗi |
| `npm run lint` | 0 lỗi, 111 cảnh báo (bằng mức nền) |
| `npx vitest run` toàn bộ | 245 file, 1749 test, tất cả qua |

Không đụng giao diện nên không chạy cổng C.
