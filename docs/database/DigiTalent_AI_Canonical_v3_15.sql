-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.15
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_14.sql + bản tin năng lực số & AI từ các nguồn chính thống
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.15.
-- EF Core configuration and migration are written to match it (migration AddDigitalNews).
--
-- Changes v3.14 -> v3.15 (spec docs/specs/2026-12-05-digital-competency-news.md):
--   * Bảng mới news_sources: các nguồn tin chính thống mà trang "Bản tin số & AI" (SHR-06 / EM-16) đọc qua RSS / Atom —
--       cơ quan nhà nước (GOVERNMENT), tổ chức quốc tế (ORGANIZATION), báo chí được cấp phép và đài công (PRESS), nhà
--       xuất bản khoa học, đại học, hội nghề nghiệp (RESEARCH), phòng tin của hãng làm ra mô hình AI (INDUSTRY: công bố
--       trực tiếp). region VN / INTL (trong nước / quốc tế), language vi / en.
--       scope: FOCUSED = nguồn chỉ viết về công nghệ số / AI (giữ mọi bài); MIXED = chuyên mục chung (chỉ giữ bài khớp
--       một chủ đề số / AI theo bộ từ khóa của ứng dụng — NewsLexicon).
--       status: ACTIVE (được đọc) / PAUSED (tạm ngừng đọc) / ARCHIVED (bỏ, bài cũ vẫn giữ).
--       Tình trạng lần đọc gần nhất: last_checked_at, last_success_at, last_error (ngắn, không có stack trace),
--       consecutive_failures.
--       Dữ liệu ban đầu (mọi môi trường, seeder NewsSourceSeeder chỉ THÊM mã còn thiếu, không ghi đè): 9 nguồn trong
--       nước + 15 nguồn quốc tế.
--   * Bảng mới news_articles: một bài đọc được từ một nguồn — chỉ tiêu đề, tóm tắt dạng chữ (đã bỏ HTML, tối đa 1000 ký
--       tự), đường dẫn bài và ảnh; nội dung đầy đủ ở trang của nhà xuất bản. url_key = SHA-256 (hex) của đường dẫn đã
--       chuẩn hóa (bỏ #, bỏ utm_*, không phân biệt http / https): mỗi bài một dòng.
--       Chủ đề, lĩnh vực của Khung năng lực số (Thông tư 02/2025/TT-BGDĐT), văn bản chính sách và cụm "cùng một sự
--       kiện" KHÔNG lưu: tính khi đọc trang (bộ từ khóa tốt hơn áp dụng ngay cho mọi bài cũ).
--       status: VISIBLE / HIDDEN (ẩn, vẫn giữ).
--   * Không dữ liệu theo tổ chức: tin là công khai, mọi doanh nghiệp đọc cùng một kho.
-- Rollback (Down của migration): xoá news_articles rồi news_sources.
-- ============================================================================

BEGIN;

CREATE TABLE news_sources (
    id                    uuid PRIMARY KEY,
    code                  varchar(40)  NOT NULL,                -- "BAOCHINHPHU", "NIST"
    name                  varchar(200) NOT NULL,                -- "Báo Điện tử Chính phủ"
    publisher             varchar(200) NOT NULL,                -- cơ quan chủ quản: "Văn phòng Chính phủ"
    kind                  varchar(20)  NOT NULL,                -- GOVERNMENT / ORGANIZATION / PRESS / RESEARCH / INDUSTRY
    region                varchar(10)  NOT NULL,                -- VN / INTL
    language              varchar(5)   NOT NULL,                -- vi / en
    home_url              varchar(500) NOT NULL,
    feed_url              varchar(500) NOT NULL,                -- RSS / Atom
    scope                 varchar(20)  NOT NULL,                -- FOCUSED / MIXED
    status                varchar(20)  NOT NULL,                -- ACTIVE / PAUSED / ARCHIVED
    last_checked_at       timestamptz,
    last_success_at       timestamptz,
    last_error            varchar(300),
    consecutive_failures  integer      NOT NULL DEFAULT 0,
    created_at            timestamptz  NOT NULL,
    updated_at            timestamptz  NOT NULL,
    CONSTRAINT ck_news_sources_kind CHECK (kind IN ('GOVERNMENT','ORGANIZATION','PRESS','RESEARCH','INDUSTRY')),
    CONSTRAINT ck_news_sources_region CHECK (region IN ('VN','INTL')),
    CONSTRAINT ck_news_sources_language CHECK (language IN ('vi','en')),
    CONSTRAINT ck_news_sources_scope CHECK (scope IN ('FOCUSED','MIXED')),
    CONSTRAINT ck_news_sources_status CHECK (status IN ('ACTIVE','PAUSED','ARCHIVED')),
    CONSTRAINT ck_news_sources_urls CHECK (home_url ~ '^https?://' AND feed_url ~ '^https?://'),
    CONSTRAINT ck_news_sources_failures CHECK (consecutive_failures >= 0)
);

CREATE UNIQUE INDEX ux_news_sources_code ON news_sources (code);
-- Một nguồn cho mỗi đường dẫn RSS đang dùng (nguồn đã bỏ không chặn).
CREATE UNIQUE INDEX ux_news_sources_feed_url ON news_sources (feed_url) WHERE status <> 'ARCHIVED';
CREATE INDEX ix_news_sources_status ON news_sources (status);

CREATE TABLE news_articles (
    id              uuid PRIMARY KEY,
    source_id       uuid          NOT NULL REFERENCES news_sources(id),
    url             varchar(1000) NOT NULL,
    url_key         varchar(64)   NOT NULL,                     -- SHA-256 hex của đường dẫn đã chuẩn hóa
    title           varchar(500)  NOT NULL,
    summary         varchar(1000),                              -- chữ thuần, không HTML
    image_url       varchar(1000),
    published_at    timestamptz   NOT NULL,                     -- ngày đăng (không có / ở tương lai → lúc đọc)
    fetched_at      timestamptz   NOT NULL,
    status          varchar(20)   NOT NULL,                     -- VISIBLE / HIDDEN
    created_at      timestamptz   NOT NULL,
    updated_at      timestamptz   NOT NULL,
    CONSTRAINT ck_news_articles_status CHECK (status IN ('VISIBLE','HIDDEN')),
    CONSTRAINT ck_news_articles_url CHECK (url ~ '^https?://'),
    CONSTRAINT ck_news_articles_image_url CHECK (image_url IS NULL OR image_url ~ '^https?://'),
    CONSTRAINT ck_news_articles_url_key CHECK (char_length(url_key) = 64)
);

CREATE UNIQUE INDEX ux_news_articles_url_key ON news_articles (url_key);
CREATE INDEX ix_news_articles_published_at ON news_articles (published_at DESC);
CREATE INDEX ix_news_articles_source_id_published_at ON news_articles (source_id, published_at DESC);

COMMENT ON TABLE news_sources IS
    'Nguồn tin chính thống (trong nước / quốc tế) của trang Bản tin số & AI, đọc qua RSS / Atom ở nền.';
COMMENT ON TABLE news_articles IS
    'Bài đọc được từ news_sources: tiêu đề, tóm tắt, đường dẫn; chủ đề / lĩnh vực / cụm sự kiện tính khi đọc trang.';

COMMIT;
