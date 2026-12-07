# Mua khóa học của doanh nghiệp qua payOS (2026-12-07)

Schema v3.16 (`docs/database/DigiTalent_AI_Canonical_v3_16.sql`, migration `AddCoursePayments`).

## Vấn đề trước đây

- `POST /courses/{id}/purchase` ghi `course_orders` ngay khi bấm mua: chưa trả tiền đã học được.
- Link payOS chỉ để trang trí; lỗi thì trả link giả `pay.payos.vn/web/demo/...`.
- Trang checkout hiện ảnh VietQR viết cứng (tài khoản cố định) và nút "Tôi đã chuyển khoản thành công" chỉ đổi màn hình.
- Webhook payOS kiểm chữ ký trên `JsonSerializer.Serialize(request.Data)` (khóa PascalCase, thiếu trường): webhook thật của payOS luôn bị từ chối (lỗi IT-12).

## Luồng mới

1. OW-CHECKOUT `/enterprise/courses/checkout` → `POST /api/v1/course-payments {courseIds, buyerName, buyerEmail, buyerPhone, note}`
   (`learning.create`). Server tính giỏ như danh sách khóa (`CourseCart`: khóa Cơ bản → `BASIC_COURSE_IS_FREE`, khóa đã mua → 409,
   khóa Nâng cao kèm khóa Trung cấp cùng lĩnh vực khi chưa có), tạo `course_payments` PENDING, gọi payOS
   `POST /v2/payment-requests` (orderCode 14 chữ số, `description` = `DTK` + 6 số ≤ 9 ký tự, items, buyer, `expiredAt` =
   `CoursePayments:ExpiresInMinutes`, chữ ký HMAC-SHA256 trên `amount&cancelUrl&description&orderCode&returnUrl`).
   Trả `checkoutUrl`, `qrCode` (chuỗi VietQR), tài khoản nhận. payOS lỗi → giao dịch FAILED + 400 `PAYMENT_GATEWAY_ERROR`.
   Mỗi tổ chức chỉ một giao dịch chờ: giao dịch chờ cũ được hỏi payOS (đã trả → mở khóa), còn lại bị hủy (cả link payOS).
2. Trang vẽ QR từ `qrCode`, hiện ngân hàng / số tài khoản / số tiền / nội dung, đếm ngược đến hết hạn, link "Mở trang thanh toán
   payOS". Không có nút "đã chuyển khoản". Trang hỏi `GET /course-payments/{id}` mỗi 3 s; server hỏi payOS
   (`GET /v2/payment-requests/{orderCode}`) nên chạy được cả khi webhook không tới được máy (localhost).
   `returnUrl` / `cancelUrl` = `/enterprise/courses/checkout?payment={id}` (`&cancelled=1`): quay lại từ payOS vẫn đúng giao dịch.
3. Tiền về: webhook `POST /api/v1/payment-webhooks/payos` (công khai) — chữ ký kiểm trên object `data` đúng như payOS gửi
   (khóa sắp xếp, `key=value&…`, null → rỗng, mảng → JSON đã sắp khóa) — hoặc lần hỏi payOS ở bước 2, hoặc job đối soát
   `CoursePaymentReconciliationService` (mỗi `ReconcileIntervalSeconds`, tối đa 20 giao dịch chờ > 1 phút).
   `CoursePaymentSettlement.MarkPaidAsync`: số tiền ≥ giao dịch → PAID + `CoursePurchaseFulfilment` (một `course_orders` mỗi khóa
   chưa có, `payment_id`; chờ duyệt nội dung `ResearchReview`; nâng trần lĩnh vực; thông báo `COURSE_PAYMENT_PAID` cho người mua)
   trong cùng một SaveChanges, khóa lạc quan `row_version`: webhook, trang và job cùng lúc thì chỉ một lần mở khóa.
   Thiếu tiền → vẫn PENDING, ghi `payment_events` UNDERPAID. Tiền về sau khi đã hủy / hết hạn → vẫn PAID (tiền đã nhận).
4. Hủy: `POST /course-payments/{id}/cancel` — hỏi payOS trước (đã trả thì mở khóa, không hủy), rồi hủy link payOS.

Webhook dùng chung URL với gói cá nhân: orderCode của `course_payments` → luồng trên; còn lại → `IndividualCommerceService`
(nay cũng kiểm chữ ký trên `data` gốc); mã lạ → 200 (payOS gọi thử khi xác nhận URL).

## Không có cổng thanh toán

Thiếu một trong `IndividualCommerce:PayOS:ClientId|ApiKey|ChecksumKey` → `PAYMENT_NOT_CONFIGURED`, trừ khi
`CoursePayments:AllowWithoutGateway` = true (appsettings.Development.json): khi đó giao dịch NONE được PAID ngay để demo.
`POST /courses/{id}/purchase` chỉ còn cho demo / test: có payOS → 400 `PAYMENT_REQUIRED`. Chế độ mock của frontend = máy chủ
không cổng thanh toán (PAID ngay, không có mã QR — không bịa mã có thể quét được).

## Cấu hình khi triển khai

- Khóa payOS qua biến môi trường / user-secrets (`IndividualCommerce__PayOS__ClientId`, `__ApiKey`, `__ChecksumKey`), không để trong appsettings.
- Khai báo webhook trong payOS: `https://<tên miền>/api/v1/payment-webhooks/payos`.
- `IAppUrlResolver` quyết định `returnUrl`: đặt đúng địa chỉ công khai của frontend.
