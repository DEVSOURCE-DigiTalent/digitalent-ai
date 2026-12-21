# Kế hoạch redesign luồng "Đánh giá sau học" (owner · trưởng phòng · nhân viên)

- Ngày: 2026-12-19
- Nhánh: `feature/DT-post-assessment-redesign` (tách từ `feature/DT-post-learning-assessment-g2`)
- Phạm vi code: `frontend/src/features/post-assessment/`. Riêng v3.21 (mục 11) có đổi API và schema: đợt không còn chọn khóa học.
- Quy trình bắt buộc: `.agents/FRONTEND_DESIGN_ORCHESTRATOR.md` (chế độ **Operate** cho owner và trưởng phòng, **Operate + Read** cho trang làm bài của nhân viên), `impeccable/reference/operate.md`, `design-taste-frontend/references/app-screens.md`, `motion-design`, `anti-ai-writing`.

---

## 1. Phạm vi

| Role | Màn hình | File hiện tại |
| --- | --- | --- |
| Owner | OW-48 Danh sách đợt | `pages/CampaignListPage.tsx` |
| Owner | OW-49 / OW-50 Tạo, sửa đợt (4 bước) | `pages/CampaignFormPage.tsx`, `components/ScopeStep.tsx`, `ScheduleStep.tsx`, `ReviewStep.tsx` |
| Owner | OW-51 Chi tiết đợt (Tiến độ / Báo cáo) | `pages/CampaignDetailPage.tsx` |
| Owner + trưởng phòng | OW-52 = MG-17 Nhiệm vụ đánh giá | `pages/AssessmentTaskPage.tsx`, `components/TaskAssign.tsx`, `TaskResults.tsx` |
| Owner + trưởng phòng | SHR-08 Soạn bài, SHR-09 Chấm bài | `pages/PaperBuilderPage.tsx`, `pages/GradingPage.tsx` |
| Trưởng phòng | MG-15 Nhiệm vụ của tôi + Bài cần chấm | `pages/ManagerTasksPage.tsx`, `components/GradingQueueList.tsx` |
| Nhân viên | EM-17 Bài đánh giá, EM-18 Làm bài, dải trên EM-01 | `pages/MyAssessmentsPage.tsx`, `pages/MyAssessmentPage.tsx`, `components/MyAssessmentStrip.tsx` |

**Ngoài phạm vi:** bàn hỗ trợ R&D / mentor (RD-02, MT-08, MT-10), PA-20, nội dung biểu đồ của tab Báo cáo (chỉ đổi khung bao quanh cho đồng bộ), bản in PDF.

**Giữ nguyên:** mọi quy tắc nghiệp vụ trong `lib/post-assessment.ts`, `lib/paper.ts`, `lib/grading.ts`, `lib/report.ts`; mọi endpoint, mã lỗi, nhãn mà test đang dựa vào (đổi nhãn nào thì sửa test cùng lúc).

## 2. Hiện trạng

### 2.1 Cách chụp

Chạy bản mock (`frontend-mock`, cổng 5174) và đi hết luồng bằng Playwright, ngày 19/12/2026:

1. Owner tạo đợt "Áp dụng AI vào công việc quý 4" (6 khóa Cơ bản, 5 bộ phận), rồi mở đợt.
2. Owner soạn bài cho nhiệm vụ "Các trưởng phòng".
3. Trưởng phòng Kinh doanh soạn bài từ mẫu "Kiến thức và thực hành", rồi giao cho 3 người.
4. Nhân viên làm bài và nộp.
5. Trưởng phòng chấm Đạt và xem tab Báo cáo.

Kích thước đã chụp: 1440 × 900 cho cả ba role, 768 (owner, nền tối), 390 (nhân viên). Ảnh nằm ở `docs/ui-redesign/post-assessment/before/`.

Dữ liệu mock không có sẵn người học xong khóa Cơ bản nên đã thêm 9 lượt học xong vào `localStorage`. Trình duyệt tự động chặn chọn tệp, nên tệp bài làm được gắn thẳng vào dữ liệu mock. Vì vậy trạng thái đang tải tệp và đang ghi hình chưa xem được (xem 2.4).

### 2.2 Thấy trên màn hình

**Chung cho cả luồng**

- **Bốn hình khác nhau cho cùng một tiến trình**, đúng như đoán từ code:
  - OW-48: 4 chấm trong hộp teal.
  - OW-51: thẻ timeline mảnh.
  - OW-52 / MG-17: 4 bước trên dòng tiêu đề, và lặp lại thẻ timeline thêm một lần ở gần cuối trang.
  - Nhân viên: chỉ có pill "Còn 21 ngày".
- **Ngày hiện theo hai kiểu trên cùng một màn.** Ô chọn ngày dùng locale của trình duyệt (`mm/dd/yyyy`, "01/09/2027"), còn chữ bên cạnh ghi "Hạn nộp 09/01/2027". Trên MG-17, ô "Hạn nộp" hiện 01/09/2027 ngay dưới dòng "Nhân viên nộp trước 09/01/2027", nên dễ đọc nhầm ngày 9 tháng 1 thành ngày 1 tháng 9.
- **Nút nổi che nội dung góc phải dưới.** Hai nút nổi là nút trợ lý và (ở vỏ trưởng phòng) viên "Nhiệm vụ tân thủ 0/4". Chúng che:
  - số "5/5" cạnh "Bỏ chọn tất cả" ở bước 2 của wizard;
  - nút "Tôi làm thay" của một thẻ bộ phận ở 768 px;
  - vùng nút "Giao cho N người" khi cuộn.
- **Nền tối của owner:** thanh trên cùng vẫn sáng, nút "Hướng dẫn" gần như mất chữ. Lỗi này thuộc vỏ chung, ngoài phạm vi, chỉ ghi lại. Các thẻ của luồng này đọc được trên nền tối.
- Không có lỗi console nào từ ứng dụng. Mọi lỗi đã thấy đều đến từ tiện ích Grammarly của trình duyệt.

**OW-48 Danh sách đợt**

- Có một đợt thì thẻ chỉ chiếm nửa trái, nửa phải trống.
- Có hai chip cùng số đếm ("Tất cả 1", "Đang chạy 1").
- Dòng lĩnh vực dài bị cắt "…".
- Khi trống, câu giải thích dài 3 dòng.

**OW-49 / OW-50 Wizard**

- Thanh bước dùng mũi tên dài. Bước 3 đã có dấu ✓ trước khi người dùng mở tới, vì lịch mặc định đã hợp lệ.
- Lưới khóa học theo lĩnh vực × mức dễ đọc. Ở 768 px, tên khóa bị cắt 2 dòng "…".
- 5 bộ phận xếp 4 + 1, ô "Nhân sự" lẻ một mình ở hàng dưới.
- Bước Xem lại đã gọn. Hộp thoại "Mở đợt?" liệt kê 4 bộ phận không có ai để đánh giá, đúng và hữu ích.

**OW-51 Chi tiết đợt**

- 5 thẻ bộ phận cùng mang pill cam "Chưa giao bài", dù còn 7 ngày. Thẻ nào cũng trông như đang có vấn đề.
- Nút "Tôi làm thay" có trên mọi thẻ có trưởng phòng đang làm đúng hạn. Màn bị rối và dễ bấm nhầm.
- Thẻ Kinh doanh ghi "3 người đủ điều kiện · 1/3 đã nộp" nhưng không cho biết là ai.
- "Đã giao bài 1/6" tính cả 4 nhiệm vụ không có ai đủ điều kiện. Thanh tiến độ vì vậy không bao giờ đầy.

**OW-52 / MG-17 Nhiệm vụ**

- Thứ tự từ trên xuống:
  1. "Không giao bài" (nút bỏ qua, đứng trên cùng);
  2. Bài đánh giá;
  3. Giao bài (mỗi người một hàng checkbox kéo hết chiều ngang);
  4. Nhờ hỗ trợ;
  5. Các mốc;
  6. Phạm vi.

  Sau khi giao, khối Giao bài nhường chỗ cho "Theo dõi": vẫn là danh sách những người đó, viết lại một lần nữa.
- **Thanh bước báo sai.** Sau khi chấm 1/3 bài, bước "Theo dõi" đã có dấu ✓ và bước "Chấm & công bố" đang sáng, trong khi 2 người vẫn còn trong hạn nộp.
- Trên mọi dòng "Chưa làm" đều có nút "Gia hạn" và một icon ↺ (thu hồi) không có chữ.
- Khối kết quả có ba số (Đã nộp 1/3, Đã chấm xong 1/1, Còn trong hạn nộp 2). Lý do chưa công bố được ghi rõ, nhưng nằm cách danh sách người một khoảng.

**SHR-08 Soạn bài**

- Màn bắt đầu có 5 thẻ mẫu xếp 4 + 1, nút "Bài trống" ở góc phải.
- Trình soạn hai cột: danh sách khối bên trái, khối đang sửa bên phải. Trạng thái lưu "✓ Đã lưu" và cảnh báo dòng mẫu "(Viết …)" đều chạy đúng.
- Nút chính đổi chữ theo trạng thái: "Xong" khi bài chưa đủ, "Xong, giao bài" khi đã đủ. Người dùng không biết vì sao chữ đổi.
- "Lấy câu hỏi từ khóa học" mở hộp thoại, liệt kê đủ 6 khóa kèm "(chưa học xong)", rồi báo khóa. Trưởng phòng chưa học xong khóa nào chỉ thấy điều này sau khi đã bấm.
- "Xem như nhân viên" hiện bài trong vỏ owner (có sidebar), không giống trang toàn màn hình màu indigo mà nhân viên thật sự thấy.

**SHR-09 Chấm bài**

- Bố cục hai cột rõ ràng.
- Phần đầu có hai dòng thông tin, lặp bộ phận ("Kinh doanh (CRM) · Kinh doanh").
- Bài chỉ có tệp và trắc nghiệm thì không có khung AI. Cột phải chỉ còn "Trắc nghiệm đúng 1/1 câu" và phần kết luận, khá trống.
- Chấm xong, nút đổi thành "Đã chấm xong" trông như bị vô hiệu.

**MG-15 Bàn việc trưởng phòng**

- Tab Nhiệm vụ có một thẻ, dòng meta liệt kê đủ 6 lĩnh vực.
- Tab Bài cần chấm:
  - chip "Cần làm" đang chọn nhưng không có số, chip "Cần chấm 1" thì có, hai chữ gần nghĩa nhau;
  - mỗi hàng lặp "Kinh doanh · Kinh doanh" và lặp tên đợt hai lần.

**Báo cáo**

- Ô chọn "Bộ phận" hiện ra với đúng một lựa chọn "Tất cả" trong vỏ trưởng phòng. Quy tắc là chỉ hiện khi có từ hai lựa chọn.

**EM-17 / EM-18 Nhân viên**

- EM-01 không chạy được trên mock (thiếu `GET /me/pulse/overview`), nên dải bài đánh giá ở EM-01 chưa xem được.
- EM-17:
  - mỗi bài là một hàng phẳng;
  - icon loại phần không có chữ;
  - nhãn nhóm "CẦN LÀM · 1" viết hoa giãn chữ;
  - khung chờ tải vẽ 3 thẻ số + danh sách, còn trang thật chỉ là danh sách, nên bố cục nhảy khi dữ liệu về.
- EM-18 phần giới thiệu:
  - thẻ thưa;
  - câu "Làm nhiều lần được" dễ hiểu thành được nộp nhiều lần;
  - chưa có bước kiểm tra thiết bị.
- EM-18 khi làm bài:
  - cột phải "0/2 phần đã xong" cùng nút "Nộp bài" luôn bật;
  - bấm khi còn thiếu thì hiện chữ đỏ "Còn 1 phần chưa xong." và gắn nhãn "Chưa có file" lên khối thiếu, chạy đúng.
- EM-18 khi đã nộp: dải xanh "Bạn đã nộp ngày…", bài làm chỉ đọc.
- Trên 390 px:
  - không có cuộn ngang;
  - tên đợt xuống dòng để lại chữ "4" một mình.

### 2.3 Lỗi cần sửa dù không redesign

Các lỗi này sửa trong Phase 1, mỗi lỗi kèm test:

1. Thanh bước của nhiệm vụ đánh dấu "Theo dõi" xong khi vẫn còn người trong hạn nộp, kể cả hạn được mở lại.
2. Ô chọn "Bộ phận" của báo cáo hiện khi chỉ có một lựa chọn.
3. Hàng ở "Bài cần chấm" lặp bộ phận và tên đợt. Chip bucket phải luôn có số.
4. Khung chờ tải của EM-17 không khớp với trang thật.
5. Ngày hiện hai kiểu (xem 4.5).
6. "Đã giao bài x/y" ở OW-48 / OW-51 tính cả nhiệm vụ không có ai đủ điều kiện.

### 2.4 Chưa xem được, phải xem ở Phase 0

- Trạng thái đang tải tệp, ghi hình camera / màn hình, ghi âm, vì trình duyệt tự động chặn chọn tệp.
- Bài đã công bố (Đạt / Chưa đạt ở EM-17 / EM-18), quá hạn, mở lại, thu hồi.
- Khung AI gợi ý ở SHR-09: bản mock không có AI, và bài mẫu không có câu trả lời bằng chữ.
- EM-01 với dải bài đánh giá.

### 2.5 Nhận xét từ code (đã đối chiếu với màn hình)

1. **Ba role có ba cách nói về cùng một tiến trình.** Đợt có 4 mốc (Bắt đầu, Giao bài, Nộp bài, Chấm). OW-48 vẽ chúng thành 4 chấm `pas-ctrack`, OW-51 thành `Timeline`, OW-52 thành 4 bước `pas-tsteps` (Soạn bài, Giao bài, Theo dõi, Chấm & công bố), nhân viên chỉ thấy một pill hạn nộp. Mỗi màn có một hình riêng nên người dùng phải tự nối lại.
2. **Người là đối tượng chính nhưng hiện ra dưới dạng số.** "Đã giao bài x/y", "x/y đã nộp", "x/y đã chấm" nằm trong dòng meta nối bằng dấu `·`. Trưởng phòng không nhìn ra ngay *ai* còn chưa có bài, *ai* chưa nộp.
3. **Trang nhiệm vụ OW-52 / MG-17 là một chồng card bằng nhau:** Kết quả, Theo dõi, Bài, Giao bài, Nhờ hỗ trợ, Các mốc, Phạm vi. Không có điểm neo chính, và "việc phải làm tiếp" nằm ở vị trí khác nhau tùy trạng thái.
4. **Trang của nhân viên mượn khung owner** (`pas-row`, `pas-card`) rồi đổi màu bằng `pas-page--me`. Nó không mang chất Pulse (đường đi, trạm, cờ đích) như EM-01 / EM-02. Lúc nộp bài và lúc nhận kết quả, giao diện chỉ hiện một toast.
5. **Chuyển động gần như không có**, chỉ có đổi màu hover 150 ms. Khi giao bài, công bố kết quả hay nộp bài, trang tải lại dữ liệu và nhảy thẳng sang trạng thái mới, người dùng không thấy cái gì vừa thay đổi.
6. Một số chỗ chưa đạt craft floor: nhãn nhóm viết hoa giãn chữ (`.pas-mine > h2` uppercase), style nội tuyến (`style={{ gridTemplateColumns … }}`, `style={{ position: 'absolute' … }}` ở ô tìm kiếm).

## 3. Ý tưởng chủ đạo: "Tiếp sức"

Một đợt đánh giá sau học là một cuộc **chạy tiếp sức**: chủ doanh nghiệp mở đợt và trao gậy cho trưởng phòng, trưởng phòng soạn bài rồi trao cho nhân viên, nhân viên làm xong trao lại, trưởng phòng chấm và công bố, kết quả quay về chủ doanh nghiệp. Mỗi role cầm gậy ở một đoạn và luôn thấy gậy đang ở đâu.

**Kiểm tra đối thủ:** "đường tiếp sức 4 mốc với người chạy là nhân viên đã học xong khóa" chỉ đúng với luồng giao bài sau khóa học của DigiTalent. Ghép nó vào một phần mềm CRM hay kế toán thì không còn nghĩa.

**Yếu tố đặc trưng (signature element): Đường tiếp sức (`RelayRail`).** Một thành phần dùng chung, mỗi role thấy nó ở một tỷ lệ khác nhau:

| Role | Đường tiếp sức hiện ra như | Câu hỏi nó trả lời |
| --- | --- | --- |
| Owner | Trục thời gian chung cho mọi đợt (OW-48) và các làn theo bộ phận (OW-51) | Đợt nào, bộ phận nào đang chậm so với hôm nay? |
| Trưởng phòng | Luồng người qua 4 trạm: Chưa có bài → Đang làm → Đã nộp → Đã chấm (OW-52 / MG-17) | Ai còn chưa có bài, ai chưa nộp, ai chờ tôi chấm? |
| Nhân viên | Đường đi giữa các phần của bài, có cờ đích là "Nộp bài" (EM-18), giống đường lộ trình trên EM-02 | Tôi còn mấy phần, hạn đến bao giờ? |

Bốn mốc luôn mang cùng tên, cùng thứ tự và cùng ký hiệu ở mọi màn: **Bắt đầu · Hạn giao bài · Hạn nộp bài · Hạn chấm**, kèm vạch **Hôm nay** ở màu dữ liệu duy nhất của role.

## 4. Ngôn ngữ thị giác

### 4.1 Giữ đúng hệ token của từng shell

- **Owner:** vỏ `po-owner` + `PULSE_TOKENS` (teal `--po-accent` #137b84 trên nền sáng, `#2f9d94` trên nền tối), có cả dark và light. Không thêm mã hex rời: màu mới khai báo thành biến `--pas-*` cạnh các biến đã có ở đầu `post-assessment.css`.
- **Trưởng phòng:** `manager-shell.css` đã ánh xạ `--po-*` sang `--ent-*` ("Mực & Giấy"). Mọi thành phần mới chỉ đọc `--po-*`, nhờ vậy tự ăn theo vỏ trưởng phòng mà không cần nhánh CSS riêng.
- **Nhân viên:** bảng màu Pulse sáng (`pas-page--me`: indigo `#3448cf`, nền `#f7f7fd`), không có dark theme. Lấy thêm từ Pulse: nét đường (road) và trạm của `pulse-path-road.css` / `pulse-journey.css`, màu loại phần bài `pas-bicon[data-kind]` đã có.

### 4.2 Màu cho các trạng thái

Dùng lại **thang một sắc độ đã được kiểm bằng dataviz validator** của báo cáo (`--rp-s1…s4`: Đã giao → Đã nộp → Đã chấm → Đạt), đưa lên dùng chung thành `--pas-stage-1…4`. Cột "Đã giao" trong báo cáo và trạm "Đang làm" trên trang nhiệm vụ nhờ vậy cùng một màu. Quá hạn dùng `--pas-warn`, Chưa đạt dùng màu trung tính (không phải đỏ: chưa đạt không phải lỗi), thu hồi / không nộp dùng nét gạch.

### 4.3 Chữ và mật độ

- Màn Operate: một họ chữ của shell, thang chữ cố định (không `clamp` cho h1 trong app), h1 24 px, số liệu `tabular-nums`.
- Nhãn nhóm viết thường dạng câu, màu xám, không uppercase giãn chữ.
- Người luôn hiện bằng chữ cái đầu (`personInitials`) trong vòng tròn tông nhạt ổn định theo người (hue cách nhau ≥ 60°), tên đầy đủ khi đủ chỗ.

### 4.5 Ngày tháng và vùng góc phải dưới (từ ảnh chụp)

- **Một kiểu ngày duy nhất: `dd/MM/yyyy`, kèm thứ khi đủ chỗ ("Thứ Bảy, 09/01/2027").**
  - Ô chọn ngày gốc của trình duyệt hiện theo locale máy (`mm/dd/yyyy`), nên mọi ô ngày đi qua một thành phần `DateField` mới.
  - `DateField` vẫn giữ `<input type="date">` để có lịch và bàn phím, nhưng phủ lên trên một nhãn đã định dạng theo `vi-VN`.
  - Ngày nhỏ nhất và lớn nhất được ghi ngay dưới ô.
- **Chừa chỗ cho nút nổi.**
  - Trang của luồng thêm `padding-bottom` bằng chiều cao nút trợ lý cộng 16 px.
  - Thanh hành động dính đáy dừng ở `right: 96px` (đặt thành biến `--pas-fab-clear`), để nút chính không bao giờ nằm dưới nút trợ lý hay viên "Nhiệm vụ tân thủ".
  - Phải kiểm lại bằng ảnh chụp ở 1440 và 768.
- Tiêu đề dài dùng `text-wrap: balance`, để không còn chữ "4" đứng một mình ở dòng dưới.

### 4.4 Những gì không làm (craft floor)

Không eyebrow / kicker, không lưới 3 thẻ icon, không card lồng card, không chữ gradient, không viền trái 4 px, không bịa số liệu, không `transition: all`, không animate `width` / `height` / `top` / `left`, không dấu `—` hay `–` trên giao diện.

## 5. Từng màn hình

### 5.1 OW-48 Danh sách đợt (owner)

**Câu hỏi của màn:** đợt nào cần tôi ra tay, đợt nào đang chạy tới đâu so với hôm nay?

- **Đầu trang:** h1 "Đánh giá sau học", một câu nêu phát hiện quan trọng nhất ("2 bộ phận quá hạn giao bài ở đợt Quý 4"), nút "Tạo đợt đánh giá". Bỏ câu giải thích về giao diện.
- **"Cần xử lý"** giữ nguyên chức năng nhưng thành một hộp việc gọn: mỗi việc một dòng (bộ phận, lý do, đợt, hạn), nút "Xử lý" ở cột cố định bên phải.
- **Khối chính: Bảng tiếp sức** (thay lưới card). Mỗi đợt một hàng: bên trái 280 px gồm tên, số khóa và bộ phận, pill trạng thái. Bên phải là **một trục thời gian chung cho cả trang** (tuần, nhãn ngày đầu tuần). Mỗi đợt là một thanh 3 đoạn (giao bài / nộp bài / chấm), phần đã qua tô đặc, phần sắp tới tô nhạt. Bên trong thanh có vạch mảnh "đã giao x/y". **Vạch Hôm nay** chạy dọc qua mọi hàng. Bản nháp vẽ thanh nét đứt, đợt đã đóng thì xám, đợt có việc cần xử lý có chấm cảnh báo ở mốc bị trễ.
- **Bộ lọc** chip trạng thái + tìm kiếm giữ trên URL như cũ. Trục co theo các đợt đang hiện. Khi mọi đợt cùng một trạng thái thì chỉ còn chip "Tất cả" (ảnh chụp: "Tất cả 1" và "Đang chạy 1" đứng cạnh nhau).
- **Một đợt duy nhất** (trường hợp hay gặp nhất lúc mới dùng, ảnh chụp cho thấy nửa trang bên phải trống): hàng kéo hết chiều ngang. Thanh tiếp sức cao hơn, có nhãn 4 mốc và số ngày mỗi chặng ngay trên thanh, nên trang không còn khoảng trống.
- Khi trống: một câu và nút "Tạo đợt đánh giá", không giải thích dài.
- **Điện thoại / container < 720 px:** mỗi hàng xếp chồng, thanh tiếp sức nằm dưới tên với trục riêng của đợt đó.
- **Chuyển động:** hover hàng làm sáng thanh của nó và mờ các thanh khác (120 ms, opacity). Không có hiệu ứng khi tải trang. Đổi bộ lọc thì các hàng còn lại trượt về chỗ mới (FLIP 220 ms), hàng bị lọc mờ đi 150 ms.

### 5.2 OW-49 / OW-50 Tạo, sửa đợt

- **Thanh bước** dùng `RelayRail` ở chế độ "bước": 4 bước nối bằng đường tiếp sức, đoạn đã xong tô đặc, đoạn đang làm có nét chạy (giữ quy tắc badge ✓ / ! hiện có). Thanh bước và thanh thời gian giờ cùng một hình.
- **Bước Thời gian: một thứ để chạm vào.** 4 mốc trên đường **kéo được** (chuột, chạm, phím mũi tên ±1 ngày, Shift ±7 ngày). Mốc dính vào ngày. Số ngày mỗi chặng cập nhật ngay trên đường. Mốc không được vượt qua nhau: khi chạm mốc kế bên thì dừng và rung nhẹ (2 nhịp, 240 ms). Ô nhập ngày vẫn còn cho ai thích gõ. Chip 2 tuần / 1 tháng / 6 tuần giữ nguyên, bấm chip thì các mốc trượt tới chỗ mới (300 ms).
- **Dấu ✓ của bước** chỉ hiện sau khi người dùng đã đi qua bước đó, hoặc khi sửa một đợt đã có. Ảnh chụp cho thấy bước 3 đã có ✓ ngay từ đầu, trông như đã làm xong việc chưa ai làm. **Đã làm:** đợt mới đi từng bước, bước chưa tới bị khóa cho tới khi bấm "Tiếp" (mục 11).
- **Ô bộ phận** chia đều theo số bộ phận (lưới `auto-fit` với cột tối thiểu, số cột chọn sao cho hàng cuối không còn một ô lẻ: 5 ô thì 3 + 2). Mỗi ô có "x/y học xong" và một thanh tỉ lệ mảnh.
- **Bước Xem lại** thành "phiếu mở đợt": một tờ giấy với 4 phần đánh số, phần thiếu có nền vàng nhạt và nút "Sửa" nhảy về đúng bước.
- **Khoảnh khắc chốt "Mở đợt"** (chỉ khi người dùng bấm "Lưu và mở đợt" thành công): gậy chạy dọc đường tiếp sức tới mốc Bắt đầu, rồi tách thành các nhánh tới từng bộ phận (chữ cái đầu của trưởng phòng sáng lên lần lượt, cách nhau 60 ms). Tổng ≤ 700 ms, sau đó chuyển sang OW-51 bằng View Transition giữ tên đợt ở cùng chỗ. Bấm bất kỳ đâu thì bỏ qua.

### 5.3 OW-51 Chi tiết đợt (owner)

**Câu hỏi của màn:** bộ phận nào đang chậm, việc nào đang chờ chính tôi?

- **Đầu trang:** tên đợt, trạng thái, mục tiêu (gập còn 2 dòng, "Xem thêm"), các nút Sửa / Hủy đợt / Lưu trữ / Mở đợt giữ như cũ.
- **Khối chính: Làn tiếp sức theo bộ phận.** Trên cùng là đường 4 mốc của đợt kèm vạch Hôm nay. Dưới đó mỗi nhiệm vụ một làn, nhóm theo người phải làm như `taskLanes` hiện tại (Việc của bạn → Chưa có trưởng phòng → Trưởng phòng phụ trách). Mỗi làn gồm:
  - bên trái: tên bộ phận, chữ cái đầu của trưởng phòng (hoặc "Chưa có trưởng phòng" / tài khoản bị khóa), cờ cảnh báo;
  - giữa: **dải bước** (`StageStrip`) chia theo người, mỗi người một ô: Đủ điều kiện chưa có bài · Đã giao · Đã nộp · Đã chấm · Đã công bố. Dải dùng thang `--pas-stage-*`, quá hạn có viền cảnh báo. Đến 40 người thì vẽ từng ô, quá 40 người thì vẽ thanh tỷ lệ có số;
  - bên phải: một hành động đúng với làn ("Mở nhiệm vụ", "Tôi làm thay", "Trả lại cho trưởng phòng", "Chọn trưởng phòng").
  - **Trạng thái trung tính khi còn hạn.** Ảnh chụp có 5 pill cam "Chưa giao bài" khi còn 7 ngày. Màu cảnh báo chỉ dùng khi đã quá hạn, còn ≤ 2 ngày, hoặc không có ai phụ trách. Các trường hợp khác dùng màu chữ xám và vòng đếm ngày.
  - **"Tôi làm thay" chỉ đứng ngoài khi cần.** Ra ngoài khi trưởng phòng bị khóa, không có trưởng phòng, hoặc đã quá hạn giao. Các làn đang đúng hạn để nó trong menu "⋯" của làn.
  - Nhiệm vụ không có ai đủ điều kiện xếp vào nhóm "Không có người để đánh giá" ở cuối. Nhóm này gập lại sẵn, không tính vào "Đã giao bài x/y".
- **Cột phải (≥ 1200 px container):** Phạm vi (ai được đánh giá, cách chấm) và một tóm tắt "x/y bộ phận đã công bố". Dưới 1200 px thì cột này xuống cuối trang.
- **Tab Tiến độ / Báo cáo:** đổi tab bằng View Transition crossfade 200 ms, thanh gạch dưới tab trượt theo (transform).
- **Chuyển động:** khi dữ liệu làm mới (sau khi "Tôi làm thay" hay một bộ phận vừa công bố), ô nào đổi bước thì đổi màu tại chỗ 300 ms; làn đổi nhóm thì trượt sang nhóm mới (FLIP 260 ms).

### 5.4 OW-52 = MG-17 Nhiệm vụ đánh giá (owner và trưởng phòng)

**Câu hỏi của màn:** ai còn chưa có bài, ai chưa nộp, ai đang chờ tôi chấm, và tôi phải làm gì tiếp?

- **Đầu trang:** quay lại, tên nhiệm vụ, trạng thái, hạn kế tiếp có **vòng đếm ngày** (`DueRing`: phần đã trôi qua của chặng hiện tại, đổi sang màu cảnh báo khi còn ≤ 2 ngày). Thanh 4 bước (Soạn bài, Giao bài, Theo dõi, Chấm & công bố) dùng `RelayRail`.
- **Thẻ "Việc tiếp theo"** ngay dưới đầu trang: đúng một câu và một nút, lấy từ `taskStep` + `canAssign` / `canPublish` / `publishBlockers`. Ví dụ: "Bài đã soạn xong. Chọn người và giao bài trước 24/12." → [Giao bài]. Hoặc "4 bài đã nộp đang chờ chấm." → [Chấm bài đầu tiên]. Hoặc "Đã chấm 8/8. Công bố để nhân viên xem kết quả." → [Công bố kết quả].
- **Khối chính: Luồng người (`PeopleFlow`).** 4 cột: **Chưa có bài** (người đủ điều kiện, `eligible` chưa `hasPaper`), **Đang làm** (ASSIGNED / IN_PROGRESS), **Đã nộp** (SUBMITTED), **Đã chấm** (GRADED, sau công bố thành Đạt / Chưa đạt). Mỗi người là một chip (chữ cái đầu, tên, vị trí). Chip quá hạn có viền cảnh báo, chip được mở lại có dấu đồng hồ.
  - Ở cột "Chưa có bài", chip chọn được (checkbox ẩn, cả chip bấm được, có "Chọn tất cả"). Thanh hành động dính đáy cột: chọn ngày hạn + [Giao bài cho N người]. Thay cho form `AssignCard`.
  - Bấm chip ở cột Đã nộp / Đã chấm thì mở SHR-09 cho đúng người đó.
  - Menu trên chip "Đang làm": Mở lại / Thu hồi (giữ hộp thoại có lý do như hiện tại).
  - Container < 760 px: 4 cột thành 4 tab ngang có số đếm, chip xếp dọc.
- **Bài (Paper):** một dải ngang các phần của bài theo màu loại phần (`pas-bicon`), tiêu đề bài, trạng thái hoàn chỉnh, nút "Soạn bài" / "Xem như nhân viên". Bài chưa soạn thì dải này là việc tiếp theo.
- **Cột phải:** Các mốc (đường tiếp sức dọc), Phạm vi, Nhờ hỗ trợ (`SupportPanel`), "Không cần đánh giá nhóm này?" (`SkipButton`). Bỏ thẻ "Các mốc" và "Phạm vi" đứng riêng trong luồng chính.
- **Khoảnh khắc chốt "Giao bài":** sau khi API trả về, các chip vừa chọn trượt từ cột "Chưa có bài" sang cột "Đang làm" (FLIP 360 ms, cách nhau 30 ms, tối đa 12 chip có hiệu ứng, phần còn lại hiện thẳng). Số đếm cột đổi bằng hiệu ứng lăn số 300 ms.
- **Khoảnh khắc chốt "Công bố kết quả":** các chip ở cột Đã chấm lật một lần (xoay quanh trục Y, 420 ms, cách nhau 35 ms) để lộ mặt Đạt (màu `--pas-ok`) hoặc Chưa đạt (trung tính). Dòng đếm "x đạt · y chưa đạt · z không nộp" hiện ngay sau. Với reduced motion thì chỉ đổi màu.
- **Tab Báo cáo** (trưởng phòng) giữ nguyên `ReportPanel`.
- **Sửa từ ảnh chụp:**
  - **Thanh bước theo dữ liệu thật.** "Theo dõi" chỉ xong khi không còn ai trong hạn nộp (kể cả hạn mở lại) và mọi bài nộp đã chấm. Quy tắc này đặt ở `lib/relay.ts` và có test.
  - **Bỏ thẻ "Các mốc" thứ hai** trong luồng chính. Mốc chỉ còn ở đầu trang và cột phải.
  - **Một danh sách người.** Hiện nay khối "Giao bài" rồi "Theo dõi" viết cùng những người đó hai lần. `PeopleFlow` thay cả hai.
  - "Không giao bài" (`SkipButton`) xuống cột phải, dưới cùng.
  - "Gia hạn" và "Thu hồi" có chữ, nằm trong menu của chip, không đứng thường trực trên mọi dòng. Icon ↺ không có chữ bị bỏ.

### 5.5 SHR-09 Chấm bài

- Giữ bố cục hai cột (bài bên trái, phần chấm bên phải). Đầu trang thêm dải "Chấm 3/8" với chấm tròn cho từng người (đã chấm, đang mở, còn lại), bấm một chấm để sang người đó.
- Kết luận Đạt / Chưa đạt là hai nút lớn dạng chọn một, trạng thái chọn rõ bằng nền và dấu ✓ (không chỉ bằng màu).
- Phím tắt: `J` / `K` sang người sau / trước, `Ctrl + Enter` hoàn tất. Danh sách phím hiện khi bấm `?`.
- Sau "Hoàn tất", trang trượt ngang sang người kế tiếp chưa chấm (View Transition có hướng, 250 ms), chấm của người vừa xong tô đặc. Hết người thì hiện thẻ "Đã chấm xong 8/8" với nút quay về nhiệm vụ để công bố.
- Bảng gợi ý của AI giữ nguyên nội dung. Bảng mở ra bằng `grid-template-rows: 0fr → 1fr` (220 ms).
- **Đầu trang một dòng:**
  - tên người, mã, vị trí và ngày nộp trên cùng một dòng;
  - tên đợt đã có ở đường quay lại thì không viết lại;
  - bỏ bộ phận lặp.
- Bài không có câu trả lời bằng chữ (không có AI) thì cột phải thêm **"Tóm tắt bài làm"**: mỗi phần một dòng (đã trả lời, số tệp, thời lượng bản ghi, x/y câu đúng), để cột phải không trống như ảnh chụp.
- Chấm xong: nút đổi thành nhãn trạng thái "Đã chấm · Đạt" kèm nút "Sửa kết luận" khi còn sửa được, thay vì một nút trông như bị vô hiệu.

### 5.6 SHR-08 Soạn bài

- Danh sách phần bài kéo thả được để đổi thứ tự (giữ nút lên / xuống cho bàn phím). Khi đổi chỗ, các phần trượt bằng FLIP 200 ms.
- Menu "Thêm phần" dùng `popover` gốc của trình duyệt với 6 loại phần theo màu loại phần, mỗi loại một dòng mô tả ngắn.
- Danh sách lỗi (`PaperChecker`) thành một thanh dính đáy: "Còn 2 chỗ cần sửa" + bấm để nhảy tới. Chỗ lỗi chớp viền 2 lần khi được nhảy tới.
- "Xem như nhân viên" mở bản xem thử bên cạnh (≥ 1280 px) hoặc toàn màn hình (nhỏ hơn), dùng đúng component của EM-18 **trong bảng màu Pulse của nhân viên** (`pas-page--me`). Ảnh chụp cho thấy bản xem thử hiện nay nằm trong vỏ owner, không giống trang mà nhân viên thấy.
- **Nút chính giữ một chữ:** "Giao bài". Khi bài chưa đủ, nút ghi kèm "Còn 2 chỗ cần sửa" và bấm vào thì nhảy tới chỗ đầu tiên. Hiện nay chữ tự đổi giữa "Xong" và "Xong, giao bài".
- **"Lấy câu hỏi từ khóa học"** cho biết trước, ngay trên nút, khi người soạn chưa học xong khóa nào ("Học xong một khóa để lấy câu hỏi của khóa đó"). Hộp thoại chỉ liệt kê khóa đã học xong (khóa của nhiệm vụ = khóa người được đánh giá đã học, mục 11). Khóa chưa học gom vào một dòng xám ở cuối.
- **Màn bắt đầu:** 5 mẫu xếp một hàng ở ≥ 1280 px container, còn lại 3 + 2. "Bài trống" là ô thứ sáu cùng cỡ, không còn là nút lạc ở góc.

### 5.7 MG-15 Bàn việc của trưởng phòng

**Câu hỏi của màn:** việc nào tới hạn trước, có bài nào đang chờ tôi chấm?

- Đầu trang: h1 "Đánh giá sau học" và câu phát hiện ("Còn 2 ngày để giao bài cho Sale. 4 bài chờ chấm.").
- Hai tab giữ như cũ (Nhiệm vụ / Bài cần chấm, có số đếm), gạch chân tab trượt theo.
- **Nhiệm vụ:** mỗi nhiệm vụ một hàng, sắp theo hạn gần nhất. Bên trái là vòng đếm ngày của hạn kế tiếp, giữa là tên đợt, bộ phận và **dải bước thu nhỏ** (cùng `StageStrip` của OW-51), bên phải là một nút đúng việc (Soạn bài / Giao bài / Chấm bài / Xem).
- **Bài cần chấm:** bài nộp sớm nhất lên đầu, nút "Chấm tiếp" ở đầu danh sách mở thẳng SHR-09 tại bài đầu tiên.
  - Mỗi hàng: người (vị trí), đợt, ngày nộp, hạn chấm. Không lặp bộ phận hay tên đợt như ảnh chụp ("Kinh doanh · Kinh doanh").
  - Chip bucket luôn có số, kể cả số 0.
  - Đổi "Cần làm" thành "Tất cả việc của tôi", cho khỏi lẫn với "Cần chấm".
- Dòng meta của nhiệm vụ không còn khóa học hay lĩnh vực (v3.21): chỉ tên đợt, bộ phận và hạn.

### 5.8 EM-17 Bài đánh giá (nhân viên, chất Pulse)

**Câu hỏi của màn:** tôi có bài nào phải làm, hạn đến bao giờ?

- Mỗi bài là một **phiếu giao việc**: thẻ có cuống bên trái ngăn bằng đường răng cưa (CSS `mask` hình tròn). Cuống chứa vòng đếm ngày còn lại và ngày hạn. Thân phiếu có tên bài, đợt, người giao, các phần của bài (icon theo màu loại phần) và một nút: Làm bài / Làm tiếp / Xem.
- Phiếu đã nộp có **con dấu "Đã nộp"** in nghiêng −6° màu indigo nhạt, ghi ngày nộp. Sau khi công bố, con dấu đổi thành **Đạt** (màu `--pas-ok`) hoặc **Chưa đạt** (xám), kèm dòng đầu của nhận xét.
- Nhóm "Cần làm" và "Đã nộp" viết thường dạng câu, có số đếm.
- Dải trên EM-01 (`MyAssessmentStrip`) dùng phiếu thu nhỏ một dòng.
- Trống: "Bạn chưa có bài đánh giá nào. Khi trưởng phòng giao bài sau khóa học, bài sẽ hiện ở đây."
- **Chuyển động:** hover phiếu nhấc lên 2 px và đổ bóng đậm hơn (120 ms). Phiếu mới chưa mở lần nào có chấm "Mới" (không nhấp nháy).
- Icon loại phần có chữ đi kèm ("Trắc nghiệm", "Nộp file"), không chỉ có icon.
- Khung chờ tải vẽ đúng hình phiếu, cùng số cột và chiều cao như trang thật, để bố cục không nhảy. Ảnh chụp cho thấy khung chờ hiện nay có 3 thẻ số không tồn tại trên trang.

### 5.9 EM-18 Làm bài (nhân viên)

- **Trước khi bắt đầu:** phiếu mở rộng. Bài gồm những phần gì (theo màu loại phần, có thời lượng tối đa khi phần bài có `maxMinutes`), thiết bị cần dùng, và **nút kiểm tra thiết bị** (bật thử camera / micro trong 5 giây và hiện mức âm thanh) cho bài có ghi hình hoặc ghi âm, để không ai bắt đầu quay video mà chưa có camera. Nút lớn [Bắt đầu làm].
  - Viết lại câu dễ hiểu nhầm: "Làm nhiều lần được" đổi thành "Bạn có thể thoát ra và làm tiếp đến hết 09/01/2027. Chỉ nộp được một lần."
- **Khi làm:** cột trái (≥ 1024 px) là **đường làm bài**: mỗi phần là một trạm trên đường thẳng đứng như lộ trình EM-02. Trạm xong tô đặc, trạm đang mở có vòng, trạm còn thiếu có chấm cảnh báo sau lần bấm nộp đầu tiên. Cuối đường là cờ đích "Nộp bài". Bấm một trạm thì cuộn tới phần đó. Dưới 1024 px đường này thành thanh ngang dính trên cùng.
- Dòng trạng thái lưu: "Đã lưu trên máy này lúc 14:02" với dấu ✓ vẽ nét (200 ms) mỗi lần lưu. Tệp và bản ghi đang tải lên có thanh tiến độ riêng ngay tại phần đó.
- **Khoảnh khắc chốt "Nộp bài":** sau khi API nhận bài, đường làm bài chạy nốt tới cờ đích (300 ms), rồi con dấu "Đã nộp" đóng xuống phiếu (scale 1.15 → 1, xoay −6°, 260 ms, ≤ 3 % vượt) và chuyển sang trang đã nộp. Đây là chỗ duy nhất trong luồng có vượt nhẹ (overshoot).
- **Xem kết quả lần đầu:** lần đầu mở bài đã công bố, con dấu kết quả đóng xuống một lần (lưu cờ đã xem theo người × bài trong `localStorage`), sau đó nhận xét của người chấm hiện ra. Những lần sau trang hiện thẳng.

## 6. Hệ chuyển động

### 6.1 Cá tính và token

- Owner, trưởng phòng: **Corporate**, không vượt (0 %). Nhân viên: Corporate ấm, chỉ con dấu được vượt ≤ 3 %.
- Token đặt ở đầu `post-assessment.css`:

```css
:root, .pas-page {
  --pas-dur-1: 120ms;  /* hover, nhấn, focus */
  --pas-dur-2: 220ms;  /* đổi trạng thái, tab, mở gập */
  --pas-dur-3: 360ms;  /* dịch chuyển trong không gian: chip, làn, mốc */
  --pas-dur-moment: 600ms; /* khoảnh khắc chốt, tổng tối đa 700ms */
  --pas-ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --pas-ease-in: cubic-bezier(0.4, 0, 1, 1);
  --pas-ease-std: cubic-bezier(0.2, 0, 0, 1);
}
```

### 6.2 Quy tắc

1. **Không có hiệu ứng khi tải trang** trên mọi màn Operate. Dữ liệu hiện ngay.
2. Chuyển động chỉ dùng để kể **cái gì vừa đổi và nó đi đâu**: chip đổi cột, làn đổi nhóm, mốc dời ngày, tab đổi.
3. **Bốn khoảnh khắc chốt**, mỗi cái do chính người dùng bấm mà ra: Mở đợt, Giao bài, Công bố kết quả, Nộp bài (+ xem kết quả lần đầu). Mỗi cái ≤ 700 ms, bấm hay nhấn phím là bỏ qua, không chặn thao tác tiếp theo.
4. Đóng nhanh hơn mở khoảng 30 %. Vào dùng `--pas-ease-out`, ra dùng `--pas-ease-in`.
5. Chỉ animate `transform`, `opacity`, `clip-path`, `stroke-dashoffset`, màu nền và màu viền. Không bao giờ `transition: all`.
6. `@media (prefers-reduced-motion: reduce)`: bỏ mọi dịch chuyển, xoay và lật. Giữ đổi màu và độ mờ ≤ 150 ms. Khoảnh khắc chốt thành hiện trạng thái mới ngay.
7. Không vòng lặp vô tận. Nét chạy trên thanh bước chỉ chạy khi bước đó đang làm và dừng khi tab bị ẩn (`animation-play-state` theo `visibilitychange`).

### 6.3 Kỹ thuật (không thêm thư viện)

- **View Transitions:** `<Link viewTransition>` của React Router 7 cho OW-48 → OW-51 → OW-52 (tên đợt / tên nhiệm vụ giữ `view-transition-name`), đổi tab, chuyển người trong SHR-09. Trình duyệt chưa hỗ trợ thì chuyển thường.
- **FLIP bằng Web Animations API:** hook `useFlip(containerRef, keyOf)` đo vị trí trước và sau khi render rồi chạy `element.animate`. Dùng cho chip trong `PeopleFlow`, hàng trong OW-48, làn trong OW-51, phần bài trong SHR-08.
- **`@starting-style`** cho hộp thoại, popover, thanh hành động dính đáy.
- **SVG `stroke-dashoffset`** cho dấu ✓, con dấu, nét đường tiếp sức, vòng đếm ngày.
- **Mở gập** bằng `grid-template-rows: 0fr → 1fr`.
- **Container queries** cho mọi điểm gãy bố cục (sidebar mở hay đóng đều tính đúng).
- Trước khi code các phần trên: tra `modern-web-guidance` cho "view transitions same document", "starting-style dialog", "popover api", "container queries", "drag and drop accessible".

## 7. Kiến trúc thành phần

Thư mục mới `features/post-assessment/components/relay/` cùng file CSS `post-assessment-relay.css` (lớp `pas-rl-*`):

| Thành phần | Việc | Dùng ở |
| --- | --- | --- |
| `RelayRail` | Đường 4 mốc hoặc N bước, ngang hoặc dọc, vạch Hôm nay, chế độ kéo mốc | OW-48, OW-49/50, OW-51, OW-52, cột phải |
| `StageStrip` | Dải người theo bước (từng ô ≤ 40 người, tỷ lệ khi nhiều hơn), có bảng cho trình đọc màn hình | OW-51, MG-15 |
| `PeopleFlow` | 4 cột chip người, chọn nhiều, thanh hành động, FLIP | OW-52 / MG-17 |
| `DueRing` | Vòng đếm ngày của chặng hiện tại | OW-52, MG-15, EM-17 |
| `Stamp` | Con dấu SVG (Đã nộp / Đạt / Chưa đạt) | EM-17, EM-18 |
| `useFlip` | FLIP qua WAAPI, tự tắt khi reduced motion | nhiều nơi |
| `useMoment(key)` | Gọi khoảnh khắc chốt đúng một lần, cho phép bỏ qua, tôn trọng reduced motion | 4 khoảnh khắc |

Quy tắc thuần đặt ở `lib/relay.ts` (không React): vị trí mốc trên trục, khoảng trục chung của nhiều đợt, chia người vào bước từ `eligible` + `assignments`, kẹp mốc khi kéo, nội dung "Việc tiếp theo". File này có unit test đầy đủ.

Mỗi file component dưới 300 dòng. `AssessmentTaskPage` hiện đang gom nhiều thẻ, sẽ tách thành `TaskHeader`, `NextStepCard`, `PeopleFlow`, `PaperStrip`, `TaskSideRail`.

## 8. Lộ trình thực hiện

Mỗi phase là một commit hoặc một chuỗi commit nhỏ trên nhánh này, đều phải qua `npm run lint`, `tsc -b`, `npm test`.

| Phase | Nội dung | Kiểm chứng |
| --- | --- | --- |
| **0. Hiện trạng** | Đã chụp luồng chính ngày 19/12 (mục 2). Còn phải làm: <ul><li>thêm đợt mẫu cho mock, chỉ ở mock, sau cờ `VITE_MOCK_DEMO_ASSESSMENT`;</li><li>đợt mẫu có người đã học xong khóa và có đủ trạng thái: nháp, quá hạn giao, đang làm, đã nộp có tệp và bản ghi, mở lại, thu hồi, đã công bố Đạt / Chưa đạt, quá hạn không nộp;</li><li>chụp nốt các trạng thái ở mục 2.4.</li></ul> Đợt mẫu này cũng dùng để chụp lại sau mỗi phase cho giống nhau | Ảnh ở `docs/ui-redesign/post-assessment/before/` |
| **1a. Sửa lỗi** | 6 lỗi ở mục 2.3, mỗi lỗi một test | `npm test`, chụp lại các màn liên quan |
| **1. Nền móng** | Token chuyển động, `--pas-stage-*`, `lib/relay.ts` + test, `RelayRail`, `StageStrip`, `DueRing`, `Stamp`, `useFlip`, `useMoment` | Test thuần, một trang thử nội bộ (không định tuyến) |
| **2. Owner** | OW-48 Bảng tiếp sức, OW-49/50 thanh bước + kéo mốc + phiếu mở đợt + khoảnh khắc Mở đợt, OW-51 làn tiếp sức | Playwright 3 cỡ, sáng / tối, reduced motion |
| **3. Trưởng phòng** | OW-52 / MG-17 (Việc tiếp theo, PeopleFlow, khoảnh khắc Giao bài và Công bố), MG-15, SHR-09, SHR-08 | Như trên + thao tác bàn phím |
| **4. Nhân viên** | EM-17 phiếu, dải EM-01, EM-18 kiểm tra thiết bị, đường làm bài, khoảnh khắc Nộp bài, xem kết quả lần đầu | Như trên trong vỏ Pulse |
| **5. Đánh giá và sửa** | `impeccable detect`, `lint.mjs --app`, `inspect.mjs --app`, chấm 10 tiêu chí Nielsen, sửa 3 lỗi nặng nhất, tối đa 3 vòng. Cập nhật `CLAUDE.md` (mục Đánh giá sau học) | Ảnh sau, bảng điểm trước / sau |

## 9. Rủi ro

- **Test đang dựa vào nhãn và cấu trúc** (`post-assessment-pages.test.tsx`, `paper-pages.test.tsx`, `report-pages.test.tsx`). Giữ nguyên nhãn nút và tên vai trò ARIA. Chỗ nào đổi thì sửa test trong cùng commit.
- **Kéo mốc trên điện thoại** dễ chạm nhầm: vùng chạm 44 px, chỉ kéo được khi nhấn giữ 150 ms, ô nhập ngày luôn có sẵn.
- **FLIP với danh sách lớn:** giới hạn 12 phần tử có hiệu ứng mỗi lần, phần còn lại hiện thẳng.
- **View Transitions trên Firefox / Safari cũ:** chuyển thường, không lỗi.
- **Vỏ trưởng phòng** ghi đè `--po-*` bằng `!important`. Thành phần mới chỉ đọc biến, không tự đặt lại.

## 10. Cần chốt trước khi code

1. OW-48 bỏ hẳn lưới card để dùng Bảng tiếp sức theo trục thời gian chung (đề xuất), hay giữ card và chỉ thay dải 4 chấm bằng `RelayRail`?
2. Bước Thời gian cho kéo mốc trên đường (đề xuất) hay giữ ô nhập ngày như hiện tại?
3. Mức "ăn mừng" cho nhân viên: con dấu đóng xuống (đề xuất) là đủ, hay muốn thêm hiệu ứng mạnh hơn (pháo giấy) cho lần Đạt?

## 11. Thay đổi ngày 19/12 sau góp ý

### 11.1 Bỏ chọn khóa học (schema v3.21)

Doanh nghiệp giao bài cho người **đã học xong khóa của vị trí mình**, nên đợt không còn chọn khóa và ngày "Học xong từ". Owner chỉ chọn bộ phận. Quy tắc đầy đủ ở spec `2026-12-07-post-learning-assessment.md` §23.

Những chỗ trong kế hoạch này nhắc tới lưới khóa học, "Học xong từ" hay số khóa của đợt (mục 2.3, 5.1, 5.2, 5.3) không còn đúng. Khi làm Phase 2 và 3 thì bỏ qua các chỗ đó.

### 11.2 Đã làm (Phase 1a)

Wizard OW-49 / OW-50:

- **Thanh bước** đi từng bước:
  - bước chưa tới bị khóa, rê chuột hiện "Làm xong bước trước rồi bấm Tiếp";
  - ✓ chỉ hiện ở bước đã đi qua;
  - đoạn nối tô đặc tới bước xa nhất đã tới, nét chạy sau bước đang làm.
- **Bước "Đối tượng"**: chỉ còn các ô bộ phận, mỗi ô có "x/y học xong" và thanh tỉ lệ.
- **Bước "Thời gian"**: thanh 3 chặng theo số ngày, chip 2 tuần / 1 tháng / 6 tuần, ô ngày dd/MM/yyyy kèm thứ.
- **Bước "Xem lại"**: thành phiếu 4 phần đánh số, có nút "Sửa".

Đã kiểm tra trên trình duyệt ở 1440 px và 390 px, cả nền tối và nền sáng.

### 11.3 Đã làm (Phase 1 và Phase 2, ngày 20/12)

Ba đề xuất ở mục 10 được chốt: OW-48 là bảng tiếp sức thay cho thẻ, các mốc kéo được trên đường, và "Đạt" chỉ có con dấu, không pháo giấy.

Phần dùng chung (Phase 1):

- `lib/relay.ts`: lịch 4 mốc, trục ngày dùng chung, vị trí "hôm nay", mốc kế tiếp (`nextDue`), kéo mốc có giới hạn (`moveMilestone`), đếm người theo bước (`stageCounts`, `stageSentence`), màu thẻ nhiệm vụ (`laneState`), câu đầu trang OW-48 (`listHeadline`).
- `components/relay/`: `RelayRoad` (đường 3 chặng, bản đầy đủ và bản thanh), `StageStrip` (mỗi người một ô, quá 40 người thì vẽ theo tỉ lệ; ít người thì ô và chữ chung một dòng), `DueRing` (vòng số ngày còn lại), `MilestoneRail` (4 tay nắm kéo được, bàn phím ±1 ngày, Shift ±7), `OpenMoment` + `use-moment.ts` (khoảnh khắc "Đã mở đợt", ≤ 700 ms, bấm phím hay chuột là bỏ qua), `use-flip.ts` (thẻ trượt về chỗ mới khi đổi nhóm).
- `post-assessment-relay.css` (`pas-rl-*`): màu 4 bước `--pas-stage-1..4` (sáng và tối), thời lượng 120 / 220 / 360 ms, mọi chuyển động có nhánh giảm chuyển động. Chuyển trang sau khi mở đợt dùng View Transition 220 ms.

Màn owner (Phase 2):

- **OW-48**: một câu đầu trang nói điều cần biết nhất, "Cần xử lý" gọn thành lưới, các đợt là hàng trên một trục ngày chung có vạch "Hôm nay"; đợt đã kết thúc trước trục thì không vẽ đường. Dưới 720 px mỗi hàng dùng trục riêng.
- **OW-49 / OW-50**: bước "Thời gian" thay thanh chặng bằng đường kéo được; tay nắm dừng ở ngày trước mốc kế bên và rung nhẹ một lần. Bấm "Mở đợt" (khi đợt mở ngay) hiện khoảnh khắc mở: đường vẽ ra, các bộ phận sáng lên kèm chữ cái tên trưởng phòng, rồi sang OW-51.
- **OW-51**: thẻ mốc thay bằng đường đầy đủ + vòng hạn kế tiếp. Mỗi nhiệm vụ là một hàng: ai phụ trách | dải người theo bước | một thao tác. Màu cam chỉ khi có lý do (quá hạn, chưa có hoặc bị khóa trưởng phòng, còn ≤ 2 ngày để giao). "Tôi làm thay" chỉ ra ngoài khi thiếu trưởng phòng hoặc quá hạn, còn lại nằm trong nút "⋯". Bộ phận không có ai để đánh giá gập vào nhóm cuối. Từ 1040 px, "Phạm vi" thành cột bên phải.

Đã kiểm tra trên trình duyệt ở 1440, 1211 và 375 px, sáng và tối; ảnh ở `docs/ui-redesign/post-assessment/after/` (`ow48-*`, `ow50-open-moment.jpg`, `ow51-*`).

### 11.4 Đã làm (Phase 3, ngày 20/12)

Màn trưởng phòng và các trang dùng chung giữa owner và trưởng phòng.

- **MG-15 Bàn việc**: một câu đầu trang (`deskHeadline`: "1 nhiệm vụ chờ bạn giao bài, 2 bài chờ bạn chấm." hoặc hạn gần nhất), gạch dưới tab trượt theo tab đang chọn (`use-tab-indicator.ts`). Mỗi nhiệm vụ là một hàng: vòng hạn kế tiếp | đợt, bộ phận (ẩn khi tên đợt đã có), dải người theo bước | đúng một nút Giao bài / Chấm bài / Xem (`deskActionOf`), xếp theo hạn gần nhất (`deskTasks`). Tab "Bài cần chấm": chip luôn có số kể cả 0, chỉ gồm các nhóm của bàn đó; "Việc của tôi" chỉ liệt kê bài đang chờ mình; thanh "Chờ lâu nhất: … · Chấm tiếp".
- **MG-17 / OW-52**: thẻ "Việc tiếp theo" (`nextStepOf`) giữ một thao tác chính; "Người làm bài" là bốn cột Chưa có bài → Đang làm → Đã nộp → Đã chấm (`PeopleFlow`), giao bài ngay dưới cột đầu ("Giao bài cho N người"), người trượt sang cột kế sau khi giao (FLIP lệch 30 ms). Công bố là nút cạnh thao tác chính khi đã đủ điều kiện; sau khi công bố các ô đổi màu lần lượt. Thẻ "Bài đánh giá" không còn nút chính trùng với "Việc tiếp theo": chưa có bài thì ẩn, có bài thì chỉ "Sửa bài" / "Xem bài".
- **SHR-09 Chấm bài**: đầu trang một dòng (tên, trạng thái, vị trí, ngày nộp, hạn chấm) và dải "Chấm x/y" có chấm tròn cho từng bài, mũi tên trước / sau. Phím J / K sang bài sau / trước, Ctrl+Enter hoàn tất, "?" mở bảng phím. "Tóm tắt bài làm" (`answerFact`: số câu đúng, số chữ chỉ khi trả lời bằng chữ, số file, độ dài bản ghi, "Bỏ trống") khi chưa có gợi ý AI; bấm một dòng để tới khối đó. Kết luận Đạt / Chưa đạt là hai ô lớn; chấm xong hiện bản đã chấm và "Sửa kết luận".
- **SHR-08 Soạn bài**: nút chính luôn là "Giao bài"; khi bài chưa đủ có thêm "Còn N chỗ cần sửa", mỗi lần bấm mở chỗ tiếp theo và khối đó chớp viền hai lần. Khối đổi chỗ trượt 200 ms. "Lấy câu hỏi từ khóa học" báo trước khi chưa học xong khóa nào; hộp thoại chỉ liệt kê khóa đã học xong, khóa chưa học gom vào một dòng xám. Màn bắt đầu 3 + 3 ô (một hàng 6 ô từ 1180 px khung), "Bài trống" là ô thứ sáu. "Xem như nhân viên" dùng bảng màu trang nhân viên (`pas-page--me`).
- **Giao diện tối của vỏ trưởng phòng**: màu nhấn ở đó sáng (#9dddeb), nên chữ trên màu nhấn dùng `--pas-on-accent` (lấy `--ent-on-primary`), dấu trên màu Đạt / lỗi dùng `--pas-on-tone`.

Đã kiểm tra trên trình duyệt ở 1440, 1024, 566 và 375 px, sáng và tối; ảnh ở `docs/ui-redesign/post-assessment/after/` (`mg15-*`, `mg17-*`, `shr08-*`, `shr09-*`). 115 test của tính năng đều qua.

Còn lại: Phase 5 (rà soát).

### 11.5 Đã làm (Phase 4, ngày 20/12)

Nhân viên, vỏ Pulse (sáng, không có giao diện tối). Ảnh trước ở `docs/ui-redesign/post-assessment/before/em17-before.jpg`, `em18-intro-before.jpg`; ảnh sau ở `after/em17-tickets.jpg`, `em17-tickets-done.jpg`.

- **EM-17**: mỗi bài là một phiếu (`PaperTicket`). Cuống trái ngăn bằng đường răng cưa (CSS `mask`, bóng đổ bằng `drop-shadow` để bóng theo hình khuyết), có vòng đếm ngày (`TicketRing`: cung là phần thời gian còn lại, hổ phách từ 2 ngày trước hạn), quá hạn có dấu đồng hồ đỏ, đã nộp có dấu ✓. Thân phiếu: tên bài, chấm "Mới" (không nhấp nháy), đợt, các phần có chữ đi kèm; một nút duy nhất, cả phiếu là một liên kết. Phiếu đã nộp mang con dấu nghiêng −6° (Đã nộp / Đạt / Chưa đạt / Không nộp). Nhóm "Cần làm" và "Đã nộp" viết thường, có số đếm. Hover nhấc 2 px (120 ms). Khung chờ vẽ đúng hình phiếu. Dưới 470 px của khung (container query) cuống thu còn 92 px, nút xuống hàng dưới.
- **EM-01** (`MyAssessmentStrip`): phiếu thu nhỏ một dòng (vòng đếm, tên, hạn). Không xem được trên mock vì thiếu `GET /me/pulse/overview`; chỉ có test.
- **EM-18 trước khi làm**: các phần của bài thành thẻ theo thứ tự kèm một câu việc phải làm (`KIND_HINT`), hai dòng ngắn về hạn và nộp một lần (câu "Làm nhiều lần được" đã đổi), `DeviceCheck` cho bài có ghi âm hoặc quay: bật thử 5 giây, hình camera, thanh mức âm, kết quả nghe thấy / không nghe thấy / bị chặn.
- **EM-18 khi làm**: `WorkRoad` thay danh sách bước: mỗi phần là một trạm trên đường dọc, xong tô xanh, phần đang xem có vòng (`useActiveBlock`, IntersectionObserver), phần còn thiếu có "!" sau lần bấm nộp đầu tiên, cờ cuối đường chuyển xanh khi đủ. Dưới 1000 px đường nằm ngang trong thanh dính ở đáy. Dòng "Đã lưu trên máy này lúc hh:mm" với dấu ✓ vẽ nét 200 ms mỗi lần lưu.
- **Khoảnh khắc**: nộp xong, con dấu "Đã nộp" rơi xuống đầu trang (260 ms, chỗ duy nhất vượt nhẹ ≤ 3 %); lần đầu mở kết quả đã công bố, con dấu Đạt / Chưa đạt rơi một lần (cờ `dt-assessment-seen:{user}:{bài}` trong localStorage) rồi nhận xét hiện ra. Làm ít hơn kế hoạch: đường làm bài không chạy nốt tới cờ trước khi đóng dấu.
- Mock: `handlers/assessment-papers.ts` trả `result` sau khi công bố (trước đó mock không có nên không xem được kết quả).
- Test: `employee-pages.test.tsx` (vòng đếm, thiết bị, con dấu, đường làm bài); `paper-pages.test.tsx` theo nhãn mới. Reduced motion: đủ nhánh trong `post-assessment-me.css` (chỉ kiểm bằng code).

Còn lại: Phase 5 (rà soát).
