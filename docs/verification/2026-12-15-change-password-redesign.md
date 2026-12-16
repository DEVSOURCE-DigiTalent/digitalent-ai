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

## Task 4: trang Bảo mật của Owner và Manager

**Đã làm**
- `OwnerSecuritySettings.tsx` (`EnterpriseSecuritySettings`, dùng cho Owner và, với `compact`, cho Manager): xóa `PasswordField` cục bộ, thanh "Độ mạnh mật khẩu", state và hàm `submit`; thay bằng `<ChangePasswordCard email={useCurrentUser email} />`. Giữ nguyên khung `AccountWorkspace`, khối ghi chú bên phải, bảng "Lịch sử đăng nhập" và nút "Xem thêm / Thu gọn" của Manager.
- Xóa CSS không còn ai dùng: `.aw-password-fields`, `.aw-password*`, `.aw-strength*` trong `account-workspace.css` (16 dòng) và các selector tương ứng trong `manager-account.css` (giữ nguyên kiểu xuống dòng của file). `grep` xác nhận không còn nơi nào dùng; `.aw-input-icon` được giữ vì hồ sơ và cài đặt tổ chức còn dùng.
- Tiếng Anh: trang cũ có dịch qua `translateUi`, nên thẻ dùng chung cũng dịch (`PasswordInput`, `PasswordRequirements`, `ChangePasswordCard` gọi `useUiLanguage` + `translateUi`) và thêm 21 mục vào `lib/i18n/owner-messages.ts` (bốn khóa đã có trong `messages.ts` thì không lặp lại).
- Test `owner-account-workspace.test.tsx` cập nhật trước: nhãn "Nhập lại mật khẩu mới", nút "Đổi mật khẩu", lỗi không khớp nằm dưới ô nhập lại (có `aria-describedby`), mật khẩu trùng email, thành công xóa ô và hiện trạng thái, một thẻ duy nhất và không còn thanh độ mạnh. Thêm test chế độ tiếng Anh cho thẻ.

**Lệch plan**: thêm phần tiếng Anh (plan không nhắc) để không làm mất bản dịch có sẵn của trang Owner.

**Cổng B**
| Bước | Kết quả |
|---|---|
| RED: sửa test trước khi sửa trang | 3 test đỏ (nhãn, trùng email, thành công) |
| Sau khi thay form | `npx vitest run src/features/account src/lib/i18n`: 49 qua |
| `npx tsc -b` | 0 lỗi |
| `npm run lint` | 0 lỗi, 111 cảnh báo (bằng mức nền) |
| `npx vitest run` toàn bộ | 247 file, 1787 test, tất cả qua |

**Cổng C** (dev server mock trên localhost, tài khoản demo `owner@` và `manager@`; ảnh ở `docs/verification/2026-12-15-change-password-redesign/task-4/`):
- Owner, sáng, 1440: trạng thái trống; mật khẩu phổ biến `12345678` (lỗi dưới ô mới sau khi rời ô, quy tắc "Không phải mật khẩu phổ biến" chưa đạt); nhập lại không khớp; đổi thành công (banner trạng thái, ba ô trống, focus ở tiêu đề, không còn lỗi thừa). Sau đó đổi ngược về mật khẩu demo cũ.
- Owner, tối, 1440 và 390: thẻ theo bảng màu tối của cổng, một cột ở 390, không tràn ngang, nút mắt 40 x 40 px. Tương phản đo thật (tối): tiêu đề 13,94; câu phụ 5,35; lỗi 6,84.
- Manager, sáng, 1440 và 768: cùng thẻ, một cột ở 768 (khung hẹp hơn 480 px sau khi trừ thanh bên), tương phản sáng: tiêu đề 15,36; câu phụ 4,92; lỗi 5,98; không tràn ngang. Lịch sử đăng nhập vẫn rút gọn (mock chỉ có 3 dòng nên không có nút "Xem thêm"; hành vi mở rộng được test tự động giữ nguyên và qua).
- Console: không lỗi mới (hai dòng lỗi cũ trong log thuộc lần tải trước, của trang mẫu Task 3).

**Phát hiện, chưa sửa (có từ trước)**: ở chế độ tối của Owner, các thẻ `aw-card` (lịch sử đăng nhập) và khối ghi chú bên phải vốn luôn sáng (CSS cứng `#fff`, `account-workspace.css`), trong khi thẻ đổi mật khẩu mới theo màu tối của cổng, nên cạnh nhau hơi lệch tông. Thẻ mới đúng theo thiết kế ("bám bảng màu nền của cổng"); việc làm tối hai khối còn lại là một việc riêng.

**Chưa kiểm**: nhánh "sai mật khẩu hiện tại" trên trang thật (mock server không kiểm mật khẩu hiện tại, chỉ backend thật trả `WRONG_CURRENT_PASSWORD`; ánh xạ này đã được test đơn vị và kiểm bằng server giả ở Task 3), `prefers-reduced-motion`, trình đọc màn hình thật.

### Task 4 (bổ sung): kiểm tra trên hệ thống thật, không dùng mock

Lý do: ở lần kiểm đầu, mock server không kiểm mật khẩu hiện tại và không trả các mã lỗi mới, nên nhánh lỗi từ backend chưa được xem trên trang thật. Lần này chạy backend ASP.NET Core thật (`dotnet run`, Development, cổng 5000) trên một PostgreSQL 16 tạm (container `postgres:16-alpine` có sẵn, cổng 55432, đã xóa sau khi xong) và frontend với `VITE_USE_MOCK=false`. Không chạm vào `appsettings.json` hay khóa nào; chuỗi kết nối truyền bằng biến môi trường.

**Test backend mới** `backend/tests/DigiTalent.Tests/Auth/ChangePasswordErrorContractTests.cs`: chạy use case thật qua `ExceptionHandlingMiddleware` thật và kiểm đúng điều thẻ ở frontend đọc (`status` 400, `errors[0].field`, `errors[0].message`) cho sáu mã: `WRONG_CURRENT_PASSWORD` (field `currentPassword`), `PASSWORD_REUSED`, `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_COMMON`, `PASSWORD_TOO_LONG`, `PASSWORD_SAME_AS_EMAIL` (field `newPassword`) và một ca đổi thành công trả 200. Kiểm bằng cách phá thử: đổi `PASSWORD_REUSED` thành `PASSWORD_REUSED_X` và field `currentPassword` thành `current` trong use case thì đúng 2 ca đỏ; khôi phục rồi qua (`git diff` use case rỗng).

**Gọi API thật** (đăng nhập `owner@digitalent.ai`): cả năm ca bị từ chối trả 400 với đúng field và mã ở trên.
- Ca mật khẩu dài 90 byte gửi bằng `curl` trong Git Bash lần đầu cho kết quả 200. Nguyên nhân là `curl` trên Windows làm hỏng byte UTF-8 của chữ có dấu nên máy chủ nhận chuỗi khác, không phải lỗi backend. Gửi lại bằng Python với UTF-8 đúng: 30 chữ có dấu (90 byte) → 400 `PASSWORD_TOO_LONG`; 73 ký tự ASCII → 400 `PASSWORD_TOO_LONG`; 24 chữ có dấu (đúng 72 byte) → 200. Lần `curl` làm đổi mật khẩu tài khoản demo trong DB tạm, đã khôi phục bằng cách sao chép hash của tài khoản demo khác, rồi xác nhận đăng nhập lại được.

**Trên trang thật** (trình duyệt tích hợp, 1440 x 900; ảnh ở `task-4-real/`):
- Owner nhập mật khẩu hiện tại sai → backend trả 400, lỗi "Mật khẩu hiện tại không đúng." hiện dưới đúng ô hiện tại, ô được đánh `aria-invalid`, `aria-describedby` trỏ tới lỗi, focus nhảy về ô đó, hai ô mới giữ nguyên giá trị.
- Owner đổi thành công → banner "Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.", ba ô trống, focus ở tiêu đề. Đăng nhập bằng mật khẩu cũ → 401, bằng mật khẩu mới → 200.
- Phiên: tạo một phiên "thiết bị khác" bằng API trước khi đổi; đọc bảng `refresh_tokens` ngay sau khi đổi từ trình duyệt (chưa chạm token nào): token của thiết bị khác và token cũ đã bị thu hồi, token của chính trình duyệt đổi vẫn còn hiệu lực. Chính điều này đã khẳng định thiết kế "đăng xuất các thiết bị khác, giữ phiên hiện tại" chạy đúng trên backend thật.
- Ghi nhận thêm (không phải lỗi): ở lần thử đầu tôi dùng lại token đã bị thu hồi của thiết bị khác để gọi refresh; backend trả 401 và thu hồi mọi token của người dùng (phát hiện dùng lại token, đúng như thiết kế của `RefreshTokenUseCase`). Vì vậy lần thử sau đọc DB trước khi chạm vào token.
- Manager (compact) → cùng thẻ, mật khẩu hiện tại sai → cùng lỗi dưới ô hiện tại, trên dữ liệu lịch sử đăng nhập thật.
- Console: chỉ có dòng 400 của yêu cầu bị từ chối (đúng kỳ vọng). Log của API: 0 dòng `fail:` hay `crit:`.

**Cổng A đầy đủ** (có `DIGITALENT_TEST_POSTGRES_CONNECTION` trỏ tới một DB `_test` tạm): 1475 test, 1465 qua, 10 bỏ qua (MinIO, ffmpeg), 0 lỗi. Lần chạy đầu không có biến này có 143 test Postgres đỏ vì thiếu kết nối (không liên quan thay đổi), nên chạy lại đúng cách.

**Dọn dẹp**: dừng frontend (id của app) và backend (PID kiểm bằng đường dẫn tiến trình `DigiTalent.Api.exe` trong repo), xóa hai container tạm, xóa file token tạm, đặt lại viewport.

**Vẫn chưa kiểm**: `prefers-reduced-motion`, trình đọc màn hình thật; tài khoản Platform Admin / Mentor / Employee (thuộc Task 5, 6).

## Task 5: trang Bảo mật của Platform Admin và Mentor

**Đã đổi** (`frontend/src/features/account/pages/SecuritySettingsPage.tsx`, 449 → 142 dòng): `SharedSecuritySettings` dùng `ChangePasswordCard` thay cho form riêng. Bỏ thanh "Độ mạnh mật khẩu", danh sách quy tắc cũ, hai khối báo thành công / lỗi viết inline, và nút "Đăng xuất khỏi thiết bị khác" chỉ hiện thông báo mà không làm gì (không gọi API nào). Việc đăng xuất thiết bị khác nay do chính backend làm khi đổi mật khẩu thành công, và thẻ nói rõ điều đó. Giữ nguyên tiêu đề, phụ đề theo vai (Mentor / Platform), khối "Phiên làm việc hiện tại", 2FA và bảng "Đăng nhập gần đây". Style inline chuyển sang `shared-security.css` (`ss-*`, màu lấy từ token của khung host, hex chỉ là dự phòng cuối); lưới giữ lớp `mw-security-grid` và biến `--mw-security-columns` của Mentor. Quy tắc mật khẩu giờ khớp backend (8 ký tự, tối đa 72 byte, không phổ biến, không trùng email, khác mật khẩu hiện tại), thay cho kiểm 8 ký tự cũ.

**Test viết trước (đỏ rồi xanh)**: `src/features/account/__tests__/SharedSecuritySettings.test.tsx`, 7 ca. Lần đầu 3 ca đỏ (form đơn, quy tắc dùng chung, gửi và báo thành công), 4 ca đã xanh vì chỉ khẳng định phần giữ nguyên (lịch sử, trạng thái rỗng, hai phụ đề). Sau khi sửa: 7/7 xanh.

**Cổng B**: `tsc -b` 0 lỗi; lint 0 lỗi, 111 cảnh báo (không tăng); `vitest run` 248 file, 1794 test qua (trước Task 5: 247 file, 1787).

**Cổng C trên hệ thống thật** (backend `dotnet run` + Postgres tạm, frontend `VITE_USE_MOCK=false`):
- Platform Admin `/platform/account/security` 1440: một form, không còn nút đăng xuất giả; tương phản tiêu đề 17,85, phụ đề 7,58; không tràn ngang. Mật khẩu hiện tại sai → backend trả 400, lỗi hiện dưới ô, `aria-invalid=true`, `aria-describedby=cpw-current-error`, focus ở ô đó. Đổi đúng → banner "Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.", 3 ô được xóa, focus về tiêu đề.
- Mentor `/mentor/account/security` 1440: phụ đề Mentor còn, một form; tương phản 17,85 và 4,92; mật khẩu hiện tại sai → cùng hành vi lỗi như trên. Nút chính màu xanh theo tông Mentor, Platform màu đất nung theo tông Admin (thẻ lấy `--ent-primary` của từng khung).
- 768: lưới một cột, hai ô mật khẩu mới cạnh nhau, không tràn. 390 (cả hai vai): một cột, hai ô xếp dọc, bảng lịch sử cuộn trong khung, không tràn ngang.
- Phát hiện khi xem: chip IP "Không rõ" bị xuống dòng ở 768 → thêm `white-space: nowrap`, đo lại chip cao một dòng (18 px).
- DB sau đó: mỗi tài khoản còn đúng 1 refresh token hoạt động; log API 0 dòng `fail:` / `crit:`.
- Ảnh: `docs/verification/2026-12-15-change-password-redesign/task-5/` (8 ảnh: 1440 platform trống / sai mật khẩu / thành công, 768 platform, 390 platform, 1440 mentor trống / sai mật khẩu, 390 mentor).

**Dọn dẹp**: dừng frontend (id của app), backend (PID 4956, kiểm đường dẫn `DigiTalent.Api.exe` trong repo), xóa container `dt-pwd-verify-pg`, xóa log tạm, đặt lại viewport.

**Vẫn chưa kiểm**: `prefers-reduced-motion`, trình đọc màn hình thật; trang Employee (Task 6).

## Task 6: tab Bảo mật trong hồ sơ Employee (EM-11)

**Đã đổi**: `PulseProfilePage.tsx` (1046 → 868 dòng) mount `ChangePasswordCard` trong tab Bảo mật. Bỏ toàn bộ form cũ: 6 state mật khẩu, `getPasswordStrength` ("Độ mạnh: Yếu / Trung bình / Mạnh"), `handlePasswordSubmit` và JSX. Luật cũ bắt 12 đến 128 ký tự và báo lỗi bằng toast; nay dùng luật chung 8 ký tự, tối đa 72 byte (cùng backend), lỗi hiện dưới ô gây lỗi. Giữ nguyên danh sách "Lịch sử phiên đăng nhập gần đây", thẻ chính sách và các tab khác. Xóa 90 dòng CSS chết trong `pulse.css` (`.pu-sec-form`, `.pu-input-group`, `.pu-input-label`, `.pu-input-password-wrap`, `.pu-password-toggle-btn`, `.pu-pass-strength*`), mỗi class đã kiểm không còn nơi dùng; giữ `.pu-input-field` và `.pu-sec-submit-btn` vì tab Tùy chọn còn dùng.

**Test viết trước (đỏ rồi xanh)**: `PulseProfilePage.test.tsx`, ca cũ "enforces backend password rules…" (khẳng định luật 12 ký tự, nhãn "Độ mạnh", toast) được thay bằng 5 ca: lịch sử đăng nhập có giá trị dự phòng; thẻ dùng chung và không còn form cũ; mật khẩu 9 ký tự được gửi đi và báo thành công; ngắn / trùng mật khẩu hiện tại / xác nhận lệch bị chặn trước khi gọi API; mã `WRONG_CURRENT_PASSWORD` hiện dưới ô mật khẩu hiện tại, không toast. Lần đầu 4 ca mới đỏ, ca lịch sử xanh; sau khi sửa 9/9 xanh.

**Cổng B**: `tsc -b` 0 lỗi; lint 0 lỗi, 111 cảnh báo (không tăng); `vitest run` 248 file, 1798 test qua (Task 5: 1794).

**Cổng C trên hệ thống thật** (backend `dotnet run` + Postgres tạm, frontend `VITE_USE_MOCK=false`, `employee@digitalent.ai`, `/enterprise/me/profile` → tab Bảo mật):
- 1440: đúng một thẻ "Đổi mật khẩu", không còn thanh độ mạnh cũ; tương phản tiêu đề 15,08, phụ đề 4,92; không tràn ngang; lưới 2 cột (thẻ | lịch sử + chính sách).
- Mật khẩu hiện tại sai → backend 400, lỗi "Mật khẩu hiện tại không đúng." dưới ô, `aria-invalid=true`, `aria-describedby=cpw-current-error`, focus ở ô đó, không có toast.
- Mật khẩu mới 9 ký tự (`Kx7!mQ2zr`, luật 12 ký tự cũ từng chặn) + hiện tại đúng → banner "Đã đổi mật khẩu. Các thiết bị khác đã đăng xuất.", 3 ô được xóa, focus về tiêu đề. API xác nhận sau đó: đăng nhập bằng mật khẩu cũ 401, bằng mật khẩu 9 ký tự 200.
- 768: một cột, hai ô mật khẩu mới cạnh nhau, không tràn. 390: một cột, hai ô xếp dọc, bảng lịch sử nằm gọn trong thẻ, không tràn.
- Log API 0 dòng `fail:` / `crit:`. Việc thu hồi phiên thiết bị khác không lặp lại ở đây (tài khoản chỉ có một phiên trình duyệt); phần đó đã chứng minh trong Task 4 bằng bảng `refresh_tokens`.
- Ảnh: `docs/verification/2026-12-15-change-password-redesign/task-6/` (5 ảnh).

**Dọn dẹp**: dừng frontend (id của app), backend (PID 5060, kiểm đường dẫn `DigiTalent.Api.exe` trong repo), xóa container `dt-pwd-verify-pg`, xóa log tạm, đặt lại viewport.

**Vẫn chưa kiểm**: `prefers-reduced-motion`, trình đọc màn hình thật; tour hướng dẫn của Employee tự bật lần đầu và phải đóng tay trước khi thao tác (hành vi có sẵn, không đổi).

## Task 7: kiểm tra hình ảnh, phản biện và chỉnh

**Cách làm (nói thẳng)**: chạy trên hệ thống thật (backend `dotnet run` + Postgres tạm, frontend `VITE_USE_MOCK=false`), bằng trình duyệt trong app, vì Playwright MCP không chạy được ở máy này. Chấm điểm do một mình tôi làm trong cùng ngữ cảnh, không có phiên con độc lập như `critique.md` ưu tiên, nên đây là bản chấm **suy giảm (single-context)**, không phải hai bên đánh giá riêng. Không chạy `impeccable detect` vì công cụ đó đọc mã nguồn markup, còn bằng chứng ở đây là số đo trên trang đang chạy.

**Đo được** (Owner `/enterprise/account/security`, Platform `/platform/account/security`, Mentor `/mentor/account/security`, Employee `/enterprise/me/profile` tab Bảo mật):
- Nút mắt 40x40 ở cả 3 ô, cả 4 cổng; ô nhập cao 48; nút gửi cao 48. Không cổng nào tràn ngang ở 1440 / 768 / 390 (`scrollWidth = clientWidth` sau khi khung ổn định; số 816 đo được lúc sidebar Owner đang thu lại là trạng thái chuyển tiếp, đo lại 762 = 762). Bảng lịch sử đăng nhập cuộn trong khung riêng của nó, không làm trang tràn.
- Owner tối: nền thẻ `rgb(20, 34, 40)`, nhãn `rgb(230, 239, 240)`, đọc rõ. Thẻ lịch sử bên dưới vẫn sáng (cứng `#fff` trong `account-workspace.css`, có từ trước, không thuộc Task này).
- Màu nút chính đi theo host: Platform đất nung, Mentor và Employee xanh dương, Owner xanh ngọc.
- Bàn phím (Owner): thứ tự Tab là ô hiện tại, mắt, ô mới, mắt, ô nhập lại, mắt, rồi sang nút "Làm mới lịch sử đăng nhập"; nút gửi bị `disabled` nên Tab bỏ qua đến khi biểu mẫu hợp lệ. Enter trong một ô trống gửi biểu mẫu, hiện lỗi mọi ô thiếu và đưa focus vào ô đầu tiên sai (đã có test, và đã chạy thật ở Task 4 đến 6).
- `prefers-reduced-motion`: không giả lập được cờ hệ điều hành trong trình duyệt này. Thay vào đó đọc luật CSS thật đang nạp trong trang: có đúng một khối `@media (prefers-reduced-motion: reduce)` chứa `.cpw-*` với `transition: none` và `animation: none` cho banner và vòng quay. Vẫn chưa xem bằng cờ thật.

**Chấm theo 10 nguyên tắc của Nielsen (0 đến 4)**:

| Nguyên tắc | Điểm | Ghi chú |
| --- | --- | --- |
| 1 Hiển thị trạng thái hệ thống | 4 | Danh sách luật chuyển "Đạt", nút "Đang lưu…", banner thành công, focus về tiêu đề |
| 2 Khớp với thế giới thực | 3 | "72 byte" khó hiểu với người dùng thường, nhưng thông báo lỗi có giải thích "chữ có dấu chiếm nhiều byte hơn" |
| 3 Quyền kiểm soát | 3 | Có hiện/ẩn mật khẩu; không có "hủy", nhưng biểu mẫu không có bước không thể quay lại |
| 4 Nhất quán | 4 | Một thẻ cho cả 4 cổng, cùng chữ, cùng thứ tự ô |
| 5 Ngăn lỗi | 4 | Nút gửi khóa đến khi hợp lệ, luật hiện trước khi gõ |
| 6 Nhận diện hơn nhớ lại | 4 | Bốn luật luôn thấy, nhãn luôn hiện, không chỉ dùng placeholder |
| 7 Linh hoạt | 3 | `autocomplete` đúng cho trình quản lý mật khẩu; chưa có gợi ý tạo mật khẩu |
| 8 Tối giản | 4 | Ba ô, bốn luật, một nút; câu phụ chỉ một dòng |
| 9 Giúp nhận biết và sửa lỗi | 4 | Lỗi nằm dưới ô gây lỗi, nói rõ cách sửa, `aria-describedby`, focus vào ô sai |
| 10 Trợ giúp | 3 | Câu "Các thiết bị khác sẽ bị đăng xuất. Thiết bị này giữ phiên." nói đúng hậu quả; chưa có liên kết "Quên mật khẩu" ngay trên thẻ |
| **Tổng** | **36/40** | |

Tải nhận thức: 0 mục trượt trên 8 mục kiểm (một mục tiêu, nhóm ≤ 4, nhóm gần nhau, thứ bậc rõ, một quyết định mỗi lúc, ≤ 4 lựa chọn, không cần nhớ từ màn khác, tiết lộ dần). Mức thấp.

**Kiểm chữ theo `anti-ai-writing`**: quét toàn bộ chuỗi của thẻ, ô nhập, danh sách luật, bảng thông báo lỗi. Không có dấu gạch ngang dài hay ngắn (test `uses no dash characters in its copy` giữ điều này); không có từ cấm tiếng Việt ("khai phóng", "nâng tầm", "hệ sinh thái"…) hay tiếng Anh; nút gọi đúng hành động ("Đổi mật khẩu", "Đang lưu…", "Hiện mật khẩu"); lỗi nói điều cần làm, không xin lỗi, không kể lể. Dấu `…` ở "Đang lưu…" là dấu chấm lửng một ký tự, không phải gạch ngang.

**Ba điểm yếu nhất tìm ra, đã sửa** (test viết trước, đỏ rồi xanh; `ChangePasswordCard.test.tsx` 24 → 29, thêm 5 ca):
1. **Vòng focus của nút mắt gần như vô hình** (nguyên tắc 1, khả năng dùng bàn phím). Đo trên trang thật: `.account-workspace :is(a, button):focus-visible` của trang host vẽ viền 3px trong suốt 50% (`rgba(76,168,169,.5)`) đè lên viền của thẻ. Sửa: `.cpw-card .cpw-eye:focus-visible` và `.cpw-card .cpw-submit:focus-visible` (đặc hiệu cao hơn), viền 2px đặc theo `--cpw-accent`. Đo lại: viền đặc xanh trên cả ba nút mắt.
2. **Chữ trong ô 14px trên điện thoại** (iOS Safari tự phóng to trang khi ô nhận focus nếu dưới 16px). Sửa: `font-size: 16px` ở `@media (max-width: 640px)`. Đo lại ở 390: Owner, Mentor, Employee đúng 16px; **Platform vẫn 14px** vì luật `.pulse-ui.pa-console .main-area :is(.field, .select, input, …)` ép 14px với đặc hiệu 0,4,0. Thêm `!important` chỉ trong khối điện thoại, có chú thích lý do; đo lại Platform = 16px.
3. **Tab qua ô chưa gõ vẫn hiện lỗi** (nguyên tắc 5 và 9: người dùng bàn phím chỉ đi qua mà bị báo đỏ cả ba ô). Sửa: thêm cờ `dirty` theo từng ô; blur chỉ đánh dấu "đã chạm" khi ô đã được gõ. Gửi biểu mẫu vẫn kiểm cả ba ô. Ô đã gõ rồi xóa trống vẫn báo "Nhập mật khẩu hiện tại." Đo lại: bấm Tab sáu lần qua cả biểu mẫu, 0 lỗi, 0 `aria-invalid`.

Test mới (đều tên rõ hành vi): `stays quiet when a keyboard user tabs past fields they never typed in`, `still asks for a field that was filled and then cleared`, `still lists every missing field when the form is submitted empty`, hai test đọc CSS thật (`draws the focus ring … outranks the host page`, `uses 16px text … on phones`). Vitest không nạp `.css` qua `?raw` (trả chuỗi rỗng) nên test đọc file bằng `fs` theo `process.cwd()`.

**Cổng B**: `tsc -b` 0 lỗi; lint 0 lỗi, 111 cảnh báo (không tăng); `vitest run` 248 file, 1803 test qua (Task 6: 1798, thêm đúng 5).

**Ảnh**: `docs/ui-redesign/change-password/` (13 ảnh): `owner-{1440,768,390}-light`, `owner-1440-dark`, `platform-{1440,768,390}`, `mentor-{1440,768,390}`, `employee-{1440,768,390}`. Ảnh Platform 390 chụp sau khi sửa cỡ chữ.

**Dọn dẹp**: dừng frontend (id của app), backend (`DigiTalent.Api.exe` trong repo, đã kiểm đường dẫn), xóa container `dt-pwd-verify-pg`, xóa log tạm, đặt lại viewport.

**Vẫn chưa kiểm**: cờ `prefers-reduced-motion` thật của hệ điều hành, trình đọc màn hình thật, Safari iOS thật (chỉ kiểm cỡ chữ tính toán). Manager dùng cùng trang Owner nên không chụp riêng.

