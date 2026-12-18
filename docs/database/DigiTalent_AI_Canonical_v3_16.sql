-- ============================================================================
-- DigiTalent AI — Canonical Database Schema v3.16
-- Target: PostgreSQL 16+
-- Source: DigiTalent_AI_Canonical_v3_15.sql + thanh toán mua khóa học của doanh nghiệp qua payOS
--
-- This file is the SINGLE SOURCE OF TRUTH for the data model in v3.16.
-- EF Core configuration and migration are written to match it (migration AddCoursePayments).
--
-- Changes v3.15 -> v3.16 (spec docs/specs/2026-12-07-payos-course-checkout.md):
--   * Bảng mới course_payments: một lần thanh toán của doanh nghiệp cho một giỏ khóa học (một hay nhiều khóa có phí,
--       khóa Nâng cao kèm khóa Trung cấp cùng lĩnh vực khi chưa có). Khóa chỉ được mở (course_orders) khi lần thanh toán
--       chuyển sang PAID — trước đây đơn được ghi ngay khi bấm mua, chưa trả tiền đã học được.
--       provider: PAYOS = cổng payOS (link + mã VietQR thật); NONE = không có cổng thanh toán, chỉ khi cấu hình cho phép
--         (CoursePayments:AllowWithoutGateway, môi trường demo / phát triển): mở khóa ngay, ghi lại để đối soát.
--       status: PENDING (chờ chuyển khoản) / PAID (đã nhận đủ tiền, khóa đã mở) / CANCELLED (người mua hủy, hoặc tạo
--         giao dịch mới thay thế) / EXPIRED (hết hạn chưa trả) / FAILED (cổng thanh toán không tạo được link).
--         Tiền về sau khi đã CANCELLED / EXPIRED vẫn được ghi nhận: giao dịch chuyển PAID và khóa được mở (tiền đã nhận).
--       order_code: orderCode gửi payOS (số nguyên dương ≤ 2^53 − 1), duy nhất, không trùng orders.order_code của gói cá nhân.
--       lines (jsonb): các khóa của giỏ lúc tạo, mỗi dòng {code, platformCourseId, title, amount, boughtWith}; amount = tổng.
--       buyer_*: người đại diện doanh nghiệp nhập ở trang thanh toán (gửi payOS để in trên giao dịch).
--       checkout_url / qr_code / payment_link_id / account_*: trả về từ payOS khi tạo link.
--       paid_amount, provider_reference: số tiền và mã giao dịch ngân hàng payOS báo về.
--       row_version: khóa lạc quan — webhook, trang thanh toán và job đối soát có thể cùng ghi PAID; chỉ một lần mở khóa.
--   * course_orders.payment_id (nullable): giao dịch đã mở khóa này (null với đơn cũ và đơn do seed / cấp tay).
--   * payment_events (v3.0) được dùng chung: webhook payOS của giao dịch khóa học cũng được ghi vào đó.
-- Rollback (Down của migration): bỏ course_orders.payment_id rồi xoá course_payments.
-- ============================================================================

BEGIN;

CREATE TABLE course_payments (
    id                   uuid PRIMARY KEY,
    organization_id      uuid         NOT NULL,
    order_code           bigint       NOT NULL,
    provider             varchar(20)  NOT NULL,                -- PAYOS / NONE
    status               varchar(20)  NOT NULL,                -- PENDING / PAID / CANCELLED / EXPIRED / FAILED
    amount               bigint       NOT NULL,                -- VND, tổng các dòng
    currency             varchar(3)   NOT NULL DEFAULT 'VND',
    description          varchar(25)  NOT NULL,                -- nội dung chuyển khoản gửi payOS (payOS giới hạn 25 ký tự)
    lines                jsonb        NOT NULL,                -- [{code, platformCourseId, title, amount, boughtWith}]
    note                 varchar(1000),
    buyer_name           varchar(200),
    buyer_email          varchar(254),
    buyer_phone          varchar(30),
    payment_link_id      varchar(100),
    checkout_url         varchar(500),
    qr_code              text,
    account_bin          varchar(20),
    account_number       varchar(50),
    account_name         varchar(200),
    expires_at           timestamptz  NOT NULL,
    paid_at              timestamptz,
    paid_amount          bigint,
    provider_reference   varchar(100),
    cancelled_at         timestamptz,
    cancel_reason        varchar(500),
    failure_code         varchar(50),
    row_version          integer      NOT NULL DEFAULT 0,
    created_by_user_id   uuid         NOT NULL,
    created_at           timestamptz  NOT NULL,
    updated_at           timestamptz  NOT NULL,
    CONSTRAINT fk_course_payments_organizations_organization_id FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_course_payments_users_created_by_user_id FOREIGN KEY (created_by_user_id) REFERENCES users (id),
    CONSTRAINT ck_course_payments_provider CHECK (provider IN ('PAYOS','NONE')),
    CONSTRAINT ck_course_payments_status CHECK (status IN ('PENDING','PAID','CANCELLED','EXPIRED','FAILED')),
    CONSTRAINT ck_course_payments_amount CHECK (amount > 0),
    CONSTRAINT ck_course_payments_order_code CHECK (order_code > 0 AND order_code <= 9007199254740991),
    CONSTRAINT ck_course_payments_paid CHECK (status <> 'PAID' OR paid_at IS NOT NULL)
);

CREATE UNIQUE INDEX ux_course_payments_order_code ON course_payments (order_code);
CREATE INDEX ix_course_payments_org_created ON course_payments (organization_id, created_at DESC);
CREATE INDEX ix_course_payments_status_created ON course_payments (status, created_at);
CREATE INDEX ix_course_payments_created_by_user_id ON course_payments (created_by_user_id);

COMMENT ON TABLE course_payments IS
    'Thanh toán của doanh nghiệp cho một giỏ khóa học (payOS). Khóa chỉ mở (course_orders) khi giao dịch PAID.';
COMMENT ON COLUMN course_payments.order_code IS 'orderCode của payOS, duy nhất (không trùng orders.order_code).';
COMMENT ON COLUMN course_payments.lines IS 'Các khóa trong giỏ lúc tạo: [{code, platformCourseId, title, amount, boughtWith}].';
COMMENT ON COLUMN course_payments.row_version IS 'Khóa lạc quan: chỉ một lần ghi PAID mở khóa.';

ALTER TABLE course_orders ADD COLUMN payment_id uuid;
ALTER TABLE course_orders
    ADD CONSTRAINT fk_course_orders_course_payments_payment_id FOREIGN KEY (payment_id) REFERENCES course_payments (id);
CREATE INDEX ix_course_orders_payment_id ON course_orders (payment_id);

COMMENT ON COLUMN course_orders.payment_id IS 'Giao dịch đã mở khóa này (null với đơn cũ, seed hoặc cấp tay).';

COMMIT;
