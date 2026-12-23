-- Migration 005: Integrated diploma requirements (categories, reviews, partner license verification,
-- user suspension, report resolution, handover identity/rx verification and disposition metadata).

CREATE TABLE categories (
  id       integer PRIMARY KEY,
  name_en  text NOT NULL UNIQUE,
  name_ar  text NOT NULL
);

ALTER TABLE catalog_items ADD COLUMN category_id integer REFERENCES categories (id);
ALTER TABLE catalog_items ADD COLUMN restriction_reason text;
ALTER TABLE catalog_items ADD COLUMN active boolean NOT NULL DEFAULT true;

ALTER TABLE partners ADD COLUMN license_status text NOT NULL DEFAULT 'VERIFIED';
ALTER TABLE partners ADD CONSTRAINT partners_license_status_check CHECK (license_status IN ('PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED'));
ALTER TABLE partners ADD COLUMN license_verified_at timestamptz;
ALTER TABLE partners ADD COLUMN license_verified_by text REFERENCES users (id);
ALTER TABLE partners ADD COLUMN license_note text;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_constraint_3;
ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('ACTIVE', 'SUSPENDED', 'BLOCKED', 'DELETED'));
ALTER TABLE users ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE reviews (
  id                 text PRIMARY KEY,
  listing_id         text NOT NULL REFERENCES listings (id) ON DELETE CASCADE,
  reviewer_id        text NOT NULL REFERENCES users (id),
  decision           text NOT NULL CHECK (decision IN ('APPROVE', 'REJECT', 'REQUEST_INFO')),
  chk_identity       boolean NOT NULL DEFAULT false,
  chk_expiry         boolean NOT NULL DEFAULT false,
  chk_packaging      boolean NOT NULL DEFAULT false,
  chk_storage        boolean NOT NULL DEFAULT false,
  chk_not_restricted boolean NOT NULL DEFAULT false,
  note               text,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE SEQUENCE IF NOT EXISTS reviews_seq;
ALTER TABLE reviews ADD COLUMN seq bigint NOT NULL DEFAULT nextval('reviews_seq');
CREATE INDEX reviews_listing_idx ON reviews (listing_id, created_at DESC, seq DESC);

ALTER TABLE reports ADD COLUMN resolution_note text;
ALTER TABLE reports ADD COLUMN resolved_by text REFERENCES users (id);
ALTER TABLE reports ADD COLUMN resolved_at timestamptz;

ALTER TABLE handovers ADD COLUMN identity_checked boolean NOT NULL DEFAULT false;
ALTER TABLE handovers ADD COLUMN prescription_verified boolean;
ALTER TABLE handovers ADD COLUMN disposition_note text;
ALTER TABLE handovers ADD COLUMN disposition_by text REFERENCES users (id);
ALTER TABLE handovers ADD COLUMN disposition_at timestamptz;
