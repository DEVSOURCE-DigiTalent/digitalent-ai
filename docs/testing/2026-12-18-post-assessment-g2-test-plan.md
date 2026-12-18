# Kế hoạch kiểm thử — Đánh giá sau học G2 + G3 (soạn bài, giao bài, làm bài, nộp bài)

- Nhánh `feature/DT-post-learning-assessment-g2`, commit `a363448f`
- Spec: `docs/specs/2026-12-07-post-learning-assessment.md` §20 · Schema v3.18 · Migration `AddPostAssessmentPapers`
- Lập ngày 18/12/2026

G2 (soạn + giao) và G3 (làm + nộp) được làm chung trên nhánh này, nên plan kiểm cả hai.

---

## 1. Phạm vi

| Phần | Màn hình | API |
|---|---|---|
| Soạn bài | SHR-08 `/enterprise/assessment-papers/:taskId`, bước 2 của MG-17 / OW-52 | `post-assessments/tasks/{taskId}/paper…` |
| Giao, mở lại, thu hồi | bước 3–4 của MG-17 / OW-52 | `…/tasks/{taskId}/assignments…` |
| Nhân viên làm bài | EM-17, EM-18, dải bài cần làm ở EM-01 | `me/post-assessments…` |
| Xem bài nộp | SHR-09 | `…/assignments/{id}/submission`, `post-assessments/files/{id}/content` |
| Thông báo, nhắc hạn | chuông thông báo | `PostAssessmentReminders` (job mỗi giờ) |
| Gỡ module nhiệm vụ cũ | MG-08..MG-12 cũ | các controller đã gỡ |
| Migration v3.18 | — | backfill `practical_task_templates.kind` |

**Không kiểm (chưa làm):** chấm điểm, công bố (G4); R&D, mentor (G5); báo cáo (G6); thư viện bài SHR-07; AI gợi ý soạn bài. Phần G1 chỉ kiểm lại những chỗ G2 chạm vào (nhóm G1, HQ-07).

---

## 2. Môi trường và dữ liệu

### 2.1 Môi trường

- DB PostgreSQL local **mới**, ví dụ `digitalent_g2_qa`. Không dùng DB `digitalent` của team, vì nhiều ca sửa ngày trực tiếp trong DB.
- Backend chạy Development ở `http://localhost:5000`: tự migrate và seed 17 người mẫu (`PostAssessmentDemoSeeder`).
- Frontend `npm run dev` ở `http://localhost:5173`, `VITE_USE_MOCK=false`. Chế độ mock chỉ chạy một lượt ngắn (MK-01).
- Trình duyệt:
  - Chrome hoặc Edge mới (chính), có camera và micro thật;
  - một profile Chrome cho Playwright với `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`;
  - Firefox (ghi `audio/ogg`); Safari nếu có máy Mac (ghi `video/mp4`).
- Khung hình 1440, 768, 390, 320 px; giao diện sáng và tối.
- Gọi API bằng script Python hoặc Postman, mỗi tài khoản một token (`POST /api/v1/auth/login`).

### 2.2 Tài khoản

Mật khẩu `Admin@1234`, đuôi `@digitalent.ai`.

| Tài khoản | Người | Dùng để |
|---|---|---|
| `owner@` | Chủ doanh nghiệp | Tạo đợt; làm nhiệm vụ "Các trưởng phòng"; làm thay Kế toán |
| `sale.head@` | Trần Minh Khoa, trưởng phòng Sale (học xong M2-F, M6-F) | Soạn và giao bài Sale; cũng là người được đánh giá trong "Các trưởng phòng" |
| `hoangnam.sale@` | Nguyễn Hoàng Nam (M2-F, M6-F) | Nhân viên Sale đủ điều kiện |
| `thutrang.sale@` | Phạm Thu Trang (M2-F, M3-F) | Nhân viên Sale đủ điều kiện |
| `quocbao.sale@` | Đỗ Quốc Bảo (M1-F, M6-F) | Nhân viên Sale đủ điều kiện |
| `ngocanh.sale@` | Vũ Ngọc Ánh (đang học M2-F) | Không đủ điều kiện |
| `marketing.head@` | Lê Thu Hà (học xong M3-F) | Trưởng phòng chưa học khóa của Đ1 |
| `mailinh.mkt@` | Hoàng Mai Linh (M3-F, M2-F, M6-F) | Nhân viên Marketing đủ điều kiện ở Đ1 |
| `vanphuc.ketoan@` | Lý Văn Phúc (M4-F, M6-F) | Kế toán, đủ điều kiện ở Đ1 (phòng không có trưởng phòng) |
| `kimoanh.ketoan@` | Trịnh Kim Oanh (chưa học xong khóa nào) | Không đủ điều kiện |

Thêm hai tổ chức:

- **B**: không bị giới hạn dùng thử (đã mua ít nhất một khóa), để thử truy cập chéo tổ chức;
- **C**: đang dùng thử, chưa mua khóa, để thử chặn dùng thử.

### 2.3 Đợt dựng sẵn

`owner@` tạo trước qua wizard OW-49. Mỗi đợt có 2 tiêu chí: một của lĩnh vực 2, một của lĩnh vực 6 (Đ3: lĩnh vực 3).

| Đợt | Khóa | Bộ phận | Ngày | Dùng cho |
|---|---|---|---|---|
| Đ1 "QA G2 chính" | M2-F, M6-F | Sale, Marketing, Kế toán | bắt đầu hôm nay; hạn giao +7, nộp +14, chấm +21 ngày | phần lớn các ca |
| Đ2 "QA G2 quá hạn" | M2-F | Sale | như Đ1 | các ca dời ngày bằng SQL |
| Đ3 "QA G2 hủy" | M3-F | Marketing | như Đ1 | hủy đợt khi đang có bài |

Người đủ điều kiện ở Đ1, theo dữ liệu seed:

| Nhiệm vụ | Đủ điều kiện | Không đủ |
|---|---|---|
| Sale | Hoàng Nam, Thu Trang, Quốc Bảo | Ngọc Ánh (đang học), trưởng phòng |
| Marketing | Mai Linh | Đức Anh, Thanh Tâm |
| Kế toán | Văn Phúc | Thị Hương, Kim Oanh |
| Các trưởng phòng | Trần Minh Khoa | Lê Thu Hà (chưa học M2-F / M6-F) |

### 2.4 File mẫu

Để trong một thư mục riêng, ngoài repo.

| Hợp lệ | Không hợp lệ |
|---|---|
| `.docx`, `.doc`, `.pdf`, `.xlsx`, `.xls`, `.pptx`, `.ppt`, `.png`, `.jpg`, `.PDF` (đuôi viết hoa) | `.exe` đổi đuôi thành `.pdf`; `.txt` đổi thành `.docx`; file 0 byte |
| `.mp3`, `.m4a`, `.wav`, `.ogg`, `.weba` | file `.zip` bất kỳ đổi thành `.docx` (ca nghi vấn FI-04) |
| `.mp4`, `.webm`, `.mov` | PDF đúng 50 MB và 50 MB + 1 byte; video 500 MB + 1 byte |
| tên tiếng Việt có dấu; tên dài 220 ký tự | tên `..\..\a.pdf`; tên `"><img src=x onerror=alert(1)>.pdf` |

### 2.5 Dời ngày thay cho chờ thật

Backend đọc giờ hệ thống, nên muốn thử quá hạn thì sửa ngày trong DB kiểm thử rồi tải lại trang:

```sql
-- Bài của một người đã quá hạn nộp (CHECK: reopened_until, nếu có, phải > due_at)
UPDATE task_assignments SET due_at = now() - interval '1 minute' WHERE id = '<assignmentId>';

-- Đợt đã qua hạn giao bài (CHECK: starts_at < assign_due_at < submit_due_at < review_due_at)
UPDATE post_assessment_campaigns SET assign_due_at = now() - interval '1 minute' WHERE id = '<campaignId>';

-- Bài còn 1 ngày tới hạn, giao từ 5 ngày trước: để job nhắc hạn gửi thông báo
UPDATE task_assignments SET due_at = now() + interval '1 day', assigned_at = now() - interval '5 days'
WHERE id = '<assignmentId>';
```

Job nhắc hạn chạy khoảng 50 giây sau khi backend khởi động, sau đó mỗi giờ: khởi động lại backend rồi chờ khoảng 1 phút.

---

## 3. Ca nghi vấn (tìm thấy khi đọc code)

Đây là những chỗ code đang chạy khác spec, hoặc spec chưa nói tới. Plan có ca riêng để thử và ghi lại hiện trạng; sau đó cần **chốt từng mục**: sửa, hoặc ghi vào spec §20.6 là chấp nhận.

| # | Ca | Hiện trạng trong code | Vì sao cần xem |
|---|---|---|---|
| 1 | DT-02 | Lưu một khối không kiểm phiên bản: hai tab cùng sửa thì tab lưu sau ghi đè mà không báo | Đợt ở G1 đã có `CAMPAIGN_CHANGED`; bài thì chưa |
| 2 | GH-16 | Độ dài bản ghi lấy theo `durationMs` trình duyệt gửi lên; server chỉ chặn theo dung lượng | Gửi request sửa tay thì nộp được bản ghi dài hơn đề cho phép |
| 3 | FI-04 | `.docx`, `.xlsx`, `.pptx` chỉ kiểm 4 byte đầu (chữ ký ZIP) | File nén bất kỳ đổi đuôi vẫn lọt; người chấm tải về máy |
| 4 | XN-05 | Owner xem được bài nộp của mọi nhiệm vụ, kể cả nhiệm vụ trưởng phòng đang phụ trách | Spec §20.4 chỉ nói owner với nhiệm vụ đã làm thay hoặc "Các trưởng phòng" |
| 5 | GB-18 | Trưởng phòng cũ, người soạn bài, sau khi thôi làm trưởng phòng vẫn bị giao được chính bài mình soạn | Người làm bài biết đáp án |
| 6 | TB-08 | Nhắc hạn giao bài chỉ gửi cho nhiệm vụ chưa giao cho ai | Nhiệm vụ mới giao một phần người thì không được nhắc |
| 7 | DT-06 | Bắt đầu quay ở tab thứ hai thì lần quay ở tab đầu bị bỏ | Cần xem tab đầu có báo rõ cho nhân viên không |

---

## 4. Ca kiểm thử

**Mức:** P0 = sai thì không phát hành; P1 = quan trọng; P2 = biên, phụ.
**Cách:** API (script / Postman), UI (trình duyệt), DB (truy vấn SQL).

### 4.1 Quyền và phạm vi (PQ)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| PQ-01 | `sale.head` mở MG-15 | Thấy nhiệm vụ Sale của Đ1, Đ2. Không thấy Marketing, Kế toán, "Các trưởng phòng" | P0 | UI |
| PQ-02 | `sale.head` gọi GET bài của nhiệm vụ Marketing và "Các trưởng phòng" | 404 | P0 | API |
| PQ-03 | Owner mở SHR-08 của Sale, chưa bấm "Tôi làm thay" | Xem được, `canEdit = false`; mọi thao tác sửa → 409 `TASK_NOT_YOURS` | P0 | API+UI |
| PQ-04 | Owner mở nhiệm vụ Kế toán (không có trưởng phòng) | Chỉ xem, sửa → 409 `TASK_NOT_YOURS`. Sau "Tôi làm thay" thì soạn và giao được | P0 | API+UI |
| PQ-05 | Owner soạn nhiệm vụ "Các trưởng phòng" | Được, không cần làm thay | P0 | UI |
| PQ-06 | Nhân viên (`hoangnam`) gọi các API `post-assessments/tasks/*` | 403 (thiếu `post_assessment.task.manage`) | P0 | API |
| PQ-07 | Nhân viên mở URL SHR-08, SHR-09, MG-17 | Không vào được trang, không lộ dữ liệu | P1 | UI |
| PQ-08 | Owner mở EM-17 | Không có trong menu; vào bằng URL bị chặn | P2 | UI |
| PQ-09 | Tổ chức C (dùng thử chưa mua khóa) gọi API G2 | 403 (lời nhắn khóa dùng thử). Danh sách EM-17 của nhân viên rỗng, EM-01 không lỗi | P1 | API+UI |
| PQ-10 | Đợt SCHEDULED (nhiệm vụ WAITING) hoặc đã hủy: trưởng phòng mở nhiệm vụ | 404 | P1 | API |
| PQ-11 | Người đã được giao bài, sau đó được đặt làm trưởng phòng của chính phòng đó, mở bài của nhiệm vụ | 403 "Bạn cũng được giao bài này…" ở cả GET bài và SHR-09 | P2 | API |

### 4.2 Bắt đầu bài (BD)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| BD-01 | GET `paper/sources` | Đủ 5 bài mẫu đúng tên. Danh sách chép ≤ 30 bài, mới nhất trước, không có bài của chính nhiệm vụ này | P1 | API |
| BD-02 | Bắt đầu từ từng bài mẫu (5 lần, dùng "Làm lại từ bài khác") | Khối đúng loại, đúng đề, đúng cài đặt như `PaperPresets`. Bảng điểm khởi đầu đo các tiêu chí của đợt. Tên bài = tên đợt | P0 | API+UI |
| BD-03 | Bài mẫu "Kiến thức và thực hành" | Khối trắc nghiệm chưa có câu, danh sách thiếu có `QUESTION_MISSING` | P1 | API |
| BD-04 | Bài trống | 0 khối, danh sách thiếu có `NO_SECTION` | P1 | API |
| BD-05 | Chép bài của một đợt có tiêu chí khác | Nội dung và file đề giữ nguyên. Câu / mục chấm đo tiêu chí ngoài đợt này thành "chưa chọn tiêu chí" (`QUESTION_INVALID` / `RUBRIC_INVALID`) | P0 | API |
| BD-06 | Danh sách bài chép được của `sale.head` | Có: bài của phòng Sale ở đợt khác; bài phòng khác **đã giao**. Không có: bài nháp phòng khác, bài "Các trưởng phòng", bài mình được giao | P0 | API |
| BD-07 | Đã có bài có khối, gọi tạo bài không kèm `replace` | 409 `PAPER_EXISTS`. Ở UI, "Làm lại từ bài khác" hỏi xác nhận trước | P0 | API+UI |
| BD-08 | Đã có bài, gọi kèm `replace: true` | Bài cũ thành ARCHIVED, bài mới thay vào. Bài cũ 0 khối thì thay luôn, không cần xác nhận | P1 | API |
| BD-09 | `source` sai; `presetCode` sai; `copyFromId` không có, hoặc của tổ chức B | 400 `SOURCE_INVALID`; 400 `PRESET_INVALID`; 404 | P1 | API |
| BD-10 | Bài đã giao, gọi tạo bài mới | 409 `PAPER_LOCKED` | P0 | API |
| BD-11 | Tên bài: rỗng, chỉ dấu cách, 201 ký tự, có xuống dòng. Lời dặn: 4001 ký tự, có ký tự điều khiển | 400, lời nhắn tiếng Việt đúng trường | P1 | API |

### 4.3 Soạn khối (KH)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| KH-01 | Thêm từng loại khối (6 loại) | Tên mặc định theo loại. Cài đặt mặc định: Nộp file = Word + PDF, 3 file; Video thuyết trình = camera, 5 phút, cho tải video lên; trả lời bằng giọng nói = 3 phút. Khối do người chấm có bảng điểm khởi đầu, mỗi mục 10 điểm | P0 | API+UI |
| KH-02 | Thêm khối với `kind` lạ | 400 `SECTION_KIND_INVALID` | P2 | API |
| KH-03 | Cách trả lời không hợp loại khối (VIDEO cho Tự luận, FILE cho Tình huống audio) | 400 `SECTION_SETTINGS_INVALID` | P1 | API |
| KH-04 | Nộp file: không chọn loại nào; loại lạ `ZIP`; số file 0 hoặc 6 | 400 `SECTION_SETTINGS_INVALID`. Số file 1 và 5 lưu được | P1 | API |
| KH-05 | Thời lượng 0 hoặc 31 phút | 400. 1 và 30 phút lưu được | P1 | API |
| KH-06 | Tình huống video đặt nguồn quay SCREEN hoặc BOTH | Lưu thành CAMERA (chỉ Video thuyết trình được quay màn hình) | P2 | API |
| KH-07 | Tên khối 201 ký tự hoặc nhiều dòng; đề 8001 ký tự; ký tự điều khiển | 400. Tên rỗng thì lưu tên mặc định | P1 | API |
| KH-08 | 101 câu; 7 phương án; câu 2001 ký tự; phương án 501 ký tự | 400 | P2 | API |
| KH-09 | Điểm câu / mục chấm: 0; -1; 0,3; 100,25 | 400 "Điểm từ 0,25 đến 100, theo bước 0,25". Các giá trị 0,25 / 1,5 / 100 lưu được; ô nhập ở UI nhận cả dấu phẩy | P1 | API+UI |
| KH-10 | 21 mục chấm; mô tả 2001 ký tự | 400 | P2 | API |
| KH-11 | Gắn câu / mục chấm vào năng lực không phải tiêu chí của đợt | 400 `CRITERION_NOT_IN_CAMPAIGN` | P0 | API |
| KH-12 | Thêm khối thứ 21; khôi phục một khối khi bài đã có 20 | 400 `TOO_MANY_SECTIONS` | P1 | API |
| KH-13 | Đưa khối đầu lên, khối cuối xuống; `toIndex` âm hoặc quá lớn | Không lỗi, thứ tự vẫn liền 0..n-1 | P1 | API |
| KH-14 | Bỏ một khối rồi bấm "Hoàn tác" | Khối về đúng chỗ cũ, câu hỏi và bảng điểm còn nguyên. Khôi phục lần hai không nhân đôi khối | P0 | API+UI |
| KH-15 | Gửi id câu / mục chấm / phương án trùng nhau, hoặc là id của khối hay bài khác | Server cấp id mới; câu của bài khác không bị sửa | P1 | API+DB |
| KH-16 | Tự lưu: gõ đề, đổi điểm, đổi tiêu chí, tải lại trang | Mọi thay đổi còn. Nhãn "Đang lưu…" rồi "Đã lưu". Lưu lỗi thì báo, chữ đang gõ không mất | P0 | UI |
| KH-17 | File đề | Tình huống audio nhận mp3 / m4a / wav / ogg / weba ≤ 50 MB. Tình huống video nhận mp4 / webm / mov ≤ 500 MB. Khối khác nhận file mẫu Word / PDF / Excel / PowerPoint / ảnh. Sai loại → `FILE_TYPE_NOT_ALLOWED`. Khối trắc nghiệm → 400 "Khối trắc nghiệm không có file đính kèm." | P0 | API+UI |
| KH-18 | "Ghi âm tại đây" để làm file đề cho Tình huống audio | Ghi, dừng, nghe lại, rồi lưu làm file đề | P1 | UI |
| KH-19 | Bỏ file đề ở bài A, trong khi bài B đã chép từ A | Bài B vẫn phát được file | P2 | API+UI |

### 4.4 Kiểm bài đủ để giao (KB)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| KB-01 | Bài không có khối | `NO_SECTION`, không giao được | P0 | API |
| KB-02 | Khối do người chấm có đề rỗng, chỉ dấu cách, hoặc chỉ "...." | `PROMPT_MISSING` | P0 | API |
| KB-03 | Tình huống audio / video chưa có file | `MATERIAL_MISSING`, lời nhắn đúng loại | P0 | API |
| KB-04 | Khối trắc nghiệm không có câu | `QUESTION_MISSING` | P0 | API |
| KB-05 | Lần lượt: câu không chữ; 1 phương án; phương án trống; "A" và " a " trùng; 0 hoặc 2 đáp án đúng; không tiêu chí | `QUESTION_INVALID` "Câu n: …", đúng lý do từng trường hợp | P0 | API |
| KB-06 | Xóa hết mục chấm của khối do người chấm | `RUBRIC_MISSING` | P0 | API |
| KB-07 | Mục chấm không tên; mục chấm không tiêu chí | `RUBRIC_INVALID` | P0 | API |
| KB-08 | Một tiêu chí chỉ được đo bởi một khối đã bỏ | `CRITERION_NOT_COVERED`, có tên tiêu chí | P1 | API |
| KB-09 | Danh sách thiếu trên SHR-08 | Xếp theo thứ tự khối; bấm một mục thì cuộn tới và focus đúng khối. Hết thiếu thì hiện "Đủ để giao" | P0 | UI |
| KB-10 | FE và BE cho cùng kết luận | Danh sách thiếu trên trang khớp lỗi `PAPER_INCOMPLETE` khi gọi giao | P1 | API+UI |

### 4.5 Câu hỏi lấy từ khóa học (CH)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| CH-01 | Owner mở "Lấy câu hỏi từ khóa học" | Câu ôn tập của các khóa trong đợt, có đáp án, xếp theo mô-đun | P1 | UI |
| CH-02 | Đối chiếu với DB | Không có câu nào có `is_final_quiz = true` | P0 | API+DB |
| CH-03 | `marketing.head` ở Đ1 (chưa học xong M2-F, M6-F) | Cả hai khóa `locked: true`; response không có câu và không có đáp án | P0 | API |
| CH-04 | Chọn câu vào khối, rồi sửa câu đó | Câu được chép (id mới); câu gốc của khóa không đổi | P1 | API+DB |
| CH-05 | Câu vừa chép chưa có tiêu chí | Bài liệt kê thiếu cho tới khi chọn tiêu chí, hoặc câu được tự gán đúng tiêu chí của lĩnh vực | P2 | UI |

### 4.6 Xem như nhân viên (XT)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| XT-01 | Bấm "Xem như nhân viên" | Các khối hiện như ở EM-18: không đánh dấu đáp án đúng, không có mô tả thang chấm. Chọn, gõ, thử ghi đều không gửi request ghi nào (xem tab Network) | P0 | UI |
| XT-02 | Bấm "Thoát xem thử" | Về trình soạn, bài không đổi | P2 | UI |

### 4.7 Giao bài (GB)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| GB-01 | Danh sách người làm bài của Sale (Đ1) | Đúng bảng ở mục 2.3 | P0 | API+UI |
| GB-02 | Giao cho 2 người, hạn = hạn nộp của đợt | `assignedCount = 2`. Bài khóa (`locked_at` có giá trị), nhiệm vụ thành ASSIGNED. 2 thông báo `POST_ASSESSMENT_ASSIGNED`; nhật ký có `POST_ASSESSMENT_ASSIGNED` | P0 | API+DB |
| GB-03 | Hạn = hôm nay | Được (hết 23:59:59 giờ Việt Nam) | P1 | API |
| GB-04 | Hạn = hôm qua; hạn = hạn nộp của đợt + 1 ngày | 400 `TASK_DUE_OUTSIDE_CAMPAIGN`. Ô chọn ngày ở UI không cho chọn hai ngày này | P0 | API+UI |
| GB-05 | Ngày không có thật (2026-02-30); thiếu ngày; danh sách người rỗng | 400 | P1 | API |
| GB-06 | Danh sách có một người hai lần | Chỉ một bài cho người đó | P2 | API |
| GB-07 | Giao lại cho người đã có bài trong đợt, kèm một người mới | 409 `DUPLICATE_ASSIGNMENT` có tên người trùng. Người mới cũng không được giao (tất cả hoặc không) | P0 | API+DB |
| GB-08 | Kèm Ngọc Ánh (chưa học xong khóa) | 400 `COURSE_NOT_COMPLETED`, không ai được giao | P0 | API |
| GB-09 | Kèm người Marketing; một GUID lạ; một người của tổ chức B | 400 `EMPLOYEE_NOT_IN_DEPARTMENT` | P0 | API |
| GB-10 | Người có tài khoản bị khóa không thời hạn, hoặc INACTIVE | 400 `COURSE_NOT_COMPLETED` ("…tài khoản không đăng nhập được"). Người chỉ bị khóa tạm 15 phút vì nhập sai mật khẩu vẫn giao được | P1 | API |
| GB-11 | Trưởng phòng tự giao cho mình; owner tự giao cho mình ở "Các trưởng phòng" | 400 `SELF_ASSESSMENT` | P0 | API |
| GB-12 | Owner giao "Các trưởng phòng" cho `sale.head` | Được; `sale.head` thấy bài trong EM-17 của mình | P0 | API+UI |
| GB-13 | Giao khi chưa có bài; khi bài còn thiếu | 400 `PAPER_INCOMPLETE`, nêu số mục thiếu và mục đầu tiên. Ở UI nút giao bị khóa | P0 | API+UI |
| GB-14 | Đã qua hạn giao bài của đợt (Đ2, dời bằng SQL) | 409 `ASSIGN_WINDOW_CLOSED`. UI nói chủ doanh nghiệp cần dời hạn | P0 | API+UI |
| GB-15 | "Giao thêm" người khác với hạn khác | Được; bài vẫn khóa; mỗi người giữ hạn của mình | P1 | API+UI |
| GB-16 | Sau khi giao, gọi mọi API sửa bài: sửa tên bài, thêm / sửa / di chuyển / bỏ / khôi phục khối, tải / bỏ file đề, tạo bài mới | 409 `PAPER_LOCKED`. UI chuyển sang chỉ xem | P0 | API+UI |
| GB-17 | Giao khi đợt không còn OPEN | 409 `CAMPAIGN_NOT_OPEN`; nhiệm vụ WAITING thì 404 | P1 | API |
| GB-18 | Trưởng phòng cũ (người soạn bài) thôi làm trưởng phòng; trưởng phòng mới giao chính bài đó cho người cũ | **Ca nghi vấn 5**: hiện server cho giao. Ghi lại kết quả để chốt | P2 | API |
| GB-19 | Nhân viên đã có bài chuyển sang phòng khác giữa đợt (Q11) | Bài cũ giữ nguyên. Trưởng phòng mới giao → `DUPLICATE_ASSIGNMENT`. Trưởng phòng cũ thu hồi (kèm lý do) được | P2 | API |

### 4.8 Mở lại và thu hồi (ML)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| ML-01 | Lý do 9 ký tự; chỉ ký hiệu; 501 ký tự; có ký tự điều khiển | 400, lời nhắn đúng ("ít nhất 10 ký tự", "Ghi lý do bằng chữ"…) | P1 | API |
| ML-02 | Hạn mới ≤ hạn cũ; ở quá khứ; sau hạn chấm của đợt | 400 `REOPEN_INVALID`, nêu cả hai mốc | P0 | API |
| ML-03 | Bài đã quá hạn (SQL), mở lại tới đúng ngày hạn chấm | Nhân viên làm và nộp được. EM-17 ghi đã gia hạn. Có thông báo `_REOPENED`; nhật ký giữ lý do | P0 | API+UI |
| ML-04 | Mở lại lần hai | Hạn mới phải sau hạn đã gia hạn lần trước | P2 | API |
| ML-05 | Mở lại hoặc thu hồi bài đã nộp | 409 `ALREADY_SUBMITTED` | P0 | API |
| ML-06 | Mở lại hoặc thu hồi bài đã thu hồi | 409 `ASSIGNMENT_CANCELLED` | P1 | API |
| ML-07 | Thu hồi kèm lý do | Bài thành CANCELLED. Nhân viên nhận `_ASSIGNMENT_CANCELLED` có lý do. Bài biến khỏi EM-17; mở từ thông báo thì thấy "Đã thu hồi" và lý do. Mọi thao tác làm bài → 409 `ASSIGNMENT_CANCELLED` | P0 | API+UI |
| ML-08 | Thu hồi người cuối cùng, chưa ai nộp | Nhiệm vụ về OPEN, bài mở khóa và sửa được. Giao lại chính người đó được | P0 | API+UI |
| ML-09 | Thu hồi khi đã có người nộp | Bài vẫn khóa | P1 | API |
| ML-10 | Dùng `assignmentId` của nhiệm vụ khác | 404 | P1 | API |

### 4.9 Nhân viên: danh sách, bắt đầu, bản nháp (NV)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| NV-01 | Menu "Bài đánh giá" | Có với nhân viên và trưởng phòng | P1 | UI |
| NV-02 | Thứ tự trong EM-17 | Cần làm (hạn gần trước), rồi bài quá hạn, rồi Đã nộp (nộp gần nhất trước). Không có bài đã thu hồi | P1 | API+UI |
| NV-03 | EM-17 khi chưa có bài | Lời nhắn trống đúng | P2 | UI |
| NV-04 | Dải bài cần làm ở EM-01 | Hiện khi còn bài chưa nộp, ẩn khi không còn. Ở tổ chức C trang không lỗi | P1 | UI |
| NV-05 | EM-18 trước khi bấm "Bắt đầu làm" | Trang giới thiệu: số khối, thiết bị cần (chỉ khi bài có ghi âm hoặc quay), hạn, người giao. Response không có đề (`sections` rỗng) | P0 | API+UI |
| NV-06 | Bấm "Bắt đầu làm"; gọi start lần hai | Bài thành IN_PROGRESS, có `started_at`. Lần hai không đổi `started_at` | P0 | API+DB |
| NV-07 | Tải file, ghi, nộp qua API khi chưa bắt đầu | 409 `NOT_STARTED` | P1 | API |
| NV-08 | Mở bài của người khác, cùng tổ chức và khác tổ chức | 404 | P0 | API |
| NV-09 | Soát JSON của EM-18 sau khi bắt đầu và sau khi nộp | Không có đáp án (`isCorrect` null), mô tả thang chấm rỗng, không có điểm máy chấm | P0 | API |
| NV-10 | Gõ tự luận, chọn trắc nghiệm, rồi tải lại trang / đóng và mở lại trình duyệt | Khôi phục kèm ghi chú. Khóa localStorage `dt-assessment-draft:{v}:{user}:{assignment}` | P0 | UI |
| NV-11 | Người khác đăng nhập trên cùng máy | Không thấy nháp của người trước | P1 | UI |
| NV-12 | Sửa nháp trong localStorage thành chuỗi hỏng | Bỏ qua nháp, trang không lỗi | P2 | UI |
| NV-13 | Rời trang khi đang làm (chuyển trang trong app, đóng tab) | Hỏi xác nhận trước khi rời | P1 | UI |
| NV-14 | Tự luận 20 000 ký tự; 20 001 ký tự; emoji, xuống dòng, tiếng Việt | 20 000 nộp được, 20 001 → 400. Chữ giữ nguyên khi xem lại | P1 | API+UI |
| NV-15 | Bài quá hạn khi trang đang mở; bấm bắt đầu khi đã quá hạn | Không nộp được, nhắc "Nhờ người giao bài gia hạn". Start → 409 `SUBMISSION_CLOSED` | P0 | API+UI |

### 4.10 Nộp file (FI)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| FI-01 | Tải từng loại được phép vào khối nhận loại đó, kể cả `.PDF` viết hoa | Lưu ngay, hiện tên và cỡ file | P0 | API+UI |
| FI-02 | Loại không được chọn cho khối (`.xlsx` khi khối chỉ nhận Word, PDF) | 400 `FILE_TYPE_NOT_ALLOWED`, nêu các loại được nhận | P0 | API+UI |
| FI-03 | `.exe` đổi thành `.pdf`; `.txt` đổi thành `.docx`; file 0 byte | 400 `FILE_CONTENT_MISMATCH` | P0 | API |
| FI-04 | File `.zip` bất kỳ đổi thành `.docx` | **Ca nghi vấn 3**: hiện được nhận. Ghi lại kết quả để chốt | P2 | API |
| FI-05 | PDF đúng 50 MB; 50 MB + 1 byte | Nhận; 400 `FILE_TOO_LARGE` | P1 | API |
| FI-06 | Tải file thứ 4 khi khối nhận tối đa 3 | 400 `TOO_MANY_FILES`. Bỏ một file thì tải tiếp được | P0 | API+UI |
| FI-07 | Tên `..\..\a.pdf`; tên có ký tự điều khiển; tên tiếng Việt; tên 220 ký tự | Lưu thành `a.pdf`; ký tự điều khiển bị bỏ; tiếng Việt giữ nguyên; tên cắt còn 180 ký tự cộng đuôi | P1 | API |
| FI-08 | Bỏ một file rồi tải lại trang | File không còn trong bài làm | P1 | UI |
| FI-09 | Video thuyết trình cho tải lên: tải mp4 / webm / mov ≤ 500 MB. Khối không cho tải lên | Nhận và thay bản trước. Khối không cho: 400 `UPLOAD_NOT_ALLOWED`, UI không có nút tải | P1 | API+UI |
| FI-10 | Tải file vào khối tự luận hoặc trắc nghiệm | 400 `UPLOAD_NOT_ALLOWED` | P2 | API |
| FI-11 | "Hủy tải" giữa chừng | Không để lại file dở trong bài làm | P2 | UI |

### 4.11 Ghi hình, ghi âm (GH)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| GH-01 | Video thuyết trình, nguồn camera: quay 30 giây rồi dừng | Các mẩu được tải lên trong lúc quay; xem lại được; đồng hồ "x / 5:00" | P0 | UI |
| GH-02 | Nguồn màn hình; nguồn cả hai | Trình duyệt xin quyền chia sẻ màn hình (và camera). Hai luồng thuộc cùng một lần quay | P0 | UI |
| GH-03 | Quay lại | Bản cũ còn tới khi bản mới tải đủ. "Giữ bản cũ" bỏ lần quay mới. Bản được tính là lần quay đủ gần nhất | P0 | UI+DB |
| GH-04 | Khối đặt tối đa 1 phút, quay quá 1 phút | Tự dừng ở 1:00 | P1 | UI |
| GH-05 | Từ chối quyền camera / micro | Hướng dẫn "Hãy bấm Cho phép…", trang không treo | P1 | UI |
| GH-06 | Dừng chia sẻ màn hình từ thanh của trình duyệt khi đang quay | Dừng ghi; giữ phần đã quay, hoặc báo rõ cần quay lại | P1 | UI |
| GH-07 | Mất mạng 20 giây khi đang quay (DevTools → Offline) | Hiện "Mạng chập chờn, vẫn đang ghi". Có mạng lại thì gửi bù, bản ghi đủ và xem được | P0 | UI |
| GH-08 | Đóng tab khi đang quay, rồi vào lại | Lần quay dở không được tính; quay mới được; khi nộp, lần quay dở bị bỏ | P1 | UI+DB |
| GH-09 | Tình huống audio trả lời bằng giọng nói; tình huống video trả lời bằng camera | Đúng nguồn; nghe, xem lại được | P0 | UI |
| GH-10 | API: gửi CAMERA cho khối chỉ quay màn hình; thiếu SCREEN khi khối quay cả hai | 400 `RECORDING_TRACKS_INVALID` | P1 | API |
| GH-11 | API: `contentType` là `video/x-matroska`; chuỗi dài 101 ký tự | 400 `RECORDING_TYPE_INVALID` | P1 | API |
| GH-12 | API: ghi cho khối trả lời bằng chữ | 400 `RECORDING_NOT_ALLOWED` | P2 | API |
| GH-13 | API mẩu: nhảy số thứ tự; gửi lại mẩu đã gửi; mẩu rỗng; mẩu > 16 MB | 400 `CHUNK_OUT_OF_ORDER`; mẩu trùng chỉ giữ một lần; 400 `CHUNK_EMPTY`; 400 `CHUNK_TOO_LARGE` hoặc 413 | P1 | API |
| GH-14 | API kết thúc: chưa có mẩu nào; `chunkCount` khác số đã gửi; gửi thêm mẩu sau khi kết thúc | 400 `RECORDING_EMPTY`; 409 `RECORDING_NOT_FINISHED`; 409 `RECORDING_CLOSED` | P1 | API |
| GH-15 | `durationMs` lớn hơn tối đa + 20 giây | 400 `RECORDING_TOO_LONG` | P1 | API |
| GH-16 | Bản ghi dài 3 phút nhưng khai `durationMs` = 60 000 cho khối tối đa 1 phút | **Ca nghi vấn 2**: hiện được nhận. Ghi lại kết quả để chốt | P2 | API |
| GH-17 | Tổng các mẩu vượt 500 MB (video) hoặc 50 MB (audio) | 400 `FILE_TOO_LARGE` | P2 | API |
| GH-18 | Firefox (`audio/ogg`, `video/webm`); Safari (`video/mp4`) | Ghi được, phát lại được, server nhận định dạng | P1 | UI |

### 4.12 Nộp bài (NB)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| NB-01 | Nộp khi thiếu từng loại trả lời | `ANSWER_MISSING` (trắc nghiệm "còn N câu chưa chọn"; tự luận "chưa viết câu trả lời"), `FILE_REQUIRED`, `RECORDING_REQUIRED`. Lời nhắn liệt kê mọi khối thiếu. Trang liệt kê và dẫn tới từng khối | P0 | API+UI |
| NB-02 | Sửa request: chọn phương án không thuộc câu | Câu đó được tính là chưa chọn | P1 | API |
| NB-03 | Nộp đủ | Bài thành SUBMITTED, toast "Đã nộp bài.". Nháp trên máy bị xóa; lần quay dở bị bỏ. Người phụ trách nhận `_SUBMITTED`. Thẻ ở OW-51 / MG-15 tăng "x/y đã nộp" | P0 | API+UI+DB |
| NB-04 | Điểm máy chấm: 3 câu 1 / 2 / 0,5 điểm, trả lời đúng câu 1 và câu 3 | `auto_points` = 1,5; khớp với SHR-09 | P0 | API+DB |
| NB-05 | Nộp lần hai; bấm "Nộp bài" hai lần thật nhanh | 409 `ALREADY_SUBMITTED`; trong DB chỉ có một bài nộp | P0 | API+UI |
| NB-06 | Sau khi nộp: tải file, bỏ file, ghi | 409 `ALREADY_SUBMITTED`. Trang chỉ đọc, hiện bài đã nộp | P0 | API+UI |
| NB-07 | Nộp khi đã quá hạn (SQL) | 409 `SUBMISSION_CLOSED` | P0 | API |
| NB-08 | Nộp khi đợt đã bị hủy | 409 `ASSIGNMENT_CANCELLED` | P1 | API |
| NB-09 | Trả lời cho khối không có trong bài; hai trả lời cho một khối; gửi chữ cho khối nộp file | Bỏ qua; lấy trả lời sau; bỏ qua | P2 | API |
| NB-10 | Nhân viên xem lại bài đã nộp | Thấy chữ, lựa chọn, file của mình. Không thấy đúng / sai, không thấy điểm | P0 | UI |

### 4.13 Xem bài nộp và link file (XN)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| XN-01 | Trưởng phòng mở một bài nộp | Chữ từng khối; trắc nghiệm đúng / sai từng câu kèm điểm máy chấm; file tải về được; audio, video phát và tua được; bảng điểm có mô tả; dòng "Chấm điểm sẽ mở trong bản cập nhật tới." | P0 | UI |
| XN-02 | Bấm "Người trước" / "Người sau" | Chỉ đi qua những người đã nộp | P1 | UI |
| XN-03 | Mở bài của người chưa nộp | 409 `NOT_SUBMITTED`; trang báo chưa nộp | P1 | API+UI |
| XN-04 | Trưởng phòng khác mở; nhân viên mở | 404; 403 | P0 | API |
| XN-05 | Owner mở bài nộp của nhiệm vụ Sale khi chưa làm thay | **Ca nghi vấn 4**: hiện xem được. Ghi lại kết quả để chốt | P2 | API |
| XN-06 | Link file hợp lệ | 200, không cần token. PDF, ảnh, audio, video mở trong trình duyệt; Word, Excel tải về. Có header `X-Content-Type-Options: nosniff`. Request có `Range` → 206 | P0 | API |
| XN-07 | Sửa `sig`; sửa `exp`; ghép `sig` của file khác; link đã hết hạn | 403 | P0 | API |
| XN-08 | Gửi link cho người khác mở | Mở được tới khi hết hạn (đúng thiết kế, chỉ ghi nhận) | P2 | API |

### 4.14 Thông báo và nhắc hạn (TB)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| TB-01 | `_ASSIGNED` | Mỗi người được giao nhận một thông báo; bấm vào mở EM-18 | P0 | UI |
| TB-02 | `_SUBMITTED` | Gửi tới người phụ trách nhiệm vụ: trưởng phòng; owner khi làm thay hoặc với "Các trưởng phòng". Không gửi tới nhân viên | P0 | API+UI |
| TB-03 | `_REOPENED`, `_ASSIGNMENT_CANCELLED` | Tới đúng nhân viên, có hạn mới hoặc lý do | P0 | UI |
| TB-04 | `_DUE_SOON` cho nhân viên: bài còn 1 ngày tới hạn, giao từ 5 ngày trước, chưa nộp (SQL, khởi động lại backend, chờ khoảng 1 phút) | Một thông báo. Khởi động lại lần nữa không gửi thêm | P1 | DB+UI |
| TB-05 | Không nhắc khi: bài được giao trong 2 ngày cuối; bài đã nộp; bài đã thu hồi | Không có `_DUE_SOON` | P1 | DB |
| TB-06 | Gia hạn sang ngày mới, rồi tới gần hạn mới | Nhắc lại đúng một lần cho hạn mới | P2 | DB |
| TB-07 | `_DUE_SOON` cho người phụ trách: nhiệm vụ OPEN có người đủ điều kiện, hạn giao bài còn ≤ 2 ngày | Nhắc. Nhiệm vụ không ai đủ điều kiện thì không nhắc | P1 | DB |
| TB-08 | Nhiệm vụ đã giao cho một phần người, hạn giao bài còn ≤ 2 ngày | **Ca nghi vấn 6**: hiện không nhắc. Ghi lại kết quả để chốt | P2 | DB |
| TB-09 | Chuông thông báo | Số chưa đọc cập nhật ngay, không cần tải lại (SignalR) | P2 | UI |

### 4.15 Liên quan G1 (G1)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| G1-01 | Hủy Đ3 khi có bài chưa nộp và bài đã nộp | Bài chưa nộp thành CANCELLED với lý do của đợt, nhân viên được báo. Bài đã nộp giữ SUBMITTED. Sửa bài → `CAMPAIGN_NOT_OPEN` | P0 | API+UI |
| G1-02 | Owner bấm "Tôi làm thay" nhiệm vụ Sale đã giao bài | Owner thấy người làm bài; mở lại, thu hồi, xem bài nộp được. Trưởng phòng nhận `TASK_WITHDRAWN`, mở nhiệm vụ → 404. `_SUBMITTED` từ đó gửi tới owner | P0 | API+UI |
| G1-03 | Owner trả nhiệm vụ lại cho trưởng phòng | Trưởng phòng làm tiếp với bài và những người đã giao | P1 | UI |
| G1-04 | Đặt trưởng phòng mới cho Sale khi đang có bài | Trưởng phòng mới thấy bài, người làm, bài nộp; trưởng phòng cũ mất quyền | P1 | API+UI |
| G1-05 | Bỏ phòng có nhiệm vụ đã giao khỏi đợt | 409 `DEPARTMENT_IN_USE` | P2 | API |
| G1-06 | Lưu trữ phòng có nhiệm vụ đang chạy | 409 `DEPARTMENT_IN_ASSESSMENT` | P2 | API |

### 4.16 Thao tác cùng lúc (DT)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| DT-01 | Tab A đang sửa khối, tab B giao bài | Lần lưu tiếp theo ở A → 409 `PAPER_LOCKED`; UI báo và chuyển chỉ xem | P0 | UI |
| DT-02 | Hai tab cùng sửa một khối | **Ca nghi vấn 1**: hiện tab lưu sau ghi đè mà không báo. Ghi lại kết quả để chốt | P1 | UI |
| DT-03 | Bấm "Giao bài" hai lần thật nhanh; hai tab cùng giao một người | Mỗi người một bài; lần sau nhận `DUPLICATE_ASSIGNMENT` | P0 | UI+DB |
| DT-04 | Nhân viên nộp đúng lúc trưởng phòng thu hồi | Chỉ một kết quả: hoặc đã nộp, hoặc đã thu hồi | P1 | API |
| DT-05 | Nhân viên mở hai tab, gõ hai nội dung khác nhau | Nháp của tab ghi sau thắng; chỉ nộp được một lần | P2 | UI |
| DT-06 | Bắt đầu quay cùng một khối ở hai tab | **Ca nghi vấn 7**: lần quay ở tab đầu bị bỏ, tab đầu nhận `RECORDING_CLOSED`. Xem UI có báo rõ không | P2 | UI |
| DT-07 | Bấm tạo bài mới ở hai tab cùng lúc | Chỉ còn một bài đang dùng | P2 | API |

### 4.17 Bảo mật và dữ liệu xấu (BM)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| BM-01 | Thay mọi id trong URL và body bằng id của tổ chức B (`taskId`, `sectionId`, `assignmentId`, `fileId`, `copyFromId`) | 404, không lộ tên hay nội dung | P0 | API |
| BM-02 | `<img src=x onerror=alert(1)>` và `<script>` trong tên bài, đề, câu hỏi, phương án, mục chấm, câu trả lời, tên file | Hiện nguyên văn ở trình soạn, xem thử, EM-18, SHR-09; không chạy script | P0 | UI |
| BM-03 | Ký tự điều khiển (U+0000, U+0007) trong mọi ô chữ | 400 | P2 | API |
| BM-04 | Multipart lớn hơn 520 MB | 413 | P2 | API |
| BM-05 | Access token hết hạn giữa lúc đang quay | Token được làm mới, các mẩu sau vẫn gửi được | P2 | UI |

### 4.18 Hồi quy và migration (HQ)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| HQ-01 | Chạy migration `AddPostAssessmentPapers` trên bản sao DB dev | Chạy xong. `kind`: đề có `track = general` → COURSE_FINAL, còn lại → PRACTICAL. `task_assignments` cũ giữ trạng thái. Các CHECK của v3.18 có mặt | P0 | DB |
| HQ-02 | Mở URL cũ MG-08..MG-12 | Chuyển sang MG-15 / OW-48; không có trong Ctrl+K | P1 | UI |
| HQ-03 | Gọi API cũ `/tasks`, `/me/tasks`, `/review-queue`, `/submissions` | 404 | P1 | API |
| HQ-04 | Bài thi cuối khóa (Pulse) | Bắt đầu, nộp, mentor chấm vẫn chạy. Xuất bản một phiên bản khóa học thì đề mới có `kind = COURSE_FINAL` | P0 | UI+DB |
| HQ-05 | Sau khi nhân viên nộp bài đánh giá sau học | Thành tích, kết quả học, Tổng quan của owner, báo cáo và trợ lý AI ("tôi có nhiệm vụ nào") không tính bài này | P1 | UI |
| HQ-06 | Trang khóa học của nhân viên | Không hiện bài đánh giá sau học | P2 | UI |
| HQ-07 | Luồng G1: tạo, mở, hủy, lưu trữ đợt; "Tôi làm thay"; "Cần xử lý" | Vẫn như PR G1 | P1 | UI |

### 4.19 Giao diện (GD)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| GD-01 | SHR-08 ở 1440 / 768 / 390 / 320 px, sáng và tối | Không tràn ngang; nút đủ lớn để bấm; chữ dài xuống dòng; màu đọc được ở giao diện tối | P0 | UI |
| GD-02 | Thanh 4 bước của MG-17 / OW-52 | Bước hiện tại đúng; điện thoại chỉ giữ nhãn của bước hiện tại | P1 | UI |
| GD-03 | Bước giao bài | Chọn người dễ dùng; ô ngày chỉ cho từ hôm nay tới hạn nộp của đợt | P1 | UI |
| GD-04 | EM-17, EM-18 trên điện thoại | Khu ghi hình, danh sách file, lý do chưa nộp được đều nhìn thấy; thanh chia sẻ màn hình không che nút | P0 | UI |
| GD-05 | SHR-09 trên điện thoại | Trình phát vừa màn hình; file tải về được | P1 | UI |
| GD-06 | Chỉ dùng bàn phím | Làm được mọi thao tác bằng Tab / Enter / Space; thấy rõ ô đang focus; hộp thoại giữ focus, Esc đóng | P1 | UI |
| GD-07 | Mọi thao tác bị server từ chối | Hiện lời nhắn tiếng Việt của server, không phải "Request failed…" | P0 | UI |
| GD-08 | Trạng thái đang tải, trống, lỗi | Có nút "Thử lại" khi lỗi | P2 | UI |
| GD-09 | Bật giảm chuyển động của hệ điều hành | Không có hiệu ứng thừa | P2 | UI |

### 4.20 Chế độ mock (MK)

| ID | Ca | Mong đợi | Mức | Cách |
|---|---|---|---|---|
| MK-01 | `VITE_USE_MOCK=true`: soạn từ bài mẫu → giao → nhân viên làm và nộp → xem bài nộp | Chạy hết luồng. Các mã lỗi chính (`PAPER_LOCKED`, `DUPLICATE_ASSIGNMENT`, `ALREADY_SUBMITTED`) giống server thật | P1 | UI |

**Tổng:** 193 ca — 83 P0, 72 P1, 38 P2.

---

## 5. Test tự động

### 5.1 Chạy lại

```powershell
# Backend: cần PostgreSQL riêng cho test, tên DB kết thúc bằng _test; trên Windows có WSL dùng 127.0.0.1
cd backend
$env:DIGITALENT_TEST_POSTGRES_CONNECTION = "Host=127.0.0.1;Port=5432;Database=digitalent_test;Username=...;Password=..."
dotnet build
dotnet test --filter "FullyQualifiedName~PostAssessment"   # spec ghi 62/62
dotnet test                                                 # spec ghi 1301 đạt, 1 bỏ qua

# Frontend: chạy trong PowerShell, đường dẫn ổ E: viết hoa (Git Bash làm mọi suite lỗi)
Set-Location 'E:\CHUYEN_NGANH_9\WorkSpace\digitalent-ai\frontend'
npx tsc -b
npm run lint
npx vitest run src/features/post-assessment src/services/mock/server/__tests__/assessment-papers-api.test.ts
npx vitest run                                              # spec ghi 238 file / 1727 test
npx vite build --outDir <thư mục tạm> --emptyOutDir
```

### 5.2 Đã có

| Bộ test | Phủ các nhóm |
|---|---|
| `PostAssessmentPaperTests` (InMemory) | BD-02, BD-05, KH (khối từ chối giá trị sai, di chuyển, bỏ, khôi phục), KB, GB (người, ngày, khóa bài), ML-08, NV-05, NV-09, FI (loại, số file), GH-03, NB-01, NB-04, G1-01, TB-04, TB-05, XN-07 |
| `PostAssessmentPaperPersistenceTests` (PostgreSQL) | DT-03, DT-04, DT-07, GB-16 khi đang giao, gửi trùng mẩu ghi, CHECK và unique của bảng bài |
| `paper-lib.test.ts` | Quy tắc bài phía FE (điểm, câu lỗi, loại file, hạn, nháp) |
| `assessment-papers-api.test.ts` | Mã lỗi của mock server |
| `paper-pages.test.tsx` | Soạn từ mẫu, xem thử, giao, bài thiếu, nhân viên tải file và nộp, giữ nháp, bài bị thu hồi |

### 5.3 Nên thêm

Các ca P0 dưới đây chưa có test tự động:

| Ca | Test nên thêm |
|---|---|
| CH-02, CH-03 | Câu hỏi từ khóa: không lấy câu thi cuối khóa; trưởng phòng chưa học xong khóa không nhận được câu và đáp án |
| BD-06 | Phạm vi danh sách bài chép được của trưởng phòng |
| HQ-01 | Backfill `kind` của migration trên PostgreSQL |
| HQ-05 | Thành tích, kết quả học, tổng quan, trợ lý AI bỏ qua bài có `manager_task_id` |

---

## 6. Thứ tự chạy

1. **Build và test tự động** (mục 5.1). Có test đỏ thì dừng, sửa trước.
2. **Chuẩn bị:** DB mới, tổ chức B và C, các đợt Đ1–Đ3, file mẫu.
3. **API**, theo thứ tự PQ → BD → KH → KB → CH → GB → ML → NV → FI → GH (phần API) → NB → XN → TB → G1 → DT → BM. Ca cần dời ngày dùng Đ2.
4. **Trình duyệt, luồng chính từ đầu đến cuối**, ở 1440 px sáng:
   1. owner mở Đ1;
   2. `sale.head` soạn từ bài mẫu "Thuyết trình bằng video", thêm khối Tình huống audio, xem như nhân viên, giao cho Hoàng Nam và Thu Trang;
   3. Hoàng Nam quay video, tải PDF, nộp;
   4. bài của Thu Trang để quá hạn (SQL), mở lại, Thu Trang nộp;
   5. `sale.head` xem hai bài nộp.

   Sau đó chạy các ca UI còn lại, rồi lặp luồng chính ở 390 px tối, 768 px, 320 px.
5. **Hồi quy và mock:** HQ, MK.
6. **Sửa lỗi, chạy lại:** chạy lại mọi ca lỗi và toàn bộ ca P0.

---

## 7. Ghi kết quả

- Mỗi ca ghi: kết quả thực tế, Pass / Fail, bằng chứng (JSON response hoặc ảnh chụp), ngày chạy. Cách trình bày theo `docs/testing/README.md`.
- Lỗi đặt mã `G2-Dnn`, kèm:
  - mức độ: Cao (chặn luồng, lộ dữ liệu, sai điểm) / Trung bình / Thấp;
  - các bước tái hiện, kết quả mong đợi, kết quả thực tế.
- Với mỗi ca nghi vấn ở mục 3: ghi hiện trạng và quyết định (sửa, hoặc chấp nhận và ghi vào spec §20.6).

---

## 8. Tiêu chí đạt

- `dotnet build`, `dotnet test`, `tsc -b`, `vitest`, `lint` đều xanh.
- 100% ca P0 đạt; ca P1 đạt từ 95% trở lên, không còn lỗi mức Cao đang mở.
- Cả 7 ca nghi vấn ở mục 3 đã có quyết định.
- Kiểm tra bằng Playwright cho SHR-08, SHR-09, MG-17, OW-52, EM-17, EM-18, ở desktop và điện thoại, giao diện sáng và tối (yêu cầu của spec §17).
