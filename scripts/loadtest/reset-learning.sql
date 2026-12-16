-- Xóa toàn bộ dữ liệu học của 200 người dùng mẫu (lượt học, tiến độ, bài nộp) để lần đo sau bắt đầu từ trạng thái sạch.
-- Chạy rồi chạy lại seed.sql để tạo lại 1 đến 3 lượt học mỗi người.
-- CHỈ chạy trên cơ sở dữ liệu có tên kết thúc bằng _load; chỉ đụng tới nhân viên có mã LOAD-*.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF right(current_database(), 5) <> '_load' THEN
    RAISE EXCEPTION 'Từ chối: % không phải cơ sở dữ liệu đo tải (tên phải kết thúc bằng _load).', current_database();
  END IF;
END $$;

BEGIN;

CREATE TEMP TABLE _load_enrollments AS
SELECT e.id FROM enrollments e JOIN employees p ON p.id = e.employee_id WHERE p.employee_code LIKE 'LOAD-%';

DELETE FROM assessment_answers  WHERE attempt_id IN (SELECT id FROM assessment_attempts WHERE enrollment_id IN (SELECT id FROM _load_enrollments));
DELETE FROM certificates        WHERE enrollment_id IN (SELECT id FROM _load_enrollments);
DELETE FROM assessment_attempts WHERE enrollment_id IN (SELECT id FROM _load_enrollments);
DELETE FROM lesson_progress     WHERE enrollment_id IN (SELECT id FROM _load_enrollments);
DELETE FROM course_final_submissions WHERE enrollment_id IN (SELECT id FROM _load_enrollments);
DELETE FROM course_pre_assessments   WHERE enrollment_id IN (SELECT id FROM _load_enrollments);
DELETE FROM enrollments         WHERE id IN (SELECT id FROM _load_enrollments);

COMMIT;

SELECT 'enrollments còn lại (người dùng mẫu)' AS muc,
       count(*) AS so_dong
FROM enrollments e JOIN employees p ON p.id = e.employee_id WHERE p.employee_code LIKE 'LOAD-%';
