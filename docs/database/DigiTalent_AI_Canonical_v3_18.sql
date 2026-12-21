-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.18
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_17.sql + nhiều bản nháp chương trình học cùng lúc
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.18.
-- EF Core configuration and migration are written to match it (migration AllowManyCatalogDrafts).
--
-- Changes v3.17 -> v3.18:
--   * platform_catalog_versions: bỏ chỉ mục duy nhất ux_platform_catalog_versions_draft — Platform Admin mở được
--       nhiều bản nháp cùng lúc (mỗi bản một việc), xóa được từng bản nháp. Mỗi bản nháp chép từ phiên bản đang dùng
--       (CURRENT) lúc tạo; vẫn chỉ một CURRENT (ux_platform_catalog_versions_current giữ nguyên).
--       Khi công bố một bản nháp tạo trước khi bản khác được công bố, ứng dụng gộp theo từng khóa (bản gốc của bản nháp,
--       bản nháp, bản đang dùng): khóa bản nháp không sửa lấy nội dung bản đang dùng, khóa bản đang dùng thêm sau được
--       chép vào, khóa cả hai cùng sửa giữ nội dung bản nháp; change_kind tính lại so với bản đang dùng.
--       version_no của bản đã công bố tăng theo thứ tự công bố: bản nháp mang số nhỏ hơn một bản đã công bố sau nó
--       được đánh số tiếp theo khi công bố (không cột mới).
--     Tên chỉ mục trong cơ sở dữ liệu do EF Core đặt: ix_platform_catalog_versions_status1.
-- Rollback (Down của migration): tạo lại chỉ mục — chỉ được khi còn tối đa một bản nháp.
-- ============================================================================

BEGIN;

DROP INDEX IF EXISTS ux_platform_catalog_versions_draft;
DROP INDEX IF EXISTS ix_platform_catalog_versions_status1;

COMMENT ON TABLE platform_catalog_versions IS
    'Phiên bản chương trình học: nhiều bản nháp (DRAFT) cùng lúc, một bản đang dùng (CURRENT), bản cũ (RETIRED).';

COMMIT;
