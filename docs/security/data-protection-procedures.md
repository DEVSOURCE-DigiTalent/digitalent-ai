# Dữ liệu cá nhân, luồng gửi sang AI và vòng đời token

Viết ngày 2026-12-17 từ **mã nguồn hiện tại**. Chỗ nào mã không làm điều gì thì ghi thẳng là chưa làm. Chỗ nào cần chủ sở hữu hệ thống xác nhận (hợp đồng, gói dịch vụ của nhà cung cấp AI) thì ghi "cần xác nhận", không khẳng định.

## 1. Kiểm kê dữ liệu cá nhân

| Nhóm | Bảng chính | Có gì | Ghi chú |
|---|---|---|---|
| Tài khoản | `users`, `employees`, `member_invitations` | email, tên hiển thị, băm mật khẩu (BCrypt), mã nhân viên, phòng ban, vị trí | Hết hạn mời, khóa đăng nhập 5 lần sai → 15 phút |
| Phiên | `refresh_tokens` | băm refresh token, hạn, thiết bị | Xoay vòng mỗi lần làm mới |
| Học tập | `enrollments`, `lesson_progresses`, `assessment_attempts`, `course_final_submissions` | tiến độ, điểm, bài tự luận | Bài tự luận là văn bản người học viết |
| Giám thị thi | `proctoring_sessions`, `proctoring_recordings`, `proctoring_events` | video màn hình, camera, micro, nhật ký sự kiện | Video lưu ở kho tệp; nhật ký ở cơ sở dữ liệu |
| Thanh toán | `course_payments`, `course_orders`, `payment_events` | số tiền, mã giao dịch payOS, tên người mua | Không lưu số thẻ; thanh toán ở payOS |
| Nhật ký | `audit_logs` | ai làm gì, lúc nào (chỉ thêm, không sửa/xóa: trigger ở cơ sở dữ liệu) | Có thể chứa email, tên trong `new_values` |
| Góp ý, báo lỗi | `user_feedbacks` | nội dung, tối đa 3 ảnh chụp màn hình dạng base64 | Ảnh chụp có thể lộ dữ liệu trên màn hình người gửi |

## 2. Cái gì đi sang AI (Gemini) theo từng tính năng

Một nhà cung cấp: Gemini (Google). Khóa nằm trong biến môi trường/user-secrets, không trong mã. Từ 2026-12-17 mỗi lần gọi ghi một dòng nhật ký `Gemini usage feature=… model=… promptTokens=… outputTokens=… thoughtsTokens=… totalTokens=… elapsedMs=…`; **không ghi nội dung câu hỏi hay câu trả lời**.

| Tính năng | Gửi gì | Không gửi |
|---|---|---|
| Trợ lý chatbot (`/assistant/chat`) | cuộc trò chuyện do người dùng gõ; kết quả 4 công cụ chỉ-đọc. Công cụ `get_current_user` trả **tên hiển thị, email, vai trò, tên tổ chức, phạm vi dữ liệu**; `search_database` / `get_record` / `get_analytics` trả bản ghi trong danh sách trắng, theo tổ chức và quyền đọc của người hỏi | số điện thoại, mật khẩu, trường thanh toán; không có SQL tự do |
| Phân tích hành vi thi | nhật ký sự kiện đánh số (thời điểm, loại, số ký tự dán), tên khóa học, lĩnh vực, bậc, điểm trắc nghiệm, số ký tự bài viết | tên người thi, nội dung bài làm, video |
| Chấm gợi ý bài tự luận / minh chứng | văn bản bài làm, đề, tiêu chí, nội dung khóa học, sự kiện giám thị (loại, thời điểm, độ dài). Bài thi dùng thử: bậc, tiêu đề, đề, bài làm | tên người làm bài: các kiểu dữ liệu gửi đi (`TrialEssayAiInput`, `ProctoringEventInfo`, tham số của `EvaluateEvidenceAsync`) không có trường tên hay email. Nhưng **bài làm là văn bản tự do**, người viết có thể tự điền tên mình vào đó |
| Phụ đề video bài giảng (nền tảng) | file video bài giảng của DigiTalent (nội dung của nền tảng, không phải của người học) | dữ liệu người học |
| Gợi ý / kiểm tra nội dung mô đun, đọc thông tư | nội dung khóa học đang soạn, văn bản thông tư | dữ liệu người học |
| Xu hướng bản tin | tiêu đề và tóm tắt tin công khai từ nguồn RSS chính thức | dữ liệu người dùng hay doanh nghiệp |

Điểm đáng để ý: chatbot gửi **email và tên của chính người đang hỏi** cho nhà cung cấp AI, cùng bản ghi mà người đó có quyền đọc. Đó là dữ liệu cá nhân đi ra ngoài; cần nêu trong thông báo quyền riêng tư.

**Cần xác nhận với chủ sở hữu (chưa thể khẳng định từ mã):** gói Gemini đang dùng là gói trả phí/API (dữ liệu không dùng để huấn luyện theo điều khoản của gói đó) hay gói miễn phí; vùng xử lý dữ liệu; có hợp đồng xử lý dữ liệu với doanh nghiệp khách hay không.

## 3. Thời hạn lưu

| Dữ liệu | Hiện trạng |
|---|---|
| Video giám thị | `ProctoringRecordingRetentionService` (chạy mỗi 24 giờ, `ProctoringRetention`) xóa **tệp** 90 ngày sau quyết định chấm (bài cuối khóa, đầu vào, hoặc ngày công bố báo cáo khảo sát dùng thử); với phiên sẽ không bao giờ có quyết định (bỏ dở, thay thế, ghi danh bị hủy) thì 90 ngày sau khi phiên kết thúc. Phiên đang ghi hoặc còn chờ quyết định không bị xóa. Hàng giữ lại, `storage_path` về rỗng, `purged_at` ghi thời điểm xóa; kết quả, nhật ký sự kiện và báo cáo hành vi giữ nguyên. Mốc 90 ngày là hằng số trong mã, không cấu hình, và việc xóa chỉ ghi vào log ứng dụng chứ không vào nhật ký kiểm toán. Chạy thật 2026-12-18 trên bản đã gộp `develop`: phiên kết thúc 120 ngày trước bị xóa tệp (log "1 files deleted after 90 days"), phiên kết thúc 10 ngày trước còn nguyên |
| Nhật ký kiểm toán | giữ vô hạn; chỉ thêm, không sửa/xóa (trigger `audit_logs_append_only`; bảo trì phải bật `digitalent.audit_maintenance` trong giao dịch riêng) |
| Còn lại | không có chính sách tự động xóa; hệ thống lưu trữ (`ARCHIVED`) thay vì xóa cứng |

## 4. Quyền của chủ thể dữ liệu (truy cập, xuất, xóa)

**Chưa có chức năng.** Mã không có điểm cuối xuất dữ liệu cá nhân, xóa tài khoản hay ẩn danh hóa. "Xóa" trong hệ thống là lưu trữ hoặc vô hiệu hóa (`INACTIVE`, `ARCHIVED`). Quy trình thủ công hiện có, nếu có yêu cầu:

1. Xác minh danh tính người yêu cầu qua email đăng ký.
2. Chủ tổ chức vô hiệu hóa tài khoản (đăng xuất mọi phiên, chặn đăng nhập).
3. Quản trị nền tảng trích dữ liệu bằng truy vấn trực tiếp trên cơ sở dữ liệu, ghi lại ai trích, lúc nào.
4. Xóa video giám thị của người đó theo yêu cầu bằng cách đặt hạn lưu thấp hoặc xóa tệp thủ công; ghi vào nhật ký.

Đây là quy trình thủ công, **chưa được kiểm thử**, và chưa có hạn trả lời cam kết. Việc cần làm nếu bị hỏi: xây điểm cuối xuất dữ liệu và ẩn danh hóa (thay tên/email bằng giá trị trung tính, giữ điểm và chứng chỉ để không hỏng báo cáo).

## 5. Vòng đời token

| Loại | Hạn | Nơi lưu | Ghi chú |
|---|---|---|---|
| Access token (JWT) | 480 phút (8 giờ), `Jwt:ExpiresInMinutes` | bộ nhớ trình duyệt | tên claim gốc (`sub`) |
| Refresh token | 7 ngày, xoay vòng nguyên tử; dùng lại token cũ bị từ chối | `localStorage` (môi trường Dev/Demo) | Production cần chuyển sang cookie `HttpOnly; Secure; SameSite` kèm chống CSRF (đã ghi trong `CLAUDE.md`) |
| Đổi mật khẩu | đăng xuất mọi phiên khác, giữ phiên hiện tại | | |

Rủi ro đã biết: refresh token trong `localStorage` bị đọc được nếu có XSS. Giảm nhẹ hiện có: React thoát ký tự mặc định, bộ làm sạch HTML cho nội dung soạn, và Content-Security-Policy ở chế độ **chỉ báo cáo** (`Content-Security-Policy-Report-Only` trong nginx), chưa chặn. Chuyển sang chặn thật cần theo dõi báo cáo vi phạm trước.
