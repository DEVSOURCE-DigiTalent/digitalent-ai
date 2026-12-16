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

## Task 3: `ChangePasswordCard`

**Đã làm** (`frontend/src/features/account/components/ChangePasswordCard.tsx`, thêm phần thẻ vào `change-password.css`)
- Một `<form>` có tiêu đề "Đổi mật khẩu" (`tabIndex={-1}`), câu "Các thiết bị khác sẽ bị đăng xuất. Thiết bị này giữ phiên.", ba `PasswordInput` (hiện tại, mới, nhập lại) với `autocomplete` đúng, `PasswordRequirements` đặt **trên** hai ô mật khẩu mới (theo hướng dẫn: bàn phím điện thoại không che luật), nút "Đổi mật khẩu" / "Đang lưu…" có biểu tượng quay.
- Kiểm cục bộ khi rời ô và khi gửi, dùng `checkNewPassword`; lỗi theo ô, không hiện lúc đang gõ. Nút chỉ bật khi ba ô đủ và hợp lệ; gửi ép (Enter) khi chưa hợp lệ thì đưa focus tới ô sai đầu tiên.
- Ánh xạ mã lỗi server (`errors[0].message`): `WRONG_CURRENT_PASSWORD` về ô hiện tại; `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG`, `PASSWORD_TOO_COMMON`, `PASSWORD_SAME_AS_EMAIL`, `PASSWORD_REUSED` về ô mới; mã lạ hoặc lỗi mạng thì banner `role="alert"` (lấy `message` của server, mặc định "Không thể đổi mật khẩu."). Giá trị đã gõ được giữ; lỗi ô tự xóa khi sửa ô đó.
- Chống gửi đúp hai lớp: `useRef` đồng bộ cộng `isPending`.
- Thành công: xóa ba ô, banner `role="status"` "Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.", focus về tiêu đề, gọi `onChanged`. Banner tự ẩn khi người dùng bắt đầu sửa lại.
- `PasswordRequirements` nhận thêm prop `id` (để ô mới trỏ `aria-describedby` tới danh sách). Không đổi hành vi cũ.

**Lệch plan**
- Plan chỉ nêu `PASSWORD_LENGTH` và `PASSWORD_TOO_COMMON`, nhưng backend (`PasswordPolicy`) trả `PASSWORD_TOO_SHORT/LONG/TOO_COMMON/SAME_AS_EMAIL`, nên ánh xạ đủ năm mã (đọc từ `AccountUseCases.cs` và `PasswordPolicy`, không đoán).
- Hai ô mật khẩu mới xếp cạnh nhau theo bề rộng của thẻ (container query 480 px) thay vì viewport 880 px: thẻ đặt trong khung có cột hẹp vẫn xếp đúng.

**Lỗi tìm thấy khi xem bằng trình duyệt, đã sửa**: sau khi đổi thành công, focus chuyển về tiêu đề làm ô "hiện tại" mất focus (blur), ô bị đánh dấu đã chạm và hiện "Nhập mật khẩu hiện tại." dù vừa xóa sạch. 22 test ban đầu không bắt được. Đã thêm test hồi quy (đỏ trước khi sửa), sửa bằng cách đặt lại cờ `touched` sau khi chuyển focus.

**Cổng B**
| Bước | Kết quả |
|---|---|
| RED: test khi chưa có thành phần | Đỏ: "Failed to resolve import ../components/ChangePasswordCard" |
| Sau khi cài đặt | 22 test thẻ qua (cùng 12 test của Task 2) |
| Thử phá: bỏ chống gửi đúp và các lần chuyển focus | 8 test đỏ, đã khôi phục |
| Test hồi quy lỗi focus | Đỏ trước khi sửa, xanh sau khi sửa (23 test thẻ) |
| `npx tsc -b` | 0 lỗi |
| `npm run lint` | 0 lỗi, 111 cảnh báo (bằng mức nền), không cảnh báo mới ở `features/account` |
| `npx vitest run` toàn bộ | 247 file, 1784 test, tất cả qua |

**Kiểm bằng trình duyệt** (trang mẫu tạm, giả lập server: mật khẩu hiện tại "wrong" trả `WRONG_CURRENT_PASSWORD`; đã xóa trang mẫu và tắt server; ảnh ở `docs/verification/2026-12-15-change-password-redesign/task-3/`):
- Bàn phím: gõ, Tab qua ba ô và nút mắt, Enter gửi. Trạng thái "Đang lưu…" hiện, nút khóa.
- Sai mật khẩu hiện tại: lỗi hiện dưới ô đầu, focus quay về ô đó, `aria-invalid` và `aria-describedby` đúng, giá trị giữ nguyên, đúng 1 request (`__calls` = 1) (`1440-light-wrong-current-password.jpg`).
- Thành công: banner trạng thái, ba ô trống, focus ở tiêu đề (`document.activeElement` = H2), không còn `role="alert"` (`1440-light-success-status-focus-title.jpg`, chụp sau khi sửa lỗi focus).
- 1440 tối, nhập lại không khớp (`1440-dark-confirm-mismatch.jpg`); 768 tối, hai ô xếp cạnh nhau (`768-dark-two-columns.jpg`); 390 tối, một cột, nút rộng hết thẻ (`390-dark-stacked.jpg`). Không tràn ngang ở cả ba cỡ.
- Tương phản đo thật (tối): tiêu đề 13,94; câu phụ 5,35; lỗi trên nền thẻ 6,84; chữ nút 6,33 khi bật. Nút đang khóa mờ 50 % (theo quy ước, không yêu cầu tương phản).
- Console: không có lỗi từ thẻ. Hai dòng lỗi cũ trong log là của lần tải trang trước (tài nguyên 404 ở trang đầu dev server và một lần HMR của trang mẫu khi tôi sửa file), không lặp lại ở các lần tải sau.

**Chưa kiểm**: `prefers-reduced-motion` (chỉ đọc CSS), trình đọc màn hình thật, giao diện sáng ở 390 và 768 (đã có ở Task 2 cho các ô, nhưng chưa cho cả thẻ), và thẻ trong khung thật của từng cổng: để Task 4 đến Task 6. Mock server (`handlers/platform.ts`) vẫn chỉ kiểm độ dài 8 và không trả các mã lỗi mới, nên khi chạy chế độ mock, lỗi server sẽ không hiện như trên backend thật.
