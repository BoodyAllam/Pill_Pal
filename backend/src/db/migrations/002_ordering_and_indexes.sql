-- Migration 002: Deterministic sequence tie-breakers and operational indexes.

CREATE SEQUENCE IF NOT EXISTS listing_images_seq;
CREATE SEQUENCE IF NOT EXISTS notifications_seq;
CREATE SEQUENCE IF NOT EXISTS audit_logs_seq;

ALTER TABLE listing_images ADD COLUMN seq bigint NOT NULL DEFAULT nextval('listing_images_seq');
ALTER TABLE notifications  ADD COLUMN seq bigint NOT NULL DEFAULT nextval('notifications_seq');
ALTER TABLE audit_logs     ADD COLUMN seq bigint NOT NULL DEFAULT nextval('audit_logs_seq');

CREATE INDEX listing_images_order_idx      ON listing_images (listing_id, created_at ASC, seq ASC);
CREATE INDEX notifications_user_order_idx  ON notifications (user_id, created_at DESC, seq DESC);
CREATE INDEX audit_logs_order_idx          ON audit_logs (created_at DESC, seq DESC);

CREATE INDEX listings_search_idx           ON listings (status, governorate_id, expiry_date);
CREATE INDEX requests_respond_by_idx       ON requests (respond_by) WHERE status = 'SUBMITTED';
CREATE INDEX requests_partner_status_idx   ON requests (partner_id, status);
