# Thiết kế lại trang đổi mật khẩu (2026-12-15)

Plan thực hiện: `docs/superpowers/plans/2026-12-15-change-password-redesign.md`. Phụ thuộc luật mật khẩu trong `2026-12-15-security-validation-hardening.md` (mục 9).

## Hiện trạng

Chức năng đổi mật khẩu (`POST /account/change-password`, đã đăng xuất mọi phiên khác, giữ phiên hiện tại) có **ba giao diện riêng**, ba luật và ba kiểu hiển thị:

| Ai | Màn hình | File | Luật tối thiểu | Kiểu |
|---|---|---|---|---|
| Owner, Manager | SHR-02 `/enterprise/account/security` | `features/account/pages/OwnerSecuritySettings.tsx` | 8 | `aw-*` (thẻ teal nhạt, `AccountWorkspace`) |
| Platform Admin, Mentor | SHR-02 `/platform/account/security` | `features/account/pages/SecuritySettingsPage.tsx` (`SharedSecuritySettings`) | 8 | style nội tuyến (`#fff`, `#e2e8f0`...), lớp `pa-*` |
| Employee | EM-11 tab "Bảo mật" | `features/pulse-employee/pages/PulseProfilePage.tsx` | **12** (server chỉ đòi 8) | `pu-*` |

Lỗi trải nghiệm đã thấy khi đọc code:

- Ba trang không cùng giọng thiết kế với các trang đăng nhập, quên mật khẩu, đặt lại (`features/auth`, lớp `pulse-auth-*`: ô nhập có biểu tượng khóa bên trái, nút mắt bên phải, banner thành công và lỗi, nút gửi một hành động).
- Luật lệch: Employee bị chặn mật khẩu 8 đến 11 ký tự dù server cho phép; không trang nào báo mật khẩu phổ biến hay trùng email trước khi gửi.
- Lỗi đưa ra bằng toast hoặc một banner chung, không gắn vào ô sai. Mã lỗi server (`WRONG_CURRENT_PASSWORD`, `PASSWORD_TOO_COMMON`, `PASSWORD_REUSED`, `PASSWORD_LENGTH`) bị bỏ, người dùng chỉ thấy chuỗi chung.
- Trang quản trị nền tảng có nút "đăng xuất các thiết bị khác" chỉ hiện toast "Đã gửi yêu cầu" mà không gọi API: gây hiểu nhầm. Server đã tự đăng xuất các phiên khác khi đổi mật khẩu.
- Thanh đo độ mạnh dùng ba bộ điểm khác nhau; nhãn "Rất mạnh", "Khá" không có căn cứ so với luật thật.

## Mục tiêu

Một thành phần dùng chung, cùng giọng với trang đăng nhập, đúng luật server, dùng ở cả ba nơi. Không đổi API.

## Phân loại bề mặt

Chế độ **Operate** (form trong màn hình làm việc): rõ ràng, phản hồi tức thì, chuyển động ngắn (80 đến 150 ms cho hover, nhấn; 150 đến 300 ms cho trạng thái). Dùng token của từng cổng, không hardcode hex rời. Văn bản theo `anti-ai-writing`: không dấu gạch ngang dài, nút nêu đúng hành động.

## Thiết kế

**Một thẻ "Đổi mật khẩu"**, thành phần `ChangePasswordCard`, đặt trong khung trang của từng cổng (`AccountWorkspace` cho Owner/Manager, trang SHR-02 cho Platform/Mentor, tab Bảo mật của EM-11). Khung ngoài giữ nguyên của cổng, **bên trong thẻ giống nhau**:

1. Tiêu đề "Đổi mật khẩu" và một câu: "Các thiết bị khác sẽ bị đăng xuất. Thiết bị này giữ phiên." (sự thật theo `ChangePasswordUseCase`).
2. Ba ô, `PasswordInput`: biểu tượng khóa bên trái, nút hiện/ẩn bên phải (có `aria-pressed` và nhãn), `autocomplete` đúng (`current-password`, `new-password` hai lần), nhãn cố định phía trên (không chỉ placeholder). Thứ tự: Mật khẩu hiện tại, Mật khẩu mới, Nhập lại mật khẩu mới.
3. Dưới ô "Mật khẩu mới": `PasswordRequirements` là danh sách điều kiện **đúng luật server**, cập nhật khi gõ, mỗi dòng có biểu tượng và chữ (không chỉ màu): "Từ 8 đến 72 byte (tiếng Việt có dấu tính nhiều byte hơn)", "Không nằm trong danh sách mật khẩu phổ biến", "Khác email đăng nhập", "Khác mật khẩu hiện tại". Bỏ thanh "Yếu, Trung bình, Mạnh". Có thể thêm gợi ý không ràng buộc ("Dài hơn thì an toàn hơn") một dòng.
4. Lỗi gắn vào ô gây lỗi bằng `aria-describedby` và `role="alert"`: sai mật khẩu hiện tại hiện dưới ô đầu; lỗi mật khẩu mới dưới ô thứ hai; không khớp dưới ô thứ ba. Kiểm cục bộ khi rời ô (`onBlur`) và khi gửi; kiểm từ server ánh xạ theo mã lỗi.
5. Nút một hành động "Đổi mật khẩu", chỉ bật khi ba ô đủ và hợp lệ; khi đang gửi chữ đổi thành "Đang lưu…" và có biểu tượng quay. Một nhấn không gửi hai lần.
6. Thành công: banner trạng thái (`role="status"`) "Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất." thay cho toast; xóa cả ba ô; đưa focus về tiêu đề thẻ.
7. Bên cạnh hoặc dưới thẻ giữ "Lịch sử đăng nhập" như hiện có. Gỡ nút "đăng xuất các thiết bị khác" giả.

**Tông**: lấy từ trang đăng nhập (ô nhập bo góc, biểu tượng dẫn đầu, banner trạng thái, một nút chính), nhưng bám bảng màu **nền của cổng đang chứa** (owner teal sáng, console xanh ngọc, pulse). Không dùng gradient chữ, không thẻ trong thẻ, không viền trái dày. Tab, focus và chọn chữ theo token của cổng.

**Chuyển động**: chuyển trạng thái điều kiện (đạt/chưa) 150 ms bằng `opacity`/`color`; thanh banner xuất hiện 200 ms; có `@media (prefers-reduced-motion: reduce)` tắt hết.

**Responsive**: một cột dưới 640 px, hai ô mật khẩu mới đặt cạnh nhau từ 880 px; vùng chạm nút mắt tối thiểu 40 px.

**Tiền tố lớp CSS**: `cpw-*` trong `features/account/components/change-password.css` (kiểm không trùng trước khi đặt tên).

## Hành vi dữ liệu

- Dùng `useChangePassword()` hiện có (`hooks/use-platform.ts`) và `platformService.changePassword` (gửi kèm `refreshToken`); không đổi API.
- Luật nằm ở `frontend/src/lib/password-policy.ts`: `PASSWORD_MIN_LENGTH = 8`, `PASSWORD_MAX_BYTES = 72`, `checkNewPassword(...)`. `features/auth/validation.ts` (`passwordSchema`) cũng dùng file này để đăng ký và đặt lại cùng một luật.
- Ánh xạ lỗi server: `WRONG_CURRENT_PASSWORD` → ô hiện tại; `PASSWORD_LENGTH`, `PASSWORD_TOO_COMMON`, `PASSWORD_REUSED` → ô mới; mã lạ → banner lỗi chung.

## Tiêu chí hoàn thành

- Ba nơi dùng cùng `ChangePasswordCard`; các thành phần `PasswordField` cục bộ của `OwnerSecuritySettings.tsx` và khối form của `SharedSecuritySettings`, `PulseProfilePage` bị xóa.
- Vitest: luật (`checkNewPassword`), thành phần (lỗi theo ô, nút khóa khi chưa hợp lệ, gửi một lần, xóa ô khi thành công, ánh xạ mã lỗi) và ba trang còn hiển thị thẻ.
- Kiểm bằng trình duyệt thật (Playwright) ở 1440, 768, 390 px, chế độ sáng và tối của Owner, `prefers-reduced-motion`, bàn phím (Tab, Enter, Esc), đọc `browser_snapshot`; ảnh chụp lưu trong `docs/ui-redesign/change-password/`.
- Không còn chuỗi có dấu gạch ngang dài hoặc từ cấm trong `anti-ai-writing`.
