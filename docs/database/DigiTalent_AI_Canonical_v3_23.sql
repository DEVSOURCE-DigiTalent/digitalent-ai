-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.23
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_22.sql + đợt đánh giá sau học không còn chọn khóa học
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.23.
-- EF Core configuration and migration are written to match it (migration RemovePostAssessmentCampaignCourses).
--
-- Changes v3.22 -> v3.23 (spec docs/specs/2026-12-07-post-learning-assessment.md, §23):
--   Doanh nghiệp giao bài cho nhân viên đã học xong các khóa đào tạo của vị trí mình, để xem họ làm việc thế nào sau
--   khi học. Chủ doanh nghiệp không chọn khóa học cho đợt nữa, chỉ chọn bộ phận.
--   * Xoá bảng post_assessment_campaign_courses (khóa học của đợt).
--   * Xoá cột post_assessment_campaigns.completed_from (học xong từ ngày).
--   * Người được đánh giá (tính khi đọc, không lưu): nhân viên đang làm, tài khoản đăng nhập được, thuộc bộ phận tham
--       gia, có vị trí đang dùng và đã hoàn thành MỌI khóa vị trí đó yêu cầu: trong mỗi lĩnh vực, từ Cơ bản tới mức của
--       vị trí (mức đặt ở Khung năng lực số, không đặt thì theo chuẩn vị trí); mọi phiên bản của khóa đều tính. Vị trí
--       không yêu cầu khóa nào thì không ai được đánh giá. Chủ doanh nghiệp không bao giờ bị đánh giá; trưởng phòng vào
--       việc "Các trưởng phòng" của chủ doanh nghiệp như trước.
--   * Bài đã giao giữ nguyên; người đã có bài vẫn giữ bài dù không còn đủ điều kiện.
-- Rollback (Down của migration): tạo lại bảng và cột (rỗng); đợt cũ mất danh sách khóa học và ngày học xong.
-- ============================================================================

BEGIN;

DROP TABLE post_assessment_campaign_courses;

ALTER TABLE post_assessment_campaigns
    DROP COLUMN completed_from;

COMMIT;
