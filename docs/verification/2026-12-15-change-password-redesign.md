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

## Task 2: `PasswordInput` và `PasswordRequirements`

**Đã làm** (`frontend/src/features/account/components/`)
- `PasswordInput.tsx`: nhãn hiện, ô nhập có biểu tượng khóa, nút hiện/ẩn mật khẩu (`aria-label` "Hiện mật khẩu" / "Ẩn mật khẩu" kèm `aria-pressed`, vùng bấm 40 px), lỗi là `<p role="alert">` có id `{id}-error` được nối vào `aria-describedby` cùng gợi ý của trang cha, `aria-invalid` chỉ khi có lỗi, `inputRef`, cho phép dán, `spellCheck` tắt, `autoComplete` do trang cha chọn. Lỗi có biểu tượng, chữ "Lỗi:" ẩn cho trình đọc màn hình và nền đỏ nhạt, không chỉ dựa vào màu.
- `PasswordRequirements.tsx`: bốn quy tắc lấy từ `checkNewPassword`; chưa gõ gì thì không quy tắc nào "Đạt"; mỗi mục có chữ "Đạt" hoặc "Chưa đạt" cho trình đọc màn hình; danh sách không phải vùng `aria-live`. Quy tắc chưa đạt không tô đỏ (tránh báo lỗi sớm), chỉ vòng tròn rỗng.
- `change-password.css` (lớp `cpw-*`, đã kiểm `grep` trước: chưa dùng): màu lấy từ `--cpw-*`, mỗi biến có dự phòng về token của cổng (`--ent-*`, `--pu-*`); chuyển màu 120 đến 150 ms, chỉ `color`, `background-color`, `border-color`; khối `prefers-reduced-motion`; vòng focus `:focus-visible`.
- Theo hướng dẫn web hiện đại (`autofill-sign-up-form`, `validate-input-after-interaction`): có `<label>`, `autocomplete="new-password"` do trang cha truyền, nút hiện mật khẩu, không chặn dán, lỗi có chữ và biểu tượng. Danh sách quy tắc nên đặt phía trên ô nhập (bàn phím điện thoại che phần dưới): việc bố cục thuộc Task 3.

**Lệch plan**: `PasswordInput` có thêm `name={id}` (trình quản lý mật khẩu cần `name` hoặc `id` ổn định). Không thêm tham số công khai nào khác.

**Cổng B**
| Bước | Kết quả |
|---|---|
| RED: `npx vitest run src/features/account/__tests__/PasswordInput.test.tsx` khi chưa có thành phần | Đỏ: "Failed to resolve import ../components/PasswordInput" |
| Sau khi cài đặt | 12 qua (6 ca `PasswordInput`, 6 ca `PasswordRequirements`) |
| Thử phá: bỏ `aria-pressed` và `role="alert"`, bỏ điều kiện "đã gõ" | 3 test đỏ, đã khôi phục |
| `npx tsc -b` | 0 lỗi |
| `npm run lint` | 0 lỗi, 111 cảnh báo (bằng mức nền), không cảnh báo mới ở `account/components` |
| `npx vitest run` toàn bộ | 246 file, 1761 test, tất cả qua |

**Kiểm bằng mắt** (thành phần chưa gắn vào trang nên tôi dựng một trang mẫu tạm `cpw-preview.html` trên dev server mock, dùng token `ent-*` của khung doanh nghiệp, rồi xóa; ảnh ở `docs/verification/2026-12-15-change-password-redesign/task-2/`):
- 1440 sáng: cả bốn quy tắc đạt, hai ô đang hiện mật khẩu (`1440-light-all-met-visible.jpg`).
- 1440 tối: mật khẩu mới trùng email nên quy tắc email chưa đạt (vòng tròn rỗng), vòng focus hiện trên nút mắt sau một lần nhấn Tab (`1440-dark-email-rule-unmet-eye-focus.jpg`).
- 768 và 390 sáng: lỗi độ dài bọc xuống dòng, không tràn ngang (`scrollWidth` bằng chiều rộng khung nhìn ở cả hai cỡ).
- Đo thật: ô nhập cao 48 px, nút mắt 40 x 40 px. Tương phản chữ: nhãn 13,94 (tối), quy tắc chưa đạt 5,35 (tối) và 4,92 (sáng), lỗi 5,13 (sáng), chữ trong ô 12,38 (tối); đều từ 4,5 trở lên.
- Console: không có lỗi.

**Chưa kiểm**: khối `prefers-reduced-motion` chỉ được đọc trong CSS, công cụ trình duyệt ở đây không giả lập được tùy chọn này; trình đọc màn hình thật chưa thử (chỉ kiểm cây truy cập và thuộc tính). Kiểm lại trong trang thật ở Task 4.
