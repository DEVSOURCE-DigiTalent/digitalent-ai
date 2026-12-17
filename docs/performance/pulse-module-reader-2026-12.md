# `PulseModuleReader`: đếm câu hỏi ôn tập bằng một phép nhóm (2026-12-17)

Điểm nóng của câu #1 trong `query-plans-2026-12.md` (54% tổng thời gian SQL khi đo tải). Tài liệu này ghi điều đã đổi, kết quả đo thật, và những gì **chưa** chứng minh được. Số nào chưa đo thì ghi "chưa đo".

## Kết luận

1. **Thời gian của câu #1 giảm mạnh và ổn định**: trung bình mỗi lần gọi từ 4,9–17,9 ms (các lượt không nhiễu nặng) xuống 0,63–1,6 ms; trong các lượt máy yên, giảm khoảng 5 đến 12 lần. Trong hai lượt `module-quiz` yên nhất, tổng thời gian câu #1 là 197 360 và 195 679 ms trước, 17 889 và 17 349 ms sau (-91%); tổng thời gian SQL cả lượt giảm 55% (326 368 và 324 225 → 148 205 và 144 290 ms) trong khi số yêu cầu xử lý không giảm (16 333 và 16 447 → 16 933 và 16 883).
2. **Số lần gọi KHÔNG giảm**: vẫn một lần cho mỗi yêu cầu của người học (số lần gọi ≈ số yêu cầu; 16 373 và 16 487 lần trước, 16 973 và 16 923 lần sau, tùy số yêu cầu mà k6 đẩy được). Đây không phải N+1: mỗi yêu cầu chỉ chạy câu này một lần, chi phí nằm ở mỗi lần gọi (72 lần quét tuần tự `questions` bên trong một câu). Giảm số lần gọi cần bỏ qua truy vấn hoặc lưu đệm, hai hướng này **chưa làm**, lý do ở mục "Vì sao không làm hơn".
3. **Kết quả API không đổi.** Test mới trên PostgreSQL thật (đã xanh cả trên bản cũ làm mốc lẫn bản mới) và toàn bộ `dotnet test`: 1 471 đạt, 0 lỗi, 10 bỏ qua (bỏ qua có từ trước, ví dụ `ClipSequenceRendererTests`; không liên quan).
4. **p95 của API không chứng minh được là cải thiện**, vì máy đo nhiễu hơn mức chênh cần thấy (mục "Độ tin cậy"). Hai lượt `module-quiz` yên nhất cho p95 288,7 và 308,6 ms (sau) so với 336,6 và 327,4 ms (trước): thấp hơn 6 đến 14%, cùng cỡ với độ lệch giữa các lần. Với `pulse-overview` **không có lượt "sau" nào đủ yên để so**, nên không kết luận.

## Đã đổi gì

`backend/src/DigiTalent.Application/UseCases/Pulse/Common/PulseModuleReader.cs`, phần đọc bài ôn tập (`quizzes`). Trước: với mỗi bài ôn tập, hai truy vấn con tương quan, `QuestionCount` (đếm `assessment_questions`) và `FinalCount` (nối `questions`, lọc `is_final_quiz`). Truy vấn con thứ hai quét tuần tự cả bảng `questions` một lần cho mỗi bài (72 lần mỗi yêu cầu: `Seq Scan on questions q ... loops=72`). Sau: một phép nhóm theo `assessment_id` nối `questions`, tính cả hai số một lần, rồi `LEFT JOIN` vào `assessments`:

```sql
SELECT a.id AS "Id", a.module_id AS "ModuleId", a.version_no AS "VersionNo", t."Total" AS "QuestionCount", t."Final" AS "FinalCount"
FROM assessments AS a
LEFT JOIN (
    SELECT a0.assessment_id AS "AssessmentId", count(*)::int AS "Total", count(*) FILTER (WHERE q.is_final_quiz)::int AS "Final"
    FROM assessment_questions AS a0
    INNER JOIN questions AS q ON a0.question_id = q.id
    GROUP BY a0.assessment_id
) AS t ON a.id = t."AssessmentId"
WHERE a.module_id IS NOT NULL AND a.module_id = ANY (@moduleIds) AND a.assessment_type = 'QUIZ' AND a.status = 'PUBLISHED'
```

Không đổi chỉ mục, không đổi DTO. Bài chưa có câu nào không có dòng ở phép nhóm, `LEFT JOIN` trả NULL, mã đổi về 0 (như `Count` của bản cũ). Công thức `QuizQuestionCount` / `QuizTotalQuestionCount` giữ nguyên.

Kế hoạch mới (`EXPLAIN (ANALYZE, BUFFERS)` trên `digitalent_pmr_load`, cùng 77 mô đun; lần chạy 0,96 ms):

```
 Hash Right Join  (cost=66.49..68.74 rows=8 width=44) (actual time=0.672..0.710 rows=77 loops=1)
   Hash Cond: (a0.assessment_id = a.id)
   Buffers: shared hit=41
   InitPlan 1 (returns $0)
     ->  Seq Scan on course_modules  (rows=77)   Buffers: shared hit=5
   ->  HashAggregate  (cost=55.18..56.39 rows=81 width=24) (actual time=0.536..0.548 rows=81 loops=1)
         Group Key: a0.assessment_id
         ->  Hash Join  (rows=520)  Hash Cond: (a0.question_id = q.id)
               ->  Seq Scan on assessment_questions a0  (rows=520)
               ->  Hash -> Seq Scan on questions q  (rows=520)
   ->  Hash -> Seq Scan on assessments a  (rows=77)  Rows Removed by Filter: 5
 Planning Time: 3.683 ms
 Execution Time: 0.963 ms
```

`questions` được đọc **một** lần (không còn `loops=72`). Số buffer của truy vấn: 2 412 lần trúng bộ nhớ đệm ở bản cũ, 41 ở bản mới (số đếm này không phụ thuộc nhiễu của máy).

## Ai gọi `PulseModuleReader`, ai cần gì

| Nơi gọi | Tải gì | Dùng số câu hỏi không |
|---|---|---|
| `PulseLearnerReader.LoadForAsync` (nền của `GetPulseOverview`, `GetPulsePractice`, `GetPulseOutcome(s)`, và mọi use case một khóa qua `PulseCourseWorkspace.ResolveAsync`: khóa, mô đun, nộp quiz, đã xem trang, bài cuối khóa, bài đầu vào) | mô đun của **mọi khóa trong danh mục** của tổ chức cộng khóa đang học | `QuizTotalQuestionCount` cho `PulseSkipTest.Offered` của từng khóa chưa học (trạng thái bài đầu vào hiện ở tổng quan); `QuizQuestionCount` chỉ ở `GetPulseCourse` / `GetPulseModule` (một khóa, một mô đun) |
| `TrialAssessmentPaper` | mô đun của các khóa ở danh mục | chỉ `QuizAssessmentId` |
| `CourseRelearn` | khóa cũ và khóa mới của một thay đổi nội dung | không |
| `EnterpriseResearch` | một khóa, có nội dung | không |
| `DemoCaseStudySeeder` | khóa đã xuất bản (nạp dữ liệu mẫu) | không |

Tổng quan cần mô đun của cả danh mục (mỗi khóa hiện danh sách mô đun, tiến độ, trạng thái bài đầu vào); các yêu cầu một khóa chỉ dùng một khóa nhưng vẫn tải cả danh mục. Đó là chỗ còn lãng phí, xem mục sau.

## Kết quả đo

### Điều kiện

- Máy và công cụ như `load-test-2026-12.md` (i5-10300H 4 nhân, 8 GB, Windows 11, k6 từ image `grafana/k6`, 50 người dùng ảo, 0 → 50 trong 1 phút, giữ 3 phút, giảm 15 giây). API bản **Release** (`dotnet publish -c Release`), môi trường Development, cổng 5100 (cổng 5000 là API của checkout khác, không đụng tới), PostgreSQL 16 trong Docker.
- Cơ sở dữ liệu `digitalent_pmr_load`: bản sao của `digitalent_load` (`pg_dump`), 209 người dùng, 82 `assessments`, 520 dòng `questions` và `assessment_questions`, 25 000 `audit_logs`. Trước **mỗi lượt**: `reset-learning.sql` rồi `seed.sql`, đặt lại `pg_stat_statements` cho riêng cơ sở dữ liệu này.
- Hai bản build từ cùng mã, chỉ khác `PulseModuleReader.cs`: "trước" từ commit `9f9696b6`, "sau" từ cây làm việc. Tệp kết quả của k6 ghi commit `9f9696b6` cho cả hai vì `run.sh` đọc commit đầu nhánh; nhãn đúng là cột "Bản" ở dưới.
- Thứ tự xen kẽ để triệt tiêu trôi dạt: vòng 1 trước, sau, sau, trước; vòng 2 sau, trước, trước, sau; vòng 3 (chỉ `pulse-overview`) trước, sau, sau, trước. Số lượt: `module-quiz` 4 mỗi bên, `pulse-overview` 6 mỗi bên.

### Bảng đầy đủ (mọi lượt, kể cả lượt nhiễu)

Cột "`DISCARD ALL` TB" là **thước đo nhiễu** phía PostgreSQL: một câu rẻ, không đổi giữa hai bản; tăng gấp đôi trở lên nghĩa là máy đang bận. Lượt 1 và 2 thuộc vòng 1, lượt 3 và 4 thuộc vòng 2, lượt 5 và 6 thuộc vòng 3 (chỉ `pulse-overview`). Thời gian tính bằng ms.

#### `module-quiz`

| Lượt | Bản | p50 | p95 | p99 | Yêu cầu (/giây) | Câu #1: lần gọi | TB | Tổng | % tổng SQL | Tổng SQL | `DISCARD ALL` TB |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| 1 | trước | 359,2 | 616,8 | 869,7 | 13 363 (46,5) | 13 403 | 17,85 | 239 294 | 59% | 405 307 | 0,042 |
| 1 | sau | 715,1 | 2 932,7 | 8 158,2 | 7 851 (26,6) | 7 891 | 1,62 | 12 793 | 10% | 127 026 | 0,047 |
| 2 | sau | 425,6 | 1 504,6 | 3 258,3 | 11 172 (38,4) | 11 212 | 1,63 | 18 299 | 11% | 168 083 | 0,048 |
| 2 | trước | 1 392,2 | 5 694,3 | 8 655,8 | 5 220 (12,3) | 5 260 | 24,28 | 127 718 | 48% | 265 004 | 0,075 |
| 3 | sau | 168,1 | **288,7** | 346,0 | 16 933 (60,7) | 16 973 | 1,05 | 17 889 | 12% | 148 205 | 0,024 |
| 3 | trước | 187,1 | **336,6** | 399,0 | 16 333 (58,4) | 16 373 | 12,05 | 197 360 | 60% | 326 368 | 0,025 |
| 4 | trước | 181,1 | **327,4** | 398,2 | 16 447 (57,8) | 16 487 | 11,87 | 195 679 | 60% | 324 225 | 0,025 |
| 4 | sau | 158,4 | **308,6** | 387,1 | 16 883 (60,6) | 16 923 | 1,02 | 17 349 | 12% | 144 290 | 0,023 |

Lượt 3 và 4 (in đậm) là hai lượt yên (`DISCARD ALL` 0,023 đến 0,025, bằng nhau giữa hai bản); chỉ nên so p95 giữa chúng. Lượt 1 "sau", lượt 2 cả hai bản: máy nhiễu hoặc chậm đột ngột, p95 vọt lên 1,5 đến 5,7 giây và số yêu cầu tụt, kể cả ở bản "trước" (lượt 2: 5 694 ms). Các lượt này giữ ở bảng để không giấu số, nhưng **không dùng để kết luận về p95**.

#### `pulse-overview`

| Lượt | Bản | p50 | p95 | p99 | Yêu cầu (/giây) | Câu #1: lần gọi | TB | Tổng | % tổng SQL | Tổng SQL | `DISCARD ALL` TB |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| 1 | trước | 90,2 | 190,5 | 286,5 | 6 848 (26,3) | 6 798 | 7,48 | 50 833 | 68% | 74 816 | 0,015 |
| 1 | sau | 76,3 | 140,7 | 201,9 | 6 906 (26,5) | 6 856 | 0,63 | 4 332 | 16% | 26 357 | 0,014 |
| 2 | sau | 105,9 | 379,8 | 667,0 | 6 627 (25,0) | 6 577 | 0,87 | 5 749 | 16% | 35 117 | 0,020 |
| 2 | trước | 597,2 | 2 524,6 | 5 151,2 | 4 663 (17,5) | 4 613 | 21,28 | 98 179 | 59% | 165 159 | 0,073 |
| 3 | sau | 101,2 | 360,8 | 562,1 | 6 694 (25,4) | 6 644 | 0,76 | 5 034 | 16% | 31 885 | 0,018 |
| 3 | trước | 58,6 | 101,4 | 131,3 | 7 016 (27,0) | 6 966 | 4,91 | 34 171 | 67% | 51 214 | 0,010 |
| 4 | trước | 58,2 | 107,2 | 142,2 | 6 980 (26,8) | 6 930 | 4,86 | 33 684 | 66% | 50 853 | 0,010 |
| 4 | sau | 177,4 | 402,6 | 681,5 | 6 418 (24,5) | 6 368 | 1,05 | 6 710 | 16% | 41 128 | 0,026 |
| 5 | trước | 1 746,4 | 4 330,7 | 9 954,1 | 3 033 (11,7) | 2 983 | 17,22 | 51 358 | 63% | 81 892 | 0,035 |
| 5 | sau | 1 876,6 | 5 332,1 | 8 007,4 | 2 959 (10,9) | 2 909 | 1,63 | 4 729 | 15% | 32 193 | 0,038 |
| 6 | sau | 784,5 | 1 522,8 | 2 486,4 | 4 669 (17,4) | 4 619 | 1,25 | 5 773 | 14% | 40 002 | 0,033 |
| 6 | trước | 472,8 | 2 933,4 | 6 420,7 | 4 586 (17,4) | 4 536 | 15,31 | 69 461 | 67% | 103 468 | 0,032 |

Số lần gọi câu #1 xấp xỉ số yêu cầu (chênh vài chục do các lệnh trong `setup()`); không có lượt nào chạy câu này nhiều hơn một lần cho mỗi yêu cầu.

Mốc cũ (`load-test-2026-12.md`): `pulse-overview` p95 150,7 ms; `module-quiz` p95 652,3 ms (lần khác 457 ms).

### So sánh gọn

| Chỉ tiêu | Trước | Sau |
|---|---|---|
| Câu #1, TB mỗi lần, `module-quiz` (lượt yên 3 và 4) | 12,05 và 11,87 ms | 1,05 và 1,02 ms |
| Câu #1, TB mỗi lần, `pulse-overview` (lượt yên 3 và 4 của bản trước; mọi lượt bản sau) | 4,91 và 4,86 ms | 0,63 đến 1,63 ms |
| Câu #1, tổng mỗi lượt, `module-quiz` (lượt yên) | 197 360 và 195 679 ms (60% tổng SQL) | 17 889 và 17 349 ms (12%) |
| Câu #1, tổng mỗi lượt, `pulse-overview` | 33 684 đến 50 833 ms (66 đến 68%, lượt không nhiễu nặng) | 4 332 đến 6 710 ms (14 đến 16%) |
| Số lần gọi câu #1 mỗi yêu cầu | 1 | 1 |
| Buffer của câu (một lần chạy, 77 mô đun) | 2 412 | 41 |

### Phép đo phụ, cùng phiên (ít nhiễu hơn vì hai bản chạy xen kẽ)

- **PostgreSQL, `EXPLAIN ANALYZE` xen kẽ 15 lần** cũ/mới trên cùng cơ sở dữ liệu, cùng 77 mô đun: trung vị **27,2 ms** (nhỏ nhất 8,8, lớn nhất 38,5) so với **1,9 ms** (1,3 đến 12,8). Máy lúc đó đang bận (cũ trung vị 27 ms, trong khi `query-plans-2026-12.md` đo 3,3 ms lúc máy rảnh), nên đọc tỷ lệ chứ không đọc số tuyệt đối. Hai tập kết quả giống nhau: 77 dòng, `EXCEPT` hai chiều đều ra 0 dòng. Số liệu: `results/2026-12-17/pulse-module-reader/ab-explain-old-new.txt`.
- **Từ mã C# (EF Core, bản Debug, một kết nối, 200 lượt xen kẽ)**, đo cả dịch truy vấn, chạy và đọc kết quả: truy vấn cũ trung vị **6,37 ms** (p90 8,26), truy vấn mới **3,08 ms** (p90 3,87). `LoadModulesAsync` đầy đủ bản mới (4 truy vấn) trung vị 8,53 ms. Bản đo này là test tạm, đã xóa, chưa commit. Nó cho thấy phía mã (EF) không thêm chi phí đáng kể: mức giảm đầu-cuối nhỏ hơn mức giảm phía PostgreSQL vì phần dịch truy vấn và đọc kết quả của EF không đổi.
- **Một người dùng gọi tuần tự (`GET /me/pulse/overview`, 300 lần mỗi lượt)**: **không dùng được**. Chạy 5 trong 8 lượt rồi dừng vì máy nhiễu (trung vị 119 đến 440 ms cho cùng một API). Chỉ còn câu SQL mỗi lượt đáng tin: 7,10 ms (trước), 0,85 và 0,70 ms (sau) ở ba lượt đầu; 16,2 và 15,8 ms ở hai lượt "trước" sau, khi máy đã nhiễu. Số liệu: `single-user-*.{jsonl,txt}`.

## Độ tin cậy và giới hạn

- **Máy đo bị nhiễu bởi các việc khác chạy cùng lúc** (trình duyệt, máy ảo WSL của Docker lúc đó dùng khoảng hai nhân, và có dấu hiệu các phiên làm việc khác cũng build hoặc chạy trên cùng máy). Nhiễu theo từng đợt: cùng một câu SQL `DISCARD ALL` chạy 0,010 đến 0,075 ms tùy lượt, câu #1 bản cũ 4,86 đến 24,3 ms. Vì vậy mọi so sánh p95 trong báo cáo chỉ đọc trong các lượt cùng mức nhiễu.
- **p95 của `pulse-overview`: chưa kết luận.** Hai lượt "sau" ở vòng 2 và các lượt vòng 3 đều chậm hơn lượt "trước" yên (360 và 403 ms so với 101 và 107 ms), dù câu #1 rẻ hơn 4 đến 6 ms mỗi yêu cầu. Phép đo đầu-cuối từ mã ở mục trên cho thấy mã mới không chậm hơn, nên tôi cho đó là nhiễu, nhưng **chưa chứng minh được**: chưa có lượt "sau" nào đo lúc máy yên như lượt 3 và 4 "trước". Mức giảm có thể kỳ vọng ở `pulse-overview` chỉ khoảng 4 đến 6 ms trên p50 58 đến 90 ms, nằm dưới độ lệch giữa các lần đo. Cần đo lại trên máy rảnh.
- **p95 của `module-quiz`**: 288,7 và 308,6 ms (sau) so với 336,6 và 327,4 ms (trước), lượt yên. Mức giảm câu #1 khoảng 11 ms mỗi yêu cầu trên p50 khoảng 170 ms, tức cỡ 6%, khớp với chênh lệch quan sát được, nhưng hai cặp lượt không đủ để loại độ lệch giữa các lần đo.
- Các giới hạn cũ của `load-test-2026-12.md` vẫn đúng: Development, không qua nginx, mỗi kịch bản chạy riêng, chỉ 50 người dùng ảo, chưa đo CPU/RAM.
- **Phép nhóm đọc mọi dòng `assessment_questions` một lần** (không giới hạn theo các bài đang cần), nên chi phí tăng theo cỡ bảng đó (520 dòng hiện tại, dưới 1 ms). Bản cũ cũng tăng theo cỡ bảng nhưng nhanh hơn nhiều theo số bài nhân số câu (quét `questions` cho mỗi bài). Nếu bảng lên hàng chục nghìn dòng, giới hạn phép nhóm theo các bài ôn tập đang cần (hai truy vấn: lấy bài trước, đếm theo `AssessmentId IN (...)`). Chưa đo ở quy mô đó.
- Cơ sở dữ liệu đo là bản sao của cơ sở dữ liệu của Task 1 có 520 dòng `questions` (tài liệu kế hoạch ghi 450); tập đo có thể đã được nạp thêm sau đó, không kiểm tra thêm.

## Vì sao không làm hơn

- **Không lưu đệm theo phiên bản danh mục.** Số câu của một bài ôn tập đổi khi tác giả sửa bộ câu hỏi, khi nền tảng xuất bản bản mới của khóa, khi doanh nghiệp áp dụng bản R&D, hoặc khi seed chạy; các đường ghi này rải ở nhiều use case và không có một chỗ vô hiệu hóa an toàn. Lưu đệm sai cho người học thấy số câu sai hoặc, tệ hơn, `PulseSkipTest.Offered` sai. Chưa làm.
- **Không giới hạn phép đếm theo khóa đang mở.** `PulseModuleInfo` không đổi (init-only) và các use case một khóa tìm khóa theo ba đường dự phòng (mã khóa, khóa của lượt học, khóa trong danh mục); truyền "khóa đang mở" xuống đây dễ làm một khóa bị đếm 0 mà không báo lỗi. Tổng quan thì cần số câu của nhiều khóa (`Offered`). Việc này còn lại như một hướng tiếp, có thể tách thành tham số `LoadModulesAsync(..., countFor)` có test từng use case.
- Câu `lessons` (câu #2, 7,4%) vẫn tải trang học của mọi khóa ở mọi yêu cầu, kể cả khóa người học chưa mở. Không đổi vì `Slides` của khóa chưa mở có thể được `GetPulseCourse` dùng; việc đánh giá riêng.

## Kiểm chứng

- Test mới `backend/tests/DigiTalent.Tests/Pulse/PulseModuleReaderPostgresTests.cs` (4 test, PostgreSQL thật, mỗi test chạy trong giao dịch được hoàn tác): số câu theo từng hình dạng bài ôn tập (chỉ câu ôn; lẫn câu cuối khóa; chỉ câu cuối khóa; không câu nào; hai bản đã xuất bản lấy bản mới; chỉ bản nháp hoặc không phải QUIZ; mô đun đã lưu trữ), một câu hỏi dùng chung giữa hai khóa không đếm lẫn, và **so từng mô đun với bản cũ giữ nguyên làm chuẩn** (`LegacyCountsAsync`, hai truy vấn con như cũ). Cả 4 test **xanh trên bản cũ** (chạy trước khi sửa, làm mốc) và **xanh trên bản mới**. Lần đầu chạy bản mới, test bắt được một lỗi dịch truy vấn (`Nullable object must have a value` khi `LEFT JOIN` trả NULL cho bài không có câu nào); đã sửa bằng cách đọc ra `int?`.
- Toàn bộ `dotnet test`: **1 471 đạt, 0 lỗi, 10 bỏ qua** (với `DIGITALENT_TEST_POSTGRES_CONNECTION` trỏ cơ sở dữ liệu `digitalent_pulsemod_test`).

Chạy lại test:

```bash
export DIGITALENT_TEST_POSTGRES_CONNECTION="Host=127.0.0.1;Port=55433;Database=digitalent_pulsemod_test;Username=digitalent_app;Password=..."
dotnet test backend/tests/DigiTalent.Tests --filter "FullyQualifiedName~PulseModuleReaderPostgresTests"
```

Chạy lại đo tải: theo `scripts/loadtest/README.md`, trên bản sao cơ sở dữ liệu có tên kết thúc `_load` (xem thêm: các bản API "trước" và "sau" dựng bằng `dotnet publish -c Release`, chạy lần lượt ở cổng 5100).

Số liệu gốc (nhật ký k6, thống kê `pg_stat_statements` của từng lượt, phép đo phụ): `scripts/loadtest/results/2026-12-17/pulse-module-reader/`. Tệp JSON đầy đủ của k6 không lưu (quá nặng so với nhật ký).
