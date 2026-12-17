-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.18
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_17.sql + đánh giá sau học, giai đoạn G2 + G3 (bài ghép từ các khối, giao bài, nộp bài)
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.18.
-- EF Core configuration and migration are written to match it (migration AddPostAssessmentPapers).
--
-- Changes v3.17 -> v3.18 (spec docs/specs/2026-12-07-post-learning-assessment.md, G2 + G3):
--   * practical_task_templates = "bài đánh giá". Thêm kind (COURSE_FINAL đề cuối khóa / PRACTICAL nhiệm vụ cũ /
--       POST_ASSESSMENT bài của một nhiệm vụ trong đợt), manager_task_id (nhiệm vụ của bài), copied_from_template_id,
--       locked_at (đã giao thì không sửa). Dòng cũ: có khóa và track "general" → COURSE_FINAL, còn lại → PRACTICAL.
--       Mỗi nhiệm vụ có nhiều nhất một bài đang dùng (bài cũ bị thay = ARCHIVED).
--   * Bảng mới practical_task_sections: một KHỐI của bài. kind:
--       MULTIPLE_CHOICE (trắc nghiệm, máy chấm), ESSAY (tự luận), FILE_UPLOAD (nộp file Word, PDF, Excel, PowerPoint),
--       VIDEO_PRESENTATION (quay video thuyết trình), AUDIO_SCENARIO (nghe audio rồi xử lý tình huống),
--       VIDEO_SCENARIO (xem video rồi xử lý tình huống).
--       settings jsonb {answerMode, documentTypes, maxFiles, source, maxMinutes, allowUpload}: cách nhân viên trả lời.
--       material_file_id: file người soạn đưa kèm (audio / video của tình huống, file mẫu).
--   * Bảng mới practical_task_questions: câu trắc nghiệm của một khối (tự soạn hoặc CHÉP từ câu của khóa học), phương án
--       trong jsonb [{id, text, isCorrect}]. Mỗi câu đo một năng lực của đợt.
--   * Bảng mới practical_task_rubric_items: bảng điểm của khối do người chấm, mỗi mục đo một năng lực của đợt.
--   * task_assignments: thêm campaign_id + manager_task_id (cùng có hoặc cùng NULL), started_at, mở lại hạn
--       (reopened_until, reopened_by_user_id, reopen_reason), cancel_reason; status thêm IN_PROGRESS.
--       Mỗi người nhiều nhất một bài chưa hủy trong một đợt.
--   * Bảng mới task_answer_files: file nhân viên tải lên và bản ghi (camera, màn hình, âm thanh) của từng khối. Bản ghi
--       được tải lên từng mẩu trong lúc quay (chunk_count chống ghép trùng); take_no = lần quay, 0 = file tài liệu.
--       status UPLOADING / READY / REMOVED (đã bỏ: nội dung file bị xóa khỏi kho, dòng giữ lại).
--   * Bảng mới task_section_responses: câu trả lời của từng khối trong bài nộp; auto_points là điểm máy chấm.
--   * Bảng mới task_choice_answers: phương án đã chọn của từng câu trắc nghiệm.
-- Rollback (Down của migration): xoá task_choice_answers, task_section_responses, task_answer_files,
--   practical_task_rubric_items, practical_task_questions, practical_task_sections rồi các cột mới.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- Bài đánh giá
-- ----------------------------------------------------------------------------
ALTER TABLE practical_task_templates
    ADD COLUMN kind                    varchar(20) NOT NULL DEFAULT 'PRACTICAL',
    ADD COLUMN manager_task_id         uuid REFERENCES post_assessment_manager_tasks(id),
    ADD COLUMN copied_from_template_id uuid REFERENCES practical_task_templates(id),
    ADD COLUMN locked_at               timestamptz;

UPDATE practical_task_templates
   SET kind = 'COURSE_FINAL'
 WHERE related_course_id IS NOT NULL
   AND general_marking_criteria ->> 'track' = 'general';

ALTER TABLE practical_task_templates
    ADD CONSTRAINT ck_practical_task_templates_kind
        CHECK (kind IN ('COURSE_FINAL','PRACTICAL','POST_ASSESSMENT')),
    ADD CONSTRAINT ck_practical_task_templates_manager_task
        CHECK ((kind = 'POST_ASSESSMENT') = (manager_task_id IS NOT NULL));

CREATE UNIQUE INDEX ux_practical_task_templates_manager_task
    ON practical_task_templates (manager_task_id) WHERE manager_task_id IS NOT NULL AND status <> 'ARCHIVED';
CREATE INDEX ix_practical_task_templates_copied_from_template_id ON practical_task_templates (copied_from_template_id);

CREATE TABLE practical_task_sections (
    id                uuid         PRIMARY KEY,
    template_id       uuid         NOT NULL REFERENCES practical_task_templates(id),
    kind              varchar(30)  NOT NULL,
    title             varchar(200) NOT NULL,
    prompt            text         NOT NULL,                  -- đề bài, chữ thường, được phép trống khi đang soạn
    settings          jsonb        NOT NULL,
    material_file_id  uuid         REFERENCES file_objects(id),
    sort_order        integer      NOT NULL,
    status            varchar(20)  NOT NULL,                  -- ACTIVE / ARCHIVED (bị bỏ khỏi bài)
    created_at        timestamptz  NOT NULL,
    updated_at        timestamptz  NOT NULL,
    CONSTRAINT ck_practical_task_sections_kind
        CHECK (kind IN ('MULTIPLE_CHOICE','ESSAY','FILE_UPLOAD','VIDEO_PRESENTATION','AUDIO_SCENARIO','VIDEO_SCENARIO')),
    CONSTRAINT ck_practical_task_sections_status CHECK (status IN ('ACTIVE','ARCHIVED'))
);
CREATE INDEX ix_practical_task_sections_template_sort ON practical_task_sections (template_id, sort_order);
CREATE INDEX ix_practical_task_sections_material_file_id ON practical_task_sections (material_file_id);

CREATE TABLE practical_task_questions (
    id             uuid         PRIMARY KEY,
    section_id     uuid         NOT NULL REFERENCES practical_task_sections(id),
    competency_id  uuid         REFERENCES competencies(id),  -- năng lực câu đo; NULL = chưa chọn (bản nháp)
    question_text  text         NOT NULL,
    options        jsonb        NOT NULL,                     -- [{"id":"…","text":"…","isCorrect":true}]
    points         numeric(5,2) NOT NULL,
    sort_order     integer      NOT NULL,
    created_at     timestamptz  NOT NULL,
    updated_at     timestamptz  NOT NULL,
    CONSTRAINT ck_practical_task_questions_points CHECK (points > 0)
);
CREATE INDEX ix_practical_task_questions_section_sort ON practical_task_questions (section_id, sort_order);
CREATE INDEX ix_practical_task_questions_competency_id ON practical_task_questions (competency_id);

CREATE TABLE practical_task_rubric_items (
    id             uuid         PRIMARY KEY,
    section_id     uuid         NOT NULL REFERENCES practical_task_sections(id),
    competency_id  uuid         REFERENCES competencies(id),
    title          varchar(200) NOT NULL,
    description    text         NOT NULL,                     -- thế nào là đủ điểm
    max_points     numeric(5,2) NOT NULL,
    sort_order     integer      NOT NULL,
    created_at     timestamptz  NOT NULL,
    updated_at     timestamptz  NOT NULL,
    CONSTRAINT ck_practical_task_rubric_items_points CHECK (max_points > 0)
);
CREATE INDEX ix_practical_task_rubric_items_section_sort ON practical_task_rubric_items (section_id, sort_order);
CREATE INDEX ix_practical_task_rubric_items_competency_id ON practical_task_rubric_items (competency_id);

-- ----------------------------------------------------------------------------
-- Giao bài
-- ----------------------------------------------------------------------------
ALTER TABLE task_assignments
    ADD COLUMN campaign_id          uuid REFERENCES post_assessment_campaigns(id),
    ADD COLUMN manager_task_id      uuid REFERENCES post_assessment_manager_tasks(id),
    ADD COLUMN started_at           timestamptz,
    ADD COLUMN reopened_until       timestamptz,
    ADD COLUMN reopened_by_user_id  uuid REFERENCES users(id),
    ADD COLUMN reopen_reason        varchar(500),
    ADD COLUMN cancel_reason        varchar(500);

ALTER TABLE task_assignments
    DROP CONSTRAINT ck_task_assignments_status,
    ADD CONSTRAINT ck_task_assignments_status
        CHECK (status IN ('ASSIGNED','IN_PROGRESS','SUBMITTED','NEEDS_REVISION','PASSED','FAILED','CANCELLED')),
    ADD CONSTRAINT ck_task_assignments_campaign
        CHECK ((campaign_id IS NULL) = (manager_task_id IS NULL) AND (campaign_id IS NULL OR due_at IS NOT NULL)),
    ADD CONSTRAINT ck_task_assignments_reopened
        CHECK ((reopened_until IS NULL) = (reopen_reason IS NULL) AND (reopened_until IS NULL OR reopened_until > due_at));

CREATE UNIQUE INDEX ux_task_assignments_campaign_employee
    ON task_assignments (campaign_id, employee_id) WHERE campaign_id IS NOT NULL AND status <> 'CANCELLED';
CREATE INDEX ix_task_assignments_manager_task_status ON task_assignments (manager_task_id, status);
CREATE INDEX ix_task_assignments_reopened_by_user_id ON task_assignments (reopened_by_user_id);

-- ----------------------------------------------------------------------------
-- Làm bài và nộp bài
-- ----------------------------------------------------------------------------
CREATE TABLE task_answer_files (
    id              uuid         PRIMARY KEY,
    assignment_id   uuid         NOT NULL REFERENCES task_assignments(id),
    section_id      uuid         NOT NULL REFERENCES practical_task_sections(id),
    kind            varchar(10)  NOT NULL,                    -- FILE / CAMERA / SCREEN / AUDIO
    take_no         integer      NOT NULL,                    -- 0 = tài liệu; 1, 2… = lần quay / lần tải video
    status          varchar(10)  NOT NULL,
    content_type    varchar(100) NOT NULL,
    file_object_id  uuid         REFERENCES file_objects(id), -- có khi mẩu đầu tiên đã lưu
    chunk_count     integer      NOT NULL DEFAULT 0,
    duration_ms     bigint,
    created_at      timestamptz  NOT NULL,
    updated_at      timestamptz  NOT NULL,
    CONSTRAINT ck_task_answer_files_kind CHECK (kind IN ('FILE','CAMERA','SCREEN','AUDIO')),
    CONSTRAINT ck_task_answer_files_status CHECK (status IN ('UPLOADING','READY','REMOVED')),
    CONSTRAINT ck_task_answer_files_ready CHECK (status <> 'READY' OR file_object_id IS NOT NULL),
    CONSTRAINT ck_task_answer_files_numbers
        CHECK (take_no >= 0 AND chunk_count >= 0 AND (duration_ms IS NULL OR duration_ms >= 0))
);
CREATE INDEX ix_task_answer_files_assignment_section ON task_answer_files (assignment_id, section_id);
CREATE INDEX ix_task_answer_files_section_id ON task_answer_files (section_id);
CREATE INDEX ix_task_answer_files_file_object_id ON task_answer_files (file_object_id);

CREATE TABLE task_section_responses (
    id             uuid         PRIMARY KEY,
    submission_id  uuid         NOT NULL REFERENCES task_submissions(id),
    section_id     uuid         NOT NULL REFERENCES practical_task_sections(id),
    answer_text    text,
    auto_points    numeric(6,2),                              -- chỉ khối trắc nghiệm
    max_points     numeric(6,2) NOT NULL,
    created_at     timestamptz  NOT NULL,
    updated_at     timestamptz  NOT NULL,
    CONSTRAINT ck_task_section_responses_points
        CHECK (max_points >= 0 AND (auto_points IS NULL OR auto_points BETWEEN 0 AND max_points))
);
CREATE UNIQUE INDEX ux_task_section_responses_submission_section ON task_section_responses (submission_id, section_id);
CREATE INDEX ix_task_section_responses_section_id ON task_section_responses (section_id);

CREATE TABLE task_choice_answers (
    response_id  uuid         NOT NULL REFERENCES task_section_responses(id),
    question_id  uuid         NOT NULL REFERENCES practical_task_questions(id),
    option_id    uuid,                                        -- NULL = bỏ trống; id trong practical_task_questions.options
    is_correct   boolean      NOT NULL,
    points       numeric(5,2) NOT NULL,
    CONSTRAINT pk_task_choice_answers PRIMARY KEY (response_id, question_id),
    CONSTRAINT ck_task_choice_answers_points CHECK (points >= 0)
);
CREATE INDEX ix_task_choice_answers_question_id ON task_choice_answers (question_id);

COMMIT;
