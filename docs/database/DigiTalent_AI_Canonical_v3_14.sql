-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.14
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_13.sql + thông tư để AI soạn và kiểm tra nội dung khóa học
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.14.
-- EF Core configuration and migration are written to match it (migration AddPlatformCirculars).
--
-- Changes v3.13 -> v3.14 (spec docs/specs/2026-12-01-ai-circular-versions.md):
--   * Bảng mới platform_circulars: các thông tư (văn bản quy định khung năng lực số) mà Trợ lý soạn nội dung dùng để
--       gợi ý và kiểm tra mô-đun. Trước đây chỉ có một tệp JSON nhúng trong backend (Thông tư 02/2025/TT-BGDĐT); nay
--       Platform Admin thêm, sửa, bổ sung, và mỗi công ty (R&D, hoặc chủ doanh nghiệp khi chưa có R&D) chọn thông tư để
--       AI quét.
--       Một dòng = một thông tư: số hiệu, tên, cơ quan ban hành, ngày ban hành, ngày hiệu lực, thông tư gốc (based_on_id:
--       thông tư được sửa đổi, bổ sung — nội dung được sao chép từ đó khi tạo) và ghi chú thay đổi.
--       content (jsonb) = khung năng lực: systemLevels (3 mức của khóa học → các bậc của thông tư), domains[] (number,
--       name, overview, description, competencies[] (code "miền.thứ tự", name, description, levels[] (bac, tier,
--       context, outcomes[] = yêu cầu cần đạt))). Kiểm cấu trúc và độ đầy đủ ở ứng dụng (CircularRules).
--       status: DRAFT (chỉ Platform Admin thấy) / PUBLISHED (công ty chọn được) / ARCHIVED (ngừng dùng; công ty đang chọn
--       bản này quay về bản mặc định). Bản đã xuất bản sửa trực tiếp được: mỗi lần lưu tăng revision (kiểm tra ghi đè
--       đồng thời) và ghi nhật ký PLATFORM_CIRCULAR_UPDATED; lần quét sau của các công ty đang chọn dùng nội dung mới.
--       is_default: đúng một thông tư đã xuất bản là mặc định (công ty chưa chọn, hoặc bản đã chọn ngừng dùng).
--   * Lựa chọn của công ty không cần bảng mới: system_settings (organization_id, key 'content_ai.circular', value =
--       id của thông tư dạng chuỗi JSON). Không có dòng = dùng bản mặc định.
--   * Dữ liệu ban đầu (mọi môi trường, seeder chỉ thêm khi bảng trống): Thông tư 02/2025/TT-BGDĐT từ tệp
--       tt02-2025-framework.json, PUBLISHED, mặc định.
-- Rollback (Down của migration): xoá bảng platform_circulars; Trợ lý soạn nội dung của bản cũ đọc lại tệp JSON nhúng.
-- ============================================================================

BEGIN;

CREATE TABLE platform_circulars (
    id                    uuid PRIMARY KEY,
    document_number       varchar(60)  NOT NULL,                -- số hiệu: "02/2025/TT-BGDĐT"
    title                 varchar(300) NOT NULL,                -- trích yếu: "Quy định Khung năng lực số cho người học"
    issuer                varchar(200),                         -- "Bộ Giáo dục và Đào tạo"
    issued_on             date,
    effective_on          date,
    based_on_id           uuid REFERENCES platform_circulars(id),
    change_note           text,                                 -- sửa đổi, bổ sung gì so với thông tư gốc
    status                varchar(20)  NOT NULL,                -- DRAFT / PUBLISHED / ARCHIVED
    is_default            boolean      NOT NULL DEFAULT false,
    content               jsonb        NOT NULL,
    revision              integer      NOT NULL DEFAULT 1,      -- tăng mỗi lần lưu nội dung hoặc thông tin
    created_by_user_id    uuid REFERENCES users(id),
    updated_by_user_id    uuid REFERENCES users(id),
    published_at          timestamptz,
    published_by_user_id  uuid REFERENCES users(id),
    created_at            timestamptz  NOT NULL,
    updated_at            timestamptz  NOT NULL,
    CONSTRAINT ck_platform_circulars_status CHECK (status IN ('DRAFT','PUBLISHED','ARCHIVED')),
    CONSTRAINT ck_platform_circulars_content CHECK (jsonb_typeof(content) = 'object'),
    CONSTRAINT ck_platform_circulars_revision CHECK (revision >= 1),
    CONSTRAINT ck_platform_circulars_published CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL),
    CONSTRAINT ck_platform_circulars_default CHECK (NOT is_default OR status = 'PUBLISHED'),
    CONSTRAINT ck_platform_circulars_effective CHECK (issued_on IS NULL OR effective_on IS NULL OR effective_on >= issued_on),
    CONSTRAINT ck_platform_circulars_based_on CHECK (based_on_id IS NULL OR based_on_id <> id)
);

-- Một số hiệu cho mỗi thông tư đang dùng hoặc đang soạn (bản ngừng dùng không chặn bản mới cùng số hiệu).
CREATE UNIQUE INDEX ux_platform_circulars_document_number ON platform_circulars (document_number) WHERE status <> 'ARCHIVED';
-- Đúng một bản mặc định.
CREATE UNIQUE INDEX ux_platform_circulars_default ON platform_circulars (is_default) WHERE is_default;
CREATE INDEX ix_platform_circulars_status ON platform_circulars (status);
CREATE INDEX ix_platform_circulars_based_on_id ON platform_circulars (based_on_id);
CREATE INDEX ix_platform_circulars_created_by_user_id ON platform_circulars (created_by_user_id);
CREATE INDEX ix_platform_circulars_updated_by_user_id ON platform_circulars (updated_by_user_id);
CREATE INDEX ix_platform_circulars_published_by_user_id ON platform_circulars (published_by_user_id);

COMMENT ON TABLE platform_circulars IS
    'Thông tư khung năng lực số mà AI dùng để gợi ý và kiểm tra nội dung khóa học; công ty chọn bản quét (system_settings content_ai.circular).';
COMMENT ON COLUMN platform_circulars.content IS
    '{ systemLevels: {"1":{name,bac[]},"2":…,"3":…}, note, domains: [{ number, name, overview, description, competencies: [{ code, name, description, levels: [{ bac, tier, context, outcomes[] }] }] }] }';

COMMIT;
