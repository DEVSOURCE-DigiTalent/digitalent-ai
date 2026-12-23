# Realtime: mọi trang, mọi vai trò tự cập nhật

## Yêu cầu
Dữ liệu đang xem tự đổi khi người khác (hoặc tác vụ nền) thay đổi, không phải tải lại trang. Áp dụng cho mọi vai trò và mọi khung giao diện.

## Hiện trạng (kiểm ngày 2026-12-22)
- Chỉ khung `MainLayout` kết nối hub. Cổng Nhân viên, Mentor, Platform Admin, Cá nhân không kết nối.
- Thông báo đẩy chỉ hiện toast; chuông và danh sách không tải lại.
- Mất kết nối khoảng 40 giây là thôi hẳn.
- Nhiều sự kiện không đẩy gì.

## Cách làm
Không gắn lệnh đẩy vào từng use case. Sau mỗi lần lưu thành công, server gửi tín hiệu `DataChanged { session }` (không kèm dữ liệu) tới đúng nhóm người; trình duyệt tự tải lại những truy vấn đang mở qua API, nên phân quyền giữ nguyên.

### Ai nhận (`RealtimeAudience`)
| Thay đổi | Nhóm |
|---|---|
| Thông báo | người nhận |
| Dòng có `OrganizationId` | tổ chức đó |
| Bảng nền tảng (catalog, từ điển ký hiệu, thông tư) | nhân sự DigiTalent |
| Tin tức, vai trò và quyền | tất cả |
| Dòng con không có `OrganizationId` | tổ chức của người thao tác; người thao tác là nhân sự DigiTalent hoặc không có (tác vụ nền) thì tất cả |

Luôn thêm: nhân sự DigiTalent (PLATFORM_ADMIN, MENTOR) và chính người thao tác. Người dùng cá nhân không có tổ chức chỉ báo cho chính họ.
Bỏ qua: refresh token, nhật ký kiểm tra, mã đặt lại mật khẩu, mã xác minh, sự kiện và đoạn ghi hình giám sát, hàng đợi email, sự kiện thanh toán, nhật ký xác minh chứng chỉ.

Server gộp tín hiệu trong 800 ms cho mỗi nhóm.

### Trình duyệt
- Một kết nối duy nhất đặt ở gốc ứng dụng, cho mọi khung.
- Gộp nhiều tín hiệu; tải lại cách nhau ít nhất 3 giây; tab ẩn thì đợi hiện lại.
- Không tải lại khi: con trỏ đang ở ô nhập trong biểu mẫu; hộp thoại che màn hình (`aria-modal`) có ô nhập đang mở; trang báo đang làm dở (`useRealtimeHold`): đang thi, đang làm bài, đã chọn đáp án chưa nộp, hoặc có thay đổi chưa lưu. Hết vướng thì tải bù.
- Không đoán theo địa chỉ trang: trang làm bài cũng là trang xem kết quả, nên chỉ phần đang làm mới giữ. Nộp xong thì trang lại tự cập nhật.
- Thông báo đẩy (chuông, toast) đi đường riêng, không bị giữ.
- Truy vấn tốn lượt AI đặt `meta: { realtime: false }`.
- `session = true` (tài khoản, vai trò, tổ chức, gói, khóa đã mua đổi): đọc lại `/auth/me`.
- Kết nối lại không giới hạn (chờ tối đa 30 giây mỗi lần), token hết hạn thì làm mới trước, nối lại xong thì tải bù.

## Không làm
Không đổi schema, không thêm toast cho sự kiện mới, không hiện con trỏ hay chỉnh chung như Google Docs. Một tiến trình API (chưa cần backplane Redis).

## Kiểm
Test đơn vị cho `RealtimeAudience`, bộ gộp, lịch tải lại; chạy thật hai người dùng cho từng vai trò; trang để yên không nhận tín hiệu liên tục.
