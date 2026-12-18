-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.17
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_16.sql + sự đồng ý ghi hình và thời hạn lưu bản ghi bài làm có giám sát
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.17.
-- EF Core configuration and migration are written to match it (migration AddProctoringConsent).
--
-- Changes v3.16 -> v3.17 (spec docs/specs/2026-12-15-security-validation-hardening.md, mục 15 và 16):
--   * proctoring_sessions.consent_at / consent_version (nullable): thời điểm và phiên bản nội dung mà nhân viên đã đồng ý
--       để ghi toàn bộ màn hình, camera và micro khi làm bài. Máy chủ từ chối bắt đầu phiên khi thiếu hoặc sai phiên bản
--       (400 CONSENT_REQUIRED). Cả hai cùng null (phiên cũ, trước v3.17) hoặc cùng có giá trị.
--   * proctoring_recordings.purged_at (nullable): thời điểm tệp ghi hình bị xóa theo thời hạn lưu
--       (90 ngày sau quyết định chấm, hoặc sau khi phiên kết thúc nếu sẽ không có quyết định: ProctoringRetention). Hàng được giữ
--       (loại ghi, độ dài, kích thước) nhưng storage_path = NULL; sự kiện giám sát và báo cáo hành vi được giữ nguyên.
-- Rollback (Down của migration): bỏ ck_proctoring_sessions_consent, rồi bỏ ba cột.
-- ============================================================================

BEGIN;

ALTER TABLE proctoring_sessions ADD COLUMN consent_at      timestamptz;
ALTER TABLE proctoring_sessions ADD COLUMN consent_version varchar(20);
ALTER TABLE proctoring_sessions
    ADD CONSTRAINT ck_proctoring_sessions_consent CHECK ((consent_at IS NULL) = (consent_version IS NULL));

ALTER TABLE proctoring_recordings ADD COLUMN purged_at timestamptz;
CREATE INDEX ix_proctoring_recordings_purge ON proctoring_recordings (created_at) WHERE purged_at IS NULL AND storage_path IS NOT NULL;

COMMENT ON COLUMN proctoring_sessions.consent_version IS 'Phiên bản nội dung đồng ý ghi hình (ProctoringConsent.CurrentVersion).';
COMMENT ON COLUMN proctoring_recordings.purged_at IS 'Tệp ghi hình đã bị xóa theo thời hạn lưu; storage_path = NULL.';

COMMIT;
