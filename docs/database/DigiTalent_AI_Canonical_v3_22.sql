-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.22
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_21.sql + đánh giá sau học bỏ tiêu chí chấm (chỉ Đạt / Chưa đạt + nhận xét)
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.22.
-- EF Core configuration and migration are written to match it (migration RemovePostAssessmentCriteria).
--
-- Changes v3.21 -> v3.22 (spec docs/specs/2026-12-07-post-learning-assessment.md, §22):
--   Bài đánh giá sau học là việc giao sau khóa học để xem nhân viên làm việc có tốt lên không. Doanh nghiệp không phải
--   đặt tiêu chí năng lực hay bảng điểm; người chấm chỉ kết luận Đạt / Chưa đạt và viết nhận xét. Kết quả không nâng
--   mức năng lực (mức xác nhận chỉ đến từ bài cuối khóa).
--   * Xoá bảng post_assessment_criteria (tiêu chí của đợt) và cột post_assessment_campaigns.pass_percent.
--   * Xoá bảng practical_task_rubric_items (bảng điểm của khối), task_rubric_scores (điểm từng mục),
--       task_evaluation_domains (mức chốt theo lĩnh vực).
--   * practical_task_questions: xoá competency_id và points. Câu trắc nghiệm chỉ để tham khảo: hệ thống đếm số câu
--       đúng (task_section_responses.auto_points = số câu đúng, max_points = số câu; task_choice_answers.points = 1/0).
--   * competency_evaluation_results: xoá achieved_level (chỉ đánh giá sau học dùng).
--   * Gợi ý của AI chuyển từ từng khối sang cả bài: xoá task_section_responses.ai_review, ai_model, ai_reviewed_at,
--       ai_input_hash; thêm bốn cột đó vào task_submissions (AI đọc mục tiêu đợt, đề, câu trả lời bằng chữ đã ẩn tên,
--       số câu trắc nghiệm đúng; gợi ý Đạt / Chưa đạt + nhận xét nháp; dùng lại khi đề và câu trả lời không đổi).
--   * task_evaluations của bài đánh giá sau học: overall_score luôn NULL, counts_as_evidence luôn false, feedback bắt
--       buộc khi hoàn tất (kiểm ở ứng dụng, cột không đổi vì bài cuối khóa dùng chung bảng).
-- Rollback (Down của migration): tạo lại các bảng và cột đã xoá (rỗng), pass_percent = 70, points = 1;
--   gợi ý AI theo cả bài bị mất.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- Đợt đánh giá: không còn tiêu chí, không còn ngưỡng đạt
-- ----------------------------------------------------------------------------
DROP TABLE post_assessment_criteria;

ALTER TABLE post_assessment_campaigns
    DROP CONSTRAINT ck_post_assessment_campaigns_pass_percent,
    DROP COLUMN pass_percent;

-- ----------------------------------------------------------------------------
-- Bài làm: không còn bảng điểm, câu trắc nghiệm không gắn năng lực, không có điểm
-- ----------------------------------------------------------------------------
DROP TABLE task_rubric_scores;
DROP TABLE practical_task_rubric_items;

DROP INDEX ix_practical_task_questions_competency_id;
ALTER TABLE practical_task_questions
    DROP CONSTRAINT ck_practical_task_questions_points,
    DROP COLUMN competency_id,
    DROP COLUMN points;

-- ----------------------------------------------------------------------------
-- Phiếu chấm: Đạt / Chưa đạt + nhận xét, không chốt mức
-- ----------------------------------------------------------------------------
DROP TABLE task_evaluation_domains;

ALTER TABLE competency_evaluation_results
    DROP CONSTRAINT ck_competency_evaluation_results_achieved_level,
    DROP COLUMN achieved_level;

-- ----------------------------------------------------------------------------
-- Gợi ý của AI cho cả bài
-- ----------------------------------------------------------------------------
ALTER TABLE task_section_responses
    DROP COLUMN ai_review,
    DROP COLUMN ai_model,
    DROP COLUMN ai_reviewed_at,
    DROP COLUMN ai_input_hash;

ALTER TABLE task_submissions
    ADD COLUMN ai_review       jsonb,                 -- {verdict, comment, reasons[]}
    ADD COLUMN ai_model        varchar(100),
    ADD COLUMN ai_reviewed_at  timestamptz,
    ADD COLUMN ai_input_hash   varchar(64);           -- SHA-256 của dữ liệu gửi AI: giống thì dùng lại gợi ý

COMMIT;
