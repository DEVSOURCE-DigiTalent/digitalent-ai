# Kế hoạch truy vấn và chỉ mục (2026-12-17)

Đo bằng `EXPLAIN (ANALYZE, BUFFERS)` trên cơ sở dữ liệu đo tải của Task 1 (`digitalent_load`). Điều kiện máy và dữ liệu: `docs/performance/load-test-2026-12.md`. PostgreSQL 16 trong Docker, dữ liệu: 200 người dùng, 25 000 `audit_logs` (tất cả cùng một tổ chức, trường hợp xấu nhất cho bộ lọc theo tổ chức), 50 000 `proctoring_events`, 77 mô đun.

## Kết luận

1. **Thêm một chỉ mục, thay một chỉ mục:** `audit_logs (organization_id, created_at DESC)` (migration `AddPerformanceIndexes`) thay chỉ mục khóa ngoại một cột `ix_audit_logs_organization_id` (EF tự bỏ vì chỉ mục mới bắt đầu bằng cùng cột). Danh sách nhật ký của tổ chức trang 1: **33 ms → 0,24 ms**; "hoạt động gần đây" của tổng quan Owner: **29 ms → 0,36 ms**; trang sâu (trang 500): 125 ms → 18 ms. Chèn hàng loạt vào `audit_logs` chậm thêm **+1,0%** (dưới ngưỡng 10% của plan).
2. **Không thêm chỉ mục nào khác.** Mọi câu trong top 10 theo tổng thời gian chỉ quét tuần tự các bảng từ 24 đến 450 dòng; kế hoạch đó đúng, chỉ mục sẽ không giúp gì.
3. **Điểm nóng thật nằm ở mã, không phải chỉ mục.** Một câu SQL của `PulseModuleReader` chiếm **54%** tổng thời gian truy vấn trong lúc đo tải (xem phần "Top 10"). Đây là việc tách riêng, chưa sửa trong task này.

## Cách thu thập

`pg_stat_statements` bật cho container đo tải (`shared_preload_libraries`, `track = all`, `log_min_duration_statement = 100`), xóa thống kê, chạy ba kịch bản của Task 1 đủ 4 phút (`pulse-overview`, `owner-dashboard`, `module-quiz`), rồi lấy top theo `total_exec_time`. Hai báo cáo của Owner được đo riêng: xóa thống kê, gọi từng điểm cuối 5 lần, liệt kê câu SQL sinh ra. Mỗi thời gian "trung vị" ở dưới là trung vị của 9 lần `EXPLAIN ANALYZE` liên tiếp (số liệu máy dao động mạnh giữa các lần, nên luôn kèm khoảng nhỏ nhất đến lớn nhất khi cần).

## Top 10 câu SQL theo tổng thời gian

Tổng thời gian của mọi câu: 392 960 ms trên 99 câu khác nhau. Không có truy vấn nào trên `audit_logs` hay `proctoring_events` trong tải này.

| # | Câu SQL (rút gọn) | Lần gọi | TB (ms) | Tổng (ms) | Tỷ trọng |
|--:|---|--:|--:|--:|--:|
| 1 | `assessments` + đếm `assessment_questions` / câu hỏi cuối khóa theo từng mô đun (`PulseModuleReader`) | 22 285 | 9,51 | 211 952 | 54% |
| 2 | `lessons` theo danh sách mô đun | 22 285 | 1,30 | 29 011 | 7,4% |
| 3 | `DISCARD ALL` (Npgsql đặt lại kết nối khi trả về nhóm) | 1 063 710 | 0,02 | 26 003 | 6,6% |
| 4 | `INSERT INTO assessment_answers` | 15 438 | 0,95 | 14 680 | 3,7% |
| 5 | `courses` nối `course_competencies`, `competencies` | 32 715 | 0,37 | 12 168 | 3,1% |
| 6 | `course_modules` theo danh sách khóa | 22 285 | 0,42 | 9 402 | 2,4% |
| 7 | `role_permissions` nối `roles`, `permissions` (kiểm quyền) | 32 625 | 0,26 | 8 533 | 2,2% |
| 8 | `position_requirement_items` nối `competencies` | 49 785 | 0,13 | 6 542 | 1,7% |
| 9 | `assessment_questions` nối `questions` (bộ câu hỏi) | 14 943 | 0,39 | 5 814 | 1,5% |
| 10 | `position_requirement_sets` nối `position_requirement_items` | 22 285 | 0,18 | 4 106 | 1,0% |

Số liệu từ lần chạy đủ 4 phút. Hình dạng kế hoạch của từng câu (lấy bằng `EXPLAIN (GENERIC_PLAN)` ở lần chạy rút gọn sau đó, vì lần đủ đã bị xóa thống kê) cho thấy chỉ có quét tuần tự bảng nhỏ và `Bitmap Index Scan` trên khóa chính:

```
### #1  (lần gọi, trung bình ms, tổng ms) = 2571 15.34 39432
SELECT a.id AS "Id", a.module_id AS "ModuleId", a.version_no AS "VersionNo", (
 SELECT count(*)::int
 FROM assessment_questions AS a0
 WHERE a0.assessment_id = a.id) AS "QuestionCount", (
 SELECT count(*)::int
 FROM assessment_questions AS a1
 INNER JOIN quest
Seq Scan on assessments a  (cost=0.00..145.07 rows=3 width=44)
  Filter: ((module_id IS NOT NULL) AND ((assessment_type)::text = $2) AND ((status)::text = $3) AND (module_id = ANY ($1)))
  SubPlan 1
    ->  Aggregate  (cost=9.68..9.69 rows=1 width=4)
          ->  Bitmap Heap Scan on assessment_questions a0  (cost=4.32..9.66 rows=6 width=0)
                Recheck Cond: (assessment_id = a.id)
                ->  Bitmap Index Scan on pk_assessment_questions  (cost=0.00..4.32 rows=6 width=0)
                      Index Cond: (assessment_id = a.id)
  SubPlan 2
    ->  Aggregate  (cost=36.95..36.96 rows=1 width=4)
          ->  Nested Loop  (cost=4.32..36.95 rows=1 width=0)
                Join Filter: (a1.question_id = q.id)
                ->  Seq Scan on questions q  (cost=0.00..27.21 rows=1 width=16)
                      Filter: is_final_quiz
                ->  Bitmap Heap Scan on assessment_questions a1  (cost=4.32..9.66 rows=6 width=16)
                      Recheck Cond: (assessment_id = a.id)
                      ->  Bitmap Index Scan on pk_assessment_questions  (cost=0.00..4.32 rows=6 width=0)
                            Index Cond: (assessment_id = a.id)

### #2  (lần gọi, trung bình ms, tổng ms) = 2571 1.76 4537
SELECT l.id AS "Id", l.module_id AS "ModuleId", l.title AS "Title", l.lesson_type AS "LessonType", $2 AS "ContentBody", l.estimated_minutes AS "EstimatedMinutes"
 FROM lessons AS l
 WHERE l.module_id = ANY ($1) AND l.status = $3
 ORDER BY l.sort_order, l.title
Sort  (cost=31.32..31.39 rows=28 width=154)
  Sort Key: sort_order, title
  ->  Seq Scan on lessons l  (cost=0.00..30.65 rows=28 width=154)
        Filter: (((status)::text = $3) AND (module_id = ANY ($1)))

### #3  (lần gọi, trung bình ms, tổng ms) = 2400 1.37 3276
INSERT INTO assessment_answers (id, answer_text, attempt_id, created_at, is_correct, points_awarded, question_id, selected_option_id, updated_at)
 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) 
Insert on assessment_answers  (cost=0.00..0.01 rows=0 width=0)
  ->  Result  (cost=0.00..0.01 rows=1 width=127)

### #4  (lần gọi, trung bình ms, tổng ms) = 3909 0.47 1845
SELECT c.organization_id AS "OrganizationId", c.id AS "Id", c.code AS "Code", c.title AS "Title", c.description AS "Description", c.purpose AS "Purpose", c.estimated_duration_minutes AS "EstimatedDurationMinutes", c.version_no AS "VersionNo", c1.category_id AS
Hash Join  (cost=3.14..5.26 rows=39 width=169)
  Hash Cond: (c0.competency_id = c1.id)
  ->  Hash Join  (cost=1.60..3.59 rows=39 width=169)
        Hash Cond: (c0.course_id = c.id)
        ->  Seq Scan on course_competencies c0  (cost=0.00..1.75 rows=75 width=34)
        ->  Hash  (cost=1.48..1.48 rows=10 width=151)
              ->  Seq Scan on courses c  (cost=0.00..1.48 rows=10 width=151)
                    Filter: (((status)::text = $2) AND (organization_id = ANY ($1)))
  ->  Hash  (cost=1.24..1.24 rows=24 width=32)
        ->  Seq Scan on competencies c1  (cost=0.00..1.24 rows=24 width=32)

### #5  (lần gọi, trung bình ms, tổng ms) = 2571 0.61 1566
SELECT c.id AS "Id", c.course_id AS "CourseId", c.title AS "Title", c.description AS "Description", c.estimated_minutes AS "EstimatedMinutes"
 FROM course_modules AS c
 WHERE c.course_id = ANY ($1) AND c.status = $2
 ORDER BY c.sort_order, c.title 
Sort  (cost=7.79..7.87 rows=34 width=229)
  Sort Key: sort_order, title
  ->  Seq Scan on course_modules c  (cost=0.00..6.92 rows=34 width=229)
        Filter: (((status)::text = $2) AND (course_id = ANY ($1)))

### #6  (lần gọi, trung bình ms, tổng ms) = 3819 0.30 1150
SELECT DISTINCT p.code
 FROM role_permissions AS r
 INNER JOIN roles AS r0 ON r.role_id = r0.id
 INNER JOIN permissions AS p ON r.permission_id = p.id
 WHERE r0.code = ANY ($1) AND r0.status = $2 
HashAggregate  (cost=12.64..14.03 rows=139 width=21)
  Group Key: p.code
  ->  Hash Join  (cost=6.34..12.17 rows=191 width=21)
        Hash Cond: (r.permission_id = p.id)
        ->  Hash Join  (cost=1.21..6.53 rows=191 width=16)
              Hash Cond: (r.role_id = r0.id)
              ->  Seq Scan on role_permissions r  (cost=0.00..4.29 rows=229 width=32)
              ->  Hash  (cost=1.15..1.15 rows=5 width=16)
                    ->  Seq Scan on roles r0  (cost=0.00..1.15 rows=5 width=16)
                          Filter: (((status)::text = $2) AND ((code)::text = ANY ($1)))
        ->  Hash  (cost=3.39..3.39 rows=139 width=37)
              ->  Seq Scan on permissions p  (cost=0.00..3.39 rows=139 width=37)

### #7  (lần gọi, trung bình ms, tổng ms) = 5811 0.15 899
SELECT p.requirement_set_id AS "RequirementSetId", p.required_level AS "RequiredLevel", p.note AS "Note", c.category_id AS "CategoryId", c.code AS "Code"
 FROM position_requirement_items AS p
 INNER JOIN competencies AS c ON p.competency_id = c.id
 WHERE p.req
Hash Join  (cost=1.54..6.24 rows=96 width=71)
  Hash Cond: (p.competency_id = c.id)
  ->  Seq Scan on position_requirement_items p  (cost=0.00..4.41 rows=96 width=62)
        Filter: (requirement_set_id = ANY ($1))
  ->  Hash  (cost=1.24..1.24 rows=24 width=41)
        ->  Seq Scan on competencies c  (cost=0.00..1.24 rows=24 width=41)

### #8  (lần gọi, trung bình ms, tổng ms) = 1315 0.59 781
SELECT q.id AS "Id", q.content AS "Content", q.explanation AS "Explanation", q.is_final_quiz AS "IsFinalQuiz", a.sort_order AS "SortOrder"
 FROM assessment_questions AS a
 INNER JOIN questions AS q ON a.question_id = q.id
 WHERE a.assessment_id = $1
 ORDER BY 
Sort  (cost=38.40..38.42 rows=6 width=200)
  Sort Key: a.sort_order
  ->  Hash Join  (cost=9.74..38.32 rows=6 width=200)
        Hash Cond: (q.id = a.question_id)
        ->  Seq Scan on questions q  (cost=0.00..27.21 rows=521 width=196)
        ->  Hash  (cost=9.66..9.66 rows=6 width=20)
              ->  Bitmap Heap Scan on assessment_questions a  (cost=4.32..9.66 rows=6 width=20)
                    Recheck Cond: (assessment_id = $1)
                    ->  Bitmap Index Scan on pk_assessment_questions  (cost=0.00..4.32 rows=6 width=0)
                          Index Cond: (assessment_id = $1)

### #9  (lần gọi, trung bình ms, tổng ms) = 310 2.09 649
INSERT INTO assessment_attempts (id, assessment_id, attempt_no, created_at, enrollment_id, passed, score, scored_at, started_at, status, submitted_at, updated_at)
 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) 
Insert on assessment_attempts  (cost=0.00..0.01 rows=0 width=0)
  ->  Result  (cost=0.00..0.01 rows=1 width=185)

### #10  (lần gọi, trung bình ms, tổng ms) = 2571 0.24 613
SELECT c.id AS "CompetencyId", c.category_id AS "CategoryId", c.code AS "Code", c.name AS "Name", p0.required_level AS "RequiredLevel"
 FROM position_requirement_sets AS p
 INNER JOIN position_requirement_items AS p0 ON p.id = p0.requirement_set_id
 INNER JOIN
Hash Join  (cost=2.63..6.28 rows=21 width=91)
  Hash Cond: (p0.competency_id = c.id)
  ->  Hash Join  (cost=1.09..4.67 rows=21 width=20)
        Hash Cond: (p0.requirement_set_id = p.id)
        ->  Seq Scan on position_requirement_items p0  (cost=0.00..3.07 rows=107 width=36)
        ->  Hash  (cost=1.07..1.07 rows=1 width=16)
              ->  Seq Scan on position_requirement_sets p  (cost=0.00..1.07 rows=1 width=16)
                    Filter: ((job_position_id = $1) AND ((status)::text = $2))
  ->  Hash  (cost=1.24..1.24 rows=24 width=87)
        ->  Seq Scan on competencies c  (cost=0.00..1.24 rows=24 width=87)
```

### Câu #1 chi tiết

`EXPLAIN (ANALYZE, BUFFERS)` với toàn bộ 77 mô đun:

```
                                                                      QUERY PLAN                                                                      
------------------------------------------------------------------------------------------------------------------------------------------------------
 Seq Scan on assessments a  (cost=5.77..354.40 rows=8 width=44) (actual time=0.100..3.218 rows=72 loops=1)
   Filter: ((module_id IS NOT NULL) AND ((assessment_type)::text = 'QUIZ'::text) AND ((status)::text = 'PUBLISHED'::text) AND (module_id = ANY ($2)))
   Rows Removed by Filter: 5
   Buffers: shared hit=1596
   InitPlan 3 (returns $2)
     ->  Seq Scan on course_modules  (cost=0.00..5.77 rows=77 width=16) (actual time=0.002..0.010 rows=77 loops=1)
           Buffers: shared hit=5
   SubPlan 1
     ->  Aggregate  (cost=9.68..9.69 rows=1 width=4) (actual time=0.006..0.006 rows=1 loops=72)
           Buffers: shared hit=220
           ->  Bitmap Heap Scan on assessment_questions a0  (cost=4.32..9.66 rows=6 width=0) (actual time=0.004..0.004 rows=6 loops=72)
                 Recheck Cond: (assessment_id = a.id)
                 Heap Blocks: exact=76
                 Buffers: shared hit=220
                 ->  Bitmap Index Scan on pk_assessment_questions  (cost=0.00..4.32 rows=6 width=0) (actual time=0.003..0.003 rows=6 loops=72)
                       Index Cond: (assessment_id = a.id)
                       Buffers: shared hit=144
   SubPlan 2
     ->  Aggregate  (cost=33.24..33.25 rows=1 width=4) (actual time=0.037..0.037 rows=1 loops=72)
           Buffers: shared hit=1368
           ->  Nested Loop  (cost=4.32..33.24 rows=1 width=0) (actual time=0.036..0.036 rows=0 loops=72)
                 Join Filter: (a1.question_id = q.id)
                 Buffers: shared hit=1368
                 ->  Seq Scan on questions q  (cost=0.00..23.50 rows=1 width=16) (actual time=0.036..0.036 rows=0 loops=72)
                       Filter: is_final_quiz
                       Rows Removed by Filter: 450
                       Buffers: shared hit=1368
                 ->  Bitmap Heap Scan on assessment_questions a1  (cost=4.32..9.66 rows=6 width=16) (never executed)
                       Recheck Cond: (assessment_id = a.id)
                       ->  Bitmap Index Scan on pk_assessment_questions  (cost=0.00..4.32 rows=6 width=0) (never executed)
                             Index Cond: (assessment_id = a.id)
 Planning:
   Buffers: shared hit=437
 Planning Time: 3.477 ms
 Execution Time: 3.349 ms
(35 rows)
```

Mỗi lần chạy 3,3 ms trên máy rảnh (9,5 ms trung bình khi 50 người dùng chạy cùng lúc). Bảng `questions` chỉ 450 dòng, nên `Seq Scan` lặp 72 lần (một lần cho mỗi bài kiểm tra) vẫn rẻ và chỉ mục `is_final_quiz` sẽ không được chọn. **Vấn đề là số lần gọi**: `PulseModuleReader.cs:82-98` tính số câu hỏi cho mọi mô đun đang dùng của cả danh mục ở mỗi yêu cầu của người học (22 285 lần trong 13 phút đo). Hướng sửa nằm ở mã (chỉ tính cho khóa đang mở, hoặc lưu đệm kết quả theo phiên bản danh mục), không phải ở chỉ mục.

## Báo cáo của Owner

| Điểm cuối | Câu SQL nặng nhất khi gọi riêng | Trung bình (ms) |
|---|---|--:|
| `learning-activity` | `enrollments` nối `courses` của nhân viên đang hoạt động | 1,27 |
| | `employees` của tổ chức | 1,17 |
| | kiểm trạng thái tài khoản | 0,72 |
| `course-progress` | `lesson_progress` (`max(last_accessed_at)` theo lượt học) | 2,29 |
| | nhân viên + vị trí | 0,91 |
| | `enrollments` nối `courses` | 0,91 |

Cả hai báo cáo tốn khoảng 20 đến 25 ms SQL mỗi yêu cầu, từng câu 1 đến 2 ms. Không có quét tuần tự bảng lớn, nên không có chỉ mục nào để thêm.

## `audit_logs`: các truy vấn danh sách

Truy vấn lấy đúng như EF sinh ra từ `GetAuditLogUseCase` (tổ chức), `PlatformAuditReader` (nền tảng), `GetOrganizationOverviewUseCase` (hoạt động gần đây) và `GetPlatformUserDetailUseCase` (lịch sử người dùng).

### Trước: `ix_audit_logs_organization_id` (một cột)

```
-- A2 Nhật ký của tổ chức, trang 1 (20 dòng)
                                                               QUERY PLAN                                                               
----------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=1573.74..1737.24 rows=20 width=560) (actual time=61.621..62.076 rows=20 loops=1)
   Buffers: shared hit=639
   ->  Result  (cost=1573.74..205948.74 rows=25000 width=560) (actual time=61.620..62.071 rows=20 loops=1)
         Buffers: shared hit=639
         ->  Sort  (cost=1573.74..1636.24 rows=25000 width=142) (actual time=61.553..61.557 rows=20 loops=1)
               Sort Key: a.created_at DESC
               Sort Method: top-N heapsort  Memory: 31kB
               Buffers: shared hit=599
               ->  Seq Scan on audit_logs a  (cost=0.00..908.50 rows=25000 width=142) (actual time=0.583..53.349 rows=25000 loops=1)
                     Filter: (organization_id = '26e4ed27-4242-4a39-9a51-1d00e3aae180'::uuid)
                     Buffers: shared hit=596
         SubPlan 1
           ->  Limit  (cost=0.14..8.16 rows=1 width=15) (actual time=0.024..0.024 rows=1 loops=20)
                 Buffers: shared hit=40
                 ->  Index Scan using pk_users on users u  (cost=0.14..8.16 rows=1 width=15) (actual time=0.024..0.024 rows=1 loops=20)
                       Index Cond: (id = a.actor_user_id)
                       Buffers: shared hit=40
 Planning:
   Buffers: shared hit=135
 Planning Time: 2.327 ms
 Execution Time: 62.161 ms
(21 rows)
-- A3 Nhật ký của tổ chức, trang 500 (OFFSET 9980)
                                                                QUERY PLAN                                                                 
-------------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=84280.96..84444.46 rows=20 width=560) (actual time=46.543..46.567 rows=20 loops=1)
   Buffers: shared hit=20596, temp read=326 written=385
   ->  Result  (cost=2694.46..207069.46 rows=25000 width=560) (actual time=34.870..46.221 rows=10000 loops=1)
         Buffers: shared hit=20596, temp read=326 written=385
         ->  Sort  (cost=2694.46..2756.96 rows=25000 width=142) (actual time=34.841..36.150 rows=10000 loops=1)
               Sort Key: a.created_at DESC
               Sort Method: external merge  Disk: 3072kB
               Buffers: shared hit=596, temp read=326 written=385
               ->  Seq Scan on audit_logs a  (cost=0.00..908.50 rows=25000 width=142) (actual time=0.007..6.253 rows=25000 loops=1)
                     Filter: (organization_id = '26e4ed27-4242-4a39-9a51-1d00e3aae180'::uuid)
                     Buffers: shared hit=596
         SubPlan 1
           ->  Limit  (cost=0.14..8.16 rows=1 width=15) (actual time=0.001..0.001 rows=1 loops=10000)
                 Buffers: shared hit=20000
                 ->  Index Scan using pk_users on users u  (cost=0.14..8.16 rows=1 width=15) (actual time=0.001..0.001 rows=1 loops=10000)
                       Index Cond: (id = a.actor_user_id)
                       Buffers: shared hit=20000
 Planning Time: 0.136 ms
 Execution Time: 47.029 ms
(19 rows)
-- C Hoạt động gần đây ở tổng quan Owner (10 dòng)
                                                            QUERY PLAN                                                             
-----------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=1529.40..1529.43 rows=10 width=78) (actual time=10.713..10.718 rows=10 loops=1)
   Buffers: shared hit=608
   ->  Sort  (cost=1529.40..1591.90 rows=25000 width=78) (actual time=10.712..10.715 rows=10 loops=1)
         Sort Key: l.created_at DESC, l.id DESC
         Sort Method: top-N heapsort  Memory: 27kB
         Buffers: shared hit=608
         ->  Hash Left Join  (cost=13.70..989.16 rows=25000 width=78) (actual time=0.081..6.655 rows=25000 loops=1)
               Hash Cond: (l.actor_user_id = u.id)
               Buffers: shared hit=605
               ->  Seq Scan on audit_logs l  (cost=0.00..908.50 rows=25000 width=79) (actual time=0.004..2.143 rows=25000 loops=1)
                     Filter: (organization_id = '26e4ed27-4242-4a39-9a51-1d00e3aae180'::uuid)
                     Buffers: shared hit=596
               ->  Hash  (cost=11.09..11.09 rows=209 width=31) (actual time=0.068..0.069 rows=209 loops=1)
                     Buckets: 1024  Batches: 1  Memory Usage: 21kB
                     Buffers: shared hit=9
                     ->  Seq Scan on users u  (cost=0.00..11.09 rows=209 width=31) (actual time=0.004..0.032 rows=209 loops=1)
                           Buffers: shared hit=9
 Planning:
   Buffers: shared hit=17
 Planning Time: 0.255 ms
 Execution Time: 10.773 ms
(21 rows)
-- B1 Nhật ký nền tảng (mọi tổ chức), trang 1
                                                                QUERY PLAN                                                                
------------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=1936.68..1936.73 rows=20 width=199) (actual time=17.430..17.435 rows=20 loops=1)
   Buffers: shared hit=606
   ->  Sort  (cost=1936.68..1999.18 rows=25000 width=199) (actual time=17.429..17.432 rows=20 loops=1)
         Sort Key: l.created_at DESC
         Sort Method: top-N heapsort  Memory: 33kB
         Buffers: shared hit=606
         ->  Hash Left Join  (cost=14.72..1271.43 rows=25000 width=199) (actual time=0.098..10.733 rows=25000 loops=1)
               Hash Cond: (l.organization_id = o.id)
               Buffers: shared hit=606
               ->  Hash Left Join  (cost=13.70..926.66 rows=25000 width=175) (actual time=0.077..7.056 rows=25000 loops=1)
                     Hash Cond: (l.actor_user_id = u.id)
                     Buffers: shared hit=605
                     ->  Seq Scan on audit_logs l  (cost=0.00..846.00 rows=25000 width=169) (actual time=0.005..1.605 rows=25000 loops=1)
                           Buffers: shared hit=596
                     ->  Hash  (cost=11.09..11.09 rows=209 width=38) (actual time=0.060..0.060 rows=209 loops=1)
                           Buckets: 1024  Batches: 1  Memory Usage: 23kB
                           Buffers: shared hit=9
                           ->  Seq Scan on users u  (cost=0.00..11.09 rows=209 width=38) (actual time=0.004..0.030 rows=209 loops=1)
                                 Buffers: shared hit=9
               ->  Hash  (cost=1.01..1.01 rows=1 width=40) (actual time=0.008..0.009 rows=1 loops=1)
                     Buckets: 1024  Batches: 1  Memory Usage: 9kB
                     Buffers: shared hit=1
                     ->  Seq Scan on organizations o  (cost=0.00..1.01 rows=1 width=40) (actual time=0.004..0.004 rows=1 loops=1)
                           Buffers: shared hit=1
 Planning:
   Buffers: shared hit=160 read=3
 Planning Time: 14.883 ms
 Execution Time: 17.523 ms
(28 rows)
-- D Lịch sử một người dùng (entity_type, entity_id)
                                                                         QUERY PLAN                                                                          
-------------------------------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=8.72..24.74 rows=1 width=87) (actual time=7.889..7.890 rows=0 loops=1)
   Buffers: shared hit=2 read=3
   InitPlan 1 (returns $0)
     ->  Index Scan using ux_users_email_normalized on users  (cost=0.14..8.16 rows=1 width=16) (actual time=0.013..0.014 rows=1 loops=1)
           Index Cond: ((email)::text = 'load0001@digitalent.ai'::text)
           Buffers: shared hit=2
   ->  Nested Loop Left Join  (cost=0.56..16.58 rows=1 width=87) (actual time=7.888..7.888 rows=0 loops=1)
         Buffers: shared hit=2 read=3
         ->  Index Scan using ix_audit_logs_entity_created_desc on audit_logs l  (cost=0.41..8.34 rows=1 width=81) (actual time=7.887..7.887 rows=0 loops=1)
               Index Cond: (((entity_type)::text = 'users'::text) AND (entity_id = $0))
               Buffers: shared hit=2 read=3
         ->  Index Scan using pk_users on users u  (cost=0.14..8.16 rows=1 width=38) (never executed)
               Index Cond: (id = l.actor_user_id)
 Planning:
   Buffers: shared hit=15
 Planning Time: 0.287 ms
 Execution Time: 7.933 ms
(17 rows)
```

Quét tuần tự cả 25 000 dòng rồi sắp xếp. Các kế hoạch dán ở trên là lần chạy đầu tiên (bộ nhớ đệm nguội): trang 1 mất 62 ms, trang 500 mất 47 ms với sắp xếp tràn ra đĩa 3 MB. Trung vị của 9 lần đo sau đó: trang 1 mất 33 ms, trang 500 mất 125 ms.

### Sau: `ix_audit_logs_organization_created_desc` (đã qua migration)

```
-- A2 Nhật ký của tổ chức, trang 1 (20 dòng)
                                                                               QUERY PLAN                                                                               
------------------------------------------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=0.29..165.39 rows=20 width=560) (actual time=0.054..0.126 rows=20 loops=1)
   Buffers: shared hit=62
   ->  Index Scan using ix_audit_logs_organization_created_desc on audit_logs a  (cost=0.29..206384.23 rows=25000 width=560) (actual time=0.053..0.123 rows=20 loops=1)
         Index Cond: (organization_id = '26e4ed27-4242-4a39-9a51-1d00e3aae180'::uuid)
         Buffers: shared hit=62
         SubPlan 1
           ->  Limit  (cost=0.14..8.16 rows=1 width=15) (actual time=0.003..0.003 rows=1 loops=20)
                 Buffers: shared hit=40
                 ->  Index Scan using pk_users on users u  (cost=0.14..8.16 rows=1 width=15) (actual time=0.002..0.002 rows=1 loops=20)
                       Index Cond: (id = a.actor_user_id)
                       Buffers: shared hit=40
 Planning:
   Buffers: shared hit=132
 Planning Time: 2.131 ms
 Execution Time: 0.288 ms
(15 rows)
-- A3 Nhật ký của tổ chức, trang 500 (OFFSET 9980)
                                                                                 QUERY PLAN                                                                                 
----------------------------------------------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=82388.76..82553.86 rows=20 width=560) (actual time=25.576..25.648 rows=20 loops=1)
   Buffers: shared hit=30028
   ->  Index Scan using ix_audit_logs_organization_created_desc on audit_logs a  (cost=0.29..206384.23 rows=25000 width=560) (actual time=0.199..25.182 rows=10000 loops=1)
         Index Cond: (organization_id = '26e4ed27-4242-4a39-9a51-1d00e3aae180'::uuid)
         Buffers: shared hit=30028
         SubPlan 1
           ->  Limit  (cost=0.14..8.16 rows=1 width=15) (actual time=0.001..0.001 rows=1 loops=10000)
                 Buffers: shared hit=20000
                 ->  Index Scan using pk_users on users u  (cost=0.14..8.16 rows=1 width=15) (actual time=0.001..0.001 rows=1 loops=10000)
                       Index Cond: (id = a.actor_user_id)
                       Buffers: shared hit=20000
 Planning Time: 0.892 ms
 Execution Time: 25.846 ms
(13 rows)
-- C Hoạt động gần đây ở tổng quan Owner (10 dòng)
                                                                                   QUERY PLAN                                                                                    
---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=0.57..2.21 rows=10 width=78) (actual time=0.128..0.129 rows=10 loops=1)
   Buffers: shared hit=39
   ->  Incremental Sort  (cost=0.57..4103.10 rows=25000 width=78) (actual time=0.127..0.128 rows=10 loops=1)
         Sort Key: l.created_at DESC, l.id DESC
         Presorted Key: l.created_at
         Full-sort Groups: 1  Sort Method: quicksort  Average Memory: 26kB  Peak Memory: 26kB
         Buffers: shared hit=39
         ->  Nested Loop Left Join  (cost=0.44..2978.10 rows=25000 width=78) (actual time=0.035..0.067 rows=11 loops=1)
               Buffers: shared hit=33
               ->  Index Scan using ix_audit_logs_organization_created_desc on audit_logs l  (cost=0.29..2321.72 rows=25000 width=79) (actual time=0.018..0.028 rows=11 loops=1)
                     Index Cond: (organization_id = '26e4ed27-4242-4a39-9a51-1d00e3aae180'::uuid)
                     Buffers: shared hit=13
               ->  Memoize  (cost=0.15..0.17 rows=1 width=31) (actual time=0.003..0.003 rows=1 loops=11)
                     Cache Key: l.actor_user_id
                     Cache Mode: logical
                     Hits: 1  Misses: 10  Evictions: 0  Overflows: 0  Memory Usage: 2kB
                     Buffers: shared hit=20
                     ->  Index Scan using pk_users on users u  (cost=0.14..0.16 rows=1 width=31) (actual time=0.002..0.002 rows=1 loops=10)
                           Index Cond: (id = l.actor_user_id)
                           Buffers: shared hit=20
 Planning:
   Buffers: shared hit=18
 Planning Time: 0.344 ms
 Execution Time: 0.202 ms
(24 rows)
-- B1 Nhật ký nền tảng (mọi tổ chức), trang 1
                                                                QUERY PLAN                                                                
------------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=1936.68..1936.73 rows=20 width=199) (actual time=26.671..26.692 rows=20 loops=1)
   Buffers: shared hit=609
   ->  Sort  (cost=1936.68..1999.18 rows=25000 width=199) (actual time=26.669..26.688 rows=20 loops=1)
         Sort Key: l.created_at DESC
         Sort Method: top-N heapsort  Memory: 33kB
         Buffers: shared hit=609
         ->  Hash Left Join  (cost=14.72..1271.43 rows=25000 width=199) (actual time=0.197..18.000 rows=25000 loops=1)
               Hash Cond: (l.organization_id = o.id)
               Buffers: shared hit=606
               ->  Hash Left Join  (cost=13.70..926.66 rows=25000 width=175) (actual time=0.160..13.046 rows=25000 loops=1)
                     Hash Cond: (l.actor_user_id = u.id)
                     Buffers: shared hit=605
                     ->  Seq Scan on audit_logs l  (cost=0.00..846.00 rows=25000 width=169) (actual time=0.019..2.545 rows=25000 loops=1)
                           Buffers: shared hit=596
                     ->  Hash  (cost=11.09..11.09 rows=209 width=38) (actual time=0.116..0.117 rows=209 loops=1)
                           Buckets: 1024  Batches: 1  Memory Usage: 23kB
                           Buffers: shared hit=9
                           ->  Seq Scan on users u  (cost=0.00..11.09 rows=209 width=38) (actual time=0.012..0.062 rows=209 loops=1)
                                 Buffers: shared hit=9
               ->  Hash  (cost=1.01..1.01 rows=1 width=40) (actual time=0.017..0.031 rows=1 loops=1)
                     Buckets: 1024  Batches: 1  Memory Usage: 9kB
                     Buffers: shared hit=1
                     ->  Seq Scan on organizations o  (cost=0.00..1.01 rows=1 width=40) (actual time=0.008..0.009 rows=1 loops=1)
                           Buffers: shared hit=1
 Planning:
   Buffers: shared hit=164
 Planning Time: 2.860 ms
 Execution Time: 26.847 ms
(28 rows)
-- D Lịch sử một người dùng (entity_type, entity_id)
                                                                         QUERY PLAN                                                                          
-------------------------------------------------------------------------------------------------------------------------------------------------------------
 Limit  (cost=8.72..24.74 rows=1 width=87) (actual time=1.850..1.853 rows=0 loops=1)
   Buffers: shared hit=5
   InitPlan 1 (returns $0)
     ->  Index Scan using ux_users_email_normalized on users  (cost=0.14..8.16 rows=1 width=16) (actual time=0.691..0.692 rows=1 loops=1)
           Index Cond: ((email)::text = 'load0001@digitalent.ai'::text)
           Buffers: shared hit=2
   ->  Nested Loop Left Join  (cost=0.56..16.58 rows=1 width=87) (actual time=1.849..1.850 rows=0 loops=1)
         Buffers: shared hit=5
         ->  Index Scan using ix_audit_logs_entity_created_desc on audit_logs l  (cost=0.41..8.34 rows=1 width=81) (actual time=1.848..1.848 rows=0 loops=1)
               Index Cond: (((entity_type)::text = 'users'::text) AND (entity_id = $0))
               Buffers: shared hit=5
         ->  Index Scan using pk_users on users u  (cost=0.14..8.16 rows=1 width=38) (never executed)
               Index Cond: (id = l.actor_user_id)
 Planning:
   Buffers: shared hit=16
 Planning Time: 0.496 ms
 Execution Time: 1.927 ms
(17 rows)
```

### So sánh (trung vị 9 lần, ms)

| Truy vấn | Trước | Sau (cùng phiên đo, chỉ mục thử) | Sau (migration thật, máy rảnh) |
|---|--:|--:|--:|
| A2 danh sách của tổ chức, trang 1 | 33,12 | 0,28 | **0,24** |
| A3 danh sách của tổ chức, trang 500 | 125,31 | 27,70 | **17,89** |
| C hoạt động gần đây (Owner) | 29,48 | 0,60 | **0,36** |
| A1 đếm tổng của tổ chức | 3,68 (đo riêng cùng phiên) | 6,00 | 4,11 |
| B1 danh sách nền tảng, mọi tổ chức | 32,73 | 30,89 | 19,97 |

- Cột "Trước" và "Sau (cùng phiên)" đo cách nhau vài phút trên cùng máy; cột thứ ba đo sau khi máy rảnh hơn. B1 là **đối chứng**: câu này không đổi mà vẫn từ 33 xuống 20 ms, nên máy lúc đo mốc đầu nhiễu hơn khoảng 1,6 lần. Trừ nhiễu đó, A2 và C vẫn nhanh hơn hàng chục đến trăm lần, A3 nhanh hơn khoảng 4 đến 7 lần.
- **A1 (đếm) chậm hơn một chút**, 3,7 → 4,1 đến 6,0 ms: khi mọi dòng cùng một tổ chức, PostgreSQL chọn quét tuần tự thay vì quét chỉ mục. Chỉ chênh vài ms, trong khi lợi ích đọc là hàng chục ms.
- **B1 (nền tảng, mọi tổ chức) không đổi hình dạng**: vẫn quét tuần tự và sắp xếp 25 000 dòng, 20 đến 31 ms, dưới ngưỡng 50 ms của plan nên không thêm chỉ mục `created_at` riêng.
- **D (lịch sử người dùng)** đã dùng `ix_audit_logs_entity_created_desc` từ trước, 0,24 đến 1,9 ms.
- Trang sâu (A3) vẫn đọc 10 000 dòng vì phân trang bằng `OFFSET`; đó là giới hạn của kiểu phân trang, không phải của chỉ mục.

## Chi phí ghi

Chèn 50 000 dòng trong một giao dịch rồi hoàn tác (`INSERT ... SELECT generate_series`), lặp 18 lần mỗi bên, chạy xen kẽ hai bộ chỉ mục theo thứ tự ABBA và `VACUUM` giữa các đợt, kèm bảng đối chứng `proctoring_events` (không đổi gì) để đo độ nhiễu:

| Phương án chỉ mục (so với chỉ mục khóa ngoại cũ) | `audit_logs` trung vị | Chênh | Đối chứng `proctoring_events` | Kết luận |
|---|--:|--:|--:|---|
| `(organization_id, created_at DESC, id DESC)` | 2 128 → 2 550 ms | **+19,8%** | +0,4% | Vượt 10%, bỏ |
| `(organization_id, created_at DESC)` | 1 786 → 1 804 ms | **+1,0%** | -6,5% | Dưới 10%, **giữ** |

Phép đo đầu tiên (không đảo thứ tự) cho +29,7% với đối chứng +20,5%: thứ tự chạy làm lệch; đó là lý do đo lại theo ABBA. Chỉ mục có thêm `id DESC` phục vụ câu C trọn vẹn, nhưng đắt hơn khi ghi; chỉ mục hẹp để PostgreSQL dùng `Incremental Sort` cho câu C (0,36 ms) là đủ.

Mốc tốc độ chèn trước khi đổi: `proctoring_events` 11 143 dòng/giây, `audit_logs` 27 995 dòng/giây (một lần đo, nhiễu lớn, chỉ để tham khảo). Kích thước chỉ mục: mới 1 008 kB, cũ 1 136 kB.

## Giới hạn

- Chỉ đo ở 25 000 dòng `audit_logs`; chưa đo ở quy mô lớn hơn (lợi ích dự kiến tăng theo số dòng, chưa kiểm chứng).
- Dữ liệu mẫu đặt mọi dòng vào một tổ chức; với nhiều tổ chức, câu đếm A1 sẽ lợi hơn từ chỉ mục.
- Mốc "trước" được đo trong lúc máy nhiễu hơn lần đo "sau"; các so sánh dựa vào đối chứng B1 và vào phép đo xen kẽ cùng phiên.
- Tốc độ chèn đo bằng một câu `INSERT` 50 000 dòng, không phải mỗi dòng một giao dịch như ứng dụng; chỉ phản ánh chi phí cập nhật chỉ mục.
- Không đo CPU/RAM của PostgreSQL trong lúc chạy.
