-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.17
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_15.sql + đánh giá sau học, giai đoạn G1 (đợt đánh giá + nhiệm vụ của bộ phận)
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.17.
-- EF Core configuration and migration are written to match it (migration AddPostAssessmentCampaigns).
-- v3.16 is reserved for payOS (branch feature/DT-payos-course-checkout, not merged yet); the two deltas touch
-- different tables and can be applied in either order.
--
-- Changes v3.15 -> v3.17 (spec docs/specs/2026-12-07-post-learning-assessment.md, G1):
--   * Bảng mới post_assessment_campaigns: "đợt đánh giá sau học" của một doanh nghiệp — chủ doanh nghiệp đặt tên,
--       mục tiêu, khóa học áp dụng, bộ phận tham gia, 4 mốc thời gian (ngày bắt đầu, hạn giao bài của trưởng phòng,
--       hạn nộp của nhân viên, hạn chấm xong), ngưỡng đạt (% điểm tổng) và tiêu chí.
--       Các mốc lưu timestamptz: bắt đầu = 00:00 giờ Việt Nam của ngày chọn, các hạn = 23:59:59 giờ Việt Nam.
--       status: DRAFT (đang soạn) / SCHEDULED (đã mở, chờ ngày bắt đầu) / OPEN / CLOSED / CANCELLED / ARCHIVED.
--       completed_from (tùy chọn): chỉ tính người hoàn thành khóa từ ngày này.
--   * Bảng mới post_assessment_campaign_courses: khóa học áp dụng, theo MÃ CHUẨN (mọi phiên bản của mã khóa đều
--       tính). Người đủ điều kiện = đã hoàn thành ÍT NHẤT MỘT khóa của đợt (một lượt học có completed_at, kể cả lượt
--       sau đó bị hủy do áp dụng nội dung mới).
--   * Bảng mới post_assessment_campaign_departments: các bộ phận tham gia.
--   * Bảng mới post_assessment_criteria: tiêu chí = năng lực của Khung năng lực số + mức cần đạt (1 Cơ bản,
--       2 Trung cấp, 3 Nâng cao) + mô tả rubric theo mức (jsonb). Mức và nội dung do doanh nghiệp tự quyết: không ràng
--       buộc với bậc hay lĩnh vực của khóa học.
--   * Bảng mới post_assessment_manager_tasks: một nhiệm vụ cho mỗi bộ phận tham gia (kind DEPARTMENT, giao cho trưởng
--       phòng hiện tại, hoặc chủ doanh nghiệp khi handled_by_owner) và một nhiệm vụ "Các trưởng phòng" (kind MANAGERS,
--       chủ doanh nghiệp đánh giá trực tiếp các trưởng phòng).
--       Người phụ trách KHÔNG lưu: là trưởng phòng hiện tại của bộ phận (departments.manager_employee_id) khi chưa
--       chuyển cho chủ doanh nghiệp.
--       status: WAITING (đợt chờ ngày bắt đầu) / OPEN / ASSIGNED / SKIPPED / PUBLISHED / CANCELLED.
--       Bỏ một bộ phận rồi thêm lại thì dùng lại dòng cũ (một dòng cho mỗi đợt × bộ phận).
--   * Các giai đoạn sau (bài đánh giá, giao bài, nộp, chấm, công bố, hỗ trợ) thêm cột / bảng ở phiên bản sau.
-- Rollback (Down của migration): xoá post_assessment_manager_tasks, post_assessment_criteria,
--   post_assessment_campaign_departments, post_assessment_campaign_courses rồi post_assessment_campaigns.
-- ============================================================================

BEGIN;

CREATE TABLE post_assessment_campaigns (
    id                  uuid         PRIMARY KEY,
    organization_id     uuid         NOT NULL REFERENCES organizations(id),
    name                varchar(200) NOT NULL,
    objective           text         NOT NULL,
    status              varchar(20)  NOT NULL,
    completed_from      date,
    starts_at           timestamptz  NOT NULL,                -- trưởng phòng nhận nhiệm vụ
    assign_due_at       timestamptz  NOT NULL,                -- hạn trưởng phòng giao bài
    submit_due_at       timestamptz  NOT NULL,                -- hạn nộp muộn nhất của nhân viên
    review_due_at       timestamptz  NOT NULL,                -- hạn chấm xong
    pass_percent        smallint     NOT NULL,                -- ngưỡng đạt, % điểm tổng
    created_by_user_id  uuid         NOT NULL REFERENCES users(id),
    opened_at           timestamptz,                          -- lúc chủ doanh nghiệp bấm "Mở đợt"
    closed_at           timestamptz,
    cancelled_at        timestamptz,
    cancel_reason       varchar(500),
    created_at          timestamptz  NOT NULL,
    updated_at          timestamptz  NOT NULL,
    CONSTRAINT ck_post_assessment_campaigns_status
        CHECK (status IN ('DRAFT','SCHEDULED','OPEN','CLOSED','CANCELLED','ARCHIVED')),
    CONSTRAINT ck_post_assessment_campaigns_dates
        CHECK (starts_at < assign_due_at AND assign_due_at < submit_due_at AND submit_due_at < review_due_at),
    CONSTRAINT ck_post_assessment_campaigns_pass_percent
        CHECK (pass_percent BETWEEN 1 AND 100),
    CONSTRAINT ck_post_assessment_campaigns_opened
        CHECK (status NOT IN ('SCHEDULED','OPEN','CLOSED') OR opened_at IS NOT NULL),
    CONSTRAINT ck_post_assessment_campaigns_cancelled
        CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL) AND (status <> 'CANCELLED' OR cancelled_at IS NOT NULL))
);

CREATE INDEX ix_post_assessment_campaigns_organization_status
    ON post_assessment_campaigns (organization_id, status);
CREATE INDEX ix_post_assessment_campaigns_status_starts_at
    ON post_assessment_campaigns (status, starts_at);

CREATE TABLE post_assessment_campaign_courses (
    campaign_id  uuid        NOT NULL REFERENCES post_assessment_campaigns(id),
    course_code  varchar(20) NOT NULL,                          -- mã chuẩn, ví dụ M3-I
    category_id  uuid        NOT NULL REFERENCES competency_categories(id),
    tier         smallint    NOT NULL,                          -- 1 Cơ bản, 2 Trung cấp, 3 Nâng cao
    CONSTRAINT pk_post_assessment_campaign_courses PRIMARY KEY (campaign_id, course_code),
    CONSTRAINT ck_post_assessment_campaign_courses_tier CHECK (tier BETWEEN 1 AND 3)
);

CREATE TABLE post_assessment_campaign_departments (
    campaign_id    uuid NOT NULL REFERENCES post_assessment_campaigns(id),
    department_id  uuid NOT NULL REFERENCES departments(id),
    CONSTRAINT pk_post_assessment_campaign_departments PRIMARY KEY (campaign_id, department_id)
);

CREATE TABLE post_assessment_criteria (
    id             uuid        PRIMARY KEY,
    campaign_id    uuid        NOT NULL REFERENCES post_assessment_campaigns(id),
    competency_id  uuid        NOT NULL REFERENCES competencies(id),
    target_level   smallint    NOT NULL,
    rubric         jsonb       NOT NULL,                        -- {"levels":[{"level":1,"description":"…"}],"guidance":"…"}
    sort_order     integer     NOT NULL,
    created_at     timestamptz NOT NULL,
    updated_at     timestamptz NOT NULL,
    CONSTRAINT ck_post_assessment_criteria_target_level CHECK (target_level BETWEEN 1 AND 3)
);

CREATE UNIQUE INDEX ux_post_assessment_criteria_campaign_competency
    ON post_assessment_criteria (campaign_id, competency_id);

CREATE TABLE post_assessment_manager_tasks (
    id                uuid         PRIMARY KEY,
    campaign_id       uuid         NOT NULL REFERENCES post_assessment_campaigns(id),
    organization_id   uuid         NOT NULL REFERENCES organizations(id),
    kind              varchar(20)  NOT NULL,                    -- DEPARTMENT / MANAGERS
    department_id     uuid         REFERENCES departments(id),
    handled_by_owner  boolean      NOT NULL DEFAULT false,      -- chủ doanh nghiệp làm thay trưởng phòng
    status            varchar(20)  NOT NULL,
    opened_at         timestamptz,                              -- lúc người phụ trách nhận nhiệm vụ
    skip_reason       varchar(500),
    created_at        timestamptz  NOT NULL,
    updated_at        timestamptz  NOT NULL,
    CONSTRAINT ck_post_assessment_manager_tasks_kind CHECK (kind IN ('DEPARTMENT','MANAGERS')),
    CONSTRAINT ck_post_assessment_manager_tasks_department CHECK ((kind = 'DEPARTMENT') = (department_id IS NOT NULL)),
    CONSTRAINT ck_post_assessment_manager_tasks_owner CHECK (kind = 'DEPARTMENT' OR NOT handled_by_owner),
    CONSTRAINT ck_post_assessment_manager_tasks_status
        CHECK (status IN ('WAITING','OPEN','ASSIGNED','SKIPPED','PUBLISHED','CANCELLED')),
    CONSTRAINT ck_post_assessment_manager_tasks_opened CHECK (status = 'WAITING' OR status = 'CANCELLED' OR opened_at IS NOT NULL)
);

CREATE UNIQUE INDEX ux_post_assessment_manager_tasks_department
    ON post_assessment_manager_tasks (campaign_id, department_id) WHERE department_id IS NOT NULL;
CREATE UNIQUE INDEX ux_post_assessment_manager_tasks_managers
    ON post_assessment_manager_tasks (campaign_id) WHERE kind = 'MANAGERS';
CREATE INDEX ix_post_assessment_manager_tasks_organization_status
    ON post_assessment_manager_tasks (organization_id, status);

-- FK indexes EF Core creates on its own (kept here so the file matches the migration)
CREATE INDEX ix_post_assessment_campaigns_created_by_user_id ON post_assessment_campaigns (created_by_user_id);
CREATE INDEX ix_post_assessment_campaign_courses_category_id ON post_assessment_campaign_courses (category_id);
CREATE INDEX ix_post_assessment_campaign_departments_department_id ON post_assessment_campaign_departments (department_id);
CREATE INDEX ix_post_assessment_criteria_competency_id ON post_assessment_criteria (competency_id);
CREATE INDEX ix_post_assessment_manager_tasks_department_id ON post_assessment_manager_tasks (department_id);

COMMIT;
