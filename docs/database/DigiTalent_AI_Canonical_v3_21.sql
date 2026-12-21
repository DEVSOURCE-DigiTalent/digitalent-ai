-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.21
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_20.sql + đánh giá sau học, giai đoạn G4 + G5 (chấm, công bố, nhờ R&D / mentor)
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.21.
-- EF Core configuration and migration are written to match it (migration AddPostAssessmentGrading).
--
-- Changes v3.20 -> v3.21 (spec docs/specs/2026-12-07-post-learning-assessment.md, G4 + G5, §21):
--   * task_evaluations = phiếu chấm. Thêm status DRAFT (đang chấm) / AWAITING_APPROVAL (R&D hoặc mentor chấm xong,
--       chờ người phụ trách nhiệm vụ duyệt) / FINAL; dòng cũ là FINAL. verdict được NULL khi còn là bản nháp.
--       approved_by_user_id + approved_at (người đứng tên kết quả), return_note (lý do trả lại), published_at.
--   * Bảng mới task_rubric_scores: điểm người chấm cho từng mục của bảng điểm (kèm điểm AI gợi ý để đối chiếu).
--   * Bảng mới task_evaluation_domains: mức người chấm chốt cho từng lĩnh vực của đợt ("sau đánh giá", §9).
--   * competency_evaluation_results: thêm achieved_level 0..3 (mức đạt của tiêu chí; 0 = chưa đạt Cơ bản).
--   * task_section_responses: thêm ai_review (jsonb), ai_model, ai_reviewed_at, ai_input_hash (gợi ý điểm của AI cho
--       câu trả lời bằng chữ; dùng lại khi đề, bảng điểm và câu trả lời không đổi).
--   * task_assignments: status thêm GRADED (đã chấm xong, chưa công bố) và EXPIRED (không nộp, công bố khi đã quá
--       hạn); thêm published_at.
--   * post_assessment_manager_tasks: thêm published_at + published_by_user_id (công bố một lần cho cả nhiệm vụ);
--       SKIPPED phải có lý do.
--   * Bảng mới post_assessment_support_requests: nhờ R&D của doanh nghiệp hoặc mentor DigiTalent soạn bài và / hoặc
--       chấm bài của MỘT nhiệm vụ. Mỗi nhiệm vụ nhiều nhất một yêu cầu đang mở cho mỗi bên.
-- Rollback (Down của migration): xoá post_assessment_support_requests, task_evaluation_domains, task_rubric_scores
--   rồi các cột mới; verdict NOT NULL trở lại (xóa các phiếu nháp trước).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- Phiếu chấm
-- ----------------------------------------------------------------------------
ALTER TABLE task_evaluations
    ADD COLUMN status               varchar(20)   NOT NULL DEFAULT 'FINAL',
    ADD COLUMN approved_by_user_id  uuid          REFERENCES users(id),
    ADD COLUMN approved_at          timestamptz,
    ADD COLUMN return_note          varchar(1000),
    ADD COLUMN published_at         timestamptz,
    ALTER COLUMN verdict DROP NOT NULL;

ALTER TABLE task_evaluations
    DROP CONSTRAINT ck_task_evaluations_verdict,
    ADD CONSTRAINT ck_task_evaluations_verdict
        CHECK (verdict IS NULL OR verdict IN ('PASSED','NEEDS_REVISION','FAILED')),
    ADD CONSTRAINT ck_task_evaluations_status
        CHECK (status IN ('DRAFT','AWAITING_APPROVAL','FINAL')),
    ADD CONSTRAINT ck_task_evaluations_verdict_when_done
        CHECK (status = 'DRAFT' OR verdict IS NOT NULL),
    ADD CONSTRAINT ck_task_evaluations_approved
        CHECK ((approved_at IS NULL) = (approved_by_user_id IS NULL)),
    ADD CONSTRAINT ck_task_evaluations_published
        CHECK (published_at IS NULL OR status = 'FINAL');

-- Điểm từng mục của bảng điểm. points ≤ max_points của mục: kiểm ở server (SCORE_OUT_OF_RANGE).
CREATE TABLE task_rubric_scores (
    evaluation_id   uuid          NOT NULL REFERENCES task_evaluations(id),
    rubric_item_id  uuid          NOT NULL REFERENCES practical_task_rubric_items(id),
    points          numeric(5,2)  NOT NULL,
    ai_points       numeric(5,2),
    comment         varchar(2000),
    PRIMARY KEY (evaluation_id, rubric_item_id),
    CONSTRAINT ck_task_rubric_scores_points CHECK (points >= 0 AND (ai_points IS NULL OR ai_points >= 0))
);

-- Mức người chấm chốt cho một lĩnh vực có tiêu chí trong đợt ("sau đánh giá").
CREATE TABLE task_evaluation_domains (
    evaluation_id   uuid      NOT NULL REFERENCES task_evaluations(id),
    category_id     uuid      NOT NULL REFERENCES competency_categories(id),
    achieved_level  smallint  NOT NULL,
    PRIMARY KEY (evaluation_id, category_id),
    CONSTRAINT ck_task_evaluation_domains_level CHECK (achieved_level BETWEEN 0 AND 3)
);

ALTER TABLE competency_evaluation_results
    ADD COLUMN achieved_level smallint,
    ADD CONSTRAINT ck_competency_evaluation_results_achieved_level
        CHECK (achieved_level IS NULL OR achieved_level BETWEEN 0 AND 3);

-- Gợi ý điểm của AI cho câu trả lời bằng chữ (không bao giờ tự điền vào ô điểm).
ALTER TABLE task_section_responses
    ADD COLUMN ai_review       jsonb,
    ADD COLUMN ai_model        varchar(100),
    ADD COLUMN ai_reviewed_at  timestamptz,
    ADD COLUMN ai_input_hash   varchar(64);

-- ----------------------------------------------------------------------------
-- Bài của nhân viên, nhiệm vụ: công bố
-- ----------------------------------------------------------------------------
ALTER TABLE task_assignments
    ADD COLUMN published_at timestamptz,
    DROP CONSTRAINT ck_task_assignments_status,
    ADD CONSTRAINT ck_task_assignments_status
        CHECK (status IN ('ASSIGNED','IN_PROGRESS','SUBMITTED','NEEDS_REVISION','PASSED','FAILED','CANCELLED','GRADED','EXPIRED'));

ALTER TABLE post_assessment_manager_tasks
    ADD COLUMN published_at          timestamptz,
    ADD COLUMN published_by_user_id  uuid REFERENCES users(id),
    ADD CONSTRAINT ck_post_assessment_manager_tasks_published
        CHECK ((status = 'PUBLISHED') = (published_at IS NOT NULL) AND (published_at IS NULL) = (published_by_user_id IS NULL)),
    ADD CONSTRAINT ck_post_assessment_manager_tasks_skipped
        CHECK (status <> 'SKIPPED' OR skip_reason IS NOT NULL);

-- ----------------------------------------------------------------------------
-- Nhờ R&D / mentor
-- ----------------------------------------------------------------------------
CREATE TABLE post_assessment_support_requests (
    id                    uuid           PRIMARY KEY,
    organization_id       uuid           NOT NULL REFERENCES organizations(id),
    campaign_id           uuid           NOT NULL REFERENCES post_assessment_campaigns(id),
    manager_task_id       uuid           NOT NULL REFERENCES post_assessment_manager_tasks(id),
    target                varchar(10)    NOT NULL,                 -- RND / MENTOR
    wants_compose         boolean        NOT NULL,
    wants_grading         boolean        NOT NULL,
    message               varchar(2000)  NOT NULL,
    status                varchar(20)    NOT NULL,                 -- OPEN/ASSIGNED/IN_PROGRESS/DONE/DECLINED/CANCELLED
    requested_by_user_id  uuid           NOT NULL REFERENCES users(id),
    handler_user_id       uuid           REFERENCES users(id),     -- R&D đã nhận / mentor được phân công
    assigned_by_user_id   uuid           REFERENCES users(id),     -- Platform Admin
    assigned_at           timestamptz,
    accepted_at           timestamptz,
    resolved_at           timestamptz,
    resolution_note       varchar(1000),
    created_at            timestamptz    NOT NULL,
    updated_at            timestamptz    NOT NULL,
    CONSTRAINT ck_post_assessment_support_requests_target CHECK (target IN ('RND','MENTOR')),
    CONSTRAINT ck_post_assessment_support_requests_kind CHECK (wants_compose OR wants_grading),
    CONSTRAINT ck_post_assessment_support_requests_status
        CHECK (status IN ('OPEN','ASSIGNED','IN_PROGRESS','DONE','DECLINED','CANCELLED')),
    CONSTRAINT ck_post_assessment_support_requests_assigned CHECK (target = 'MENTOR' OR status <> 'ASSIGNED'),
    CONSTRAINT ck_post_assessment_support_requests_handler
        CHECK (status NOT IN ('ASSIGNED','IN_PROGRESS','DONE') OR handler_user_id IS NOT NULL),
    CONSTRAINT ck_post_assessment_support_requests_mentor_assignment
        CHECK ((assigned_at IS NULL) = (assigned_by_user_id IS NULL)),
    CONSTRAINT ck_post_assessment_support_requests_resolved
        CHECK ((status IN ('DONE','DECLINED','CANCELLED')) = (resolved_at IS NOT NULL))
);

-- Một yêu cầu chưa xong cho mỗi nhiệm vụ và mỗi bên (SUPPORT_REQUEST_OPEN).
CREATE UNIQUE INDEX ux_post_assessment_support_requests_live
    ON post_assessment_support_requests (manager_task_id, target)
    WHERE status IN ('OPEN','ASSIGNED','IN_PROGRESS');
CREATE INDEX ix_post_assessment_support_requests_target_status
    ON post_assessment_support_requests (target, status);
CREATE INDEX ix_post_assessment_support_requests_handler_status
    ON post_assessment_support_requests (handler_user_id, status);
CREATE INDEX ix_post_assessment_support_requests_organization
    ON post_assessment_support_requests (organization_id, status);

COMMIT;
