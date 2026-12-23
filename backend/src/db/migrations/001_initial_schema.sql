-- Migration 001: Baseline PillPal schema (17 tables).

CREATE TABLE governorates (
  id        integer PRIMARY KEY,
  name_en   text NOT NULL,
  name_ar   text NOT NULL,
  lat       double precision NOT NULL,
  lng       double precision NOT NULL
);

CREATE TABLE partners (
  id             text PRIMARY KEY,
  type           text NOT NULL CHECK (type IN ('PHARMACY', 'NGO')),
  name_en        text NOT NULL,
  name_ar        text NOT NULL,
  address_en     text NOT NULL,
  address_ar     text NOT NULL,
  governorate_id integer NOT NULL REFERENCES governorates (id),
  license_no     text NOT NULL,
  license_expiry date NOT NULL,
  lat            double precision NOT NULL,
  lng            double precision NOT NULL,
  working_hours  text NOT NULL,
  status         text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE'))
);

CREATE TABLE users (
  id                  text PRIMARY KEY,
  name                text NOT NULL,
  mobile              text NOT NULL UNIQUE,
  email               text UNIQUE,
  password_hash       text NOT NULL,
  role                text NOT NULL DEFAULT 'MEMBER'
                      CHECK (role IN ('MEMBER', 'REVIEWER', 'PARTNER_STAFF', 'ADMIN', 'AUDITOR')),
  governorate_id      integer REFERENCES governorates (id),
  area                text,
  language            text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ar')),
  verification_level  integer NOT NULL DEFAULT 0,
  status              text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'BLOCKED', 'DELETED')),
  block_reason        text,
  partner_id          text REFERENCES partners (id),
  policy_version      text NOT NULL,
  policy_accepted_at  timestamptz NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE otp_challenges (
  key           text PRIMARY KEY,
  purpose       text NOT NULL CHECK (purpose IN ('REGISTER', 'RESET')),
  mobile        text NOT NULL,
  code_hash     text NOT NULL,
  attempts      integer NOT NULL DEFAULT 0,
  expires_at    timestamptz NOT NULL,
  last_sent_at  timestamptz NOT NULL,
  payload       jsonb
);

CREATE TABLE refresh_tokens (
  id          text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users (id),
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

CREATE TABLE catalog_items (
  id                text PRIMARY KEY,
  name_en           text NOT NULL,
  name_ar           text NOT NULL,
  active_ingredient text NOT NULL,
  strength          text NOT NULL,
  dosage_form       text NOT NULL,
  category          text,
  rx_required       boolean NOT NULL DEFAULT false,
  restricted        boolean NOT NULL DEFAULT false
);

CREATE TABLE listings (
  id                text PRIMARY KEY,
  donor_id          text NOT NULL REFERENCES users (id),
  catalog_id        text REFERENCES catalog_items (id),
  name_en           text NOT NULL,
  name_ar           text NOT NULL,
  active_ingredient text NOT NULL,
  strength          text NOT NULL,
  dosage_form       text NOT NULL,
  quantity          integer NOT NULL CHECK (quantity >= 0),
  expiry_date       date NOT NULL,
  batch_no          text,
  storage_condition text NOT NULL,
  pack_status       text NOT NULL,
  governorate_id    integer NOT NULL REFERENCES governorates (id),
  area              text NOT NULL,
  lat               double precision NOT NULL,
  lng               double precision NOT NULL,
  partner_id        text NOT NULL REFERENCES partners (id),
  rx_required       boolean NOT NULL DEFAULT false,
  status            text NOT NULL CHECK (status IN (
    'DRAFT', 'PENDING_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'RESERVED',
    'RECEIVED_BY_PARTNER', 'COMPLETED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'UNPUBLISHED')),
  reviewer_id       text REFERENCES users (id),
  review_note       text,
  reviewed_at       timestamptz,
  submitted_at      timestamptz,
  declared_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listings_status_idx ON listings (status);
CREATE INDEX listings_donor_idx ON listings (donor_id);

CREATE TABLE listing_images (
  id          text PRIMARY KEY,
  listing_id  text NOT NULL REFERENCES listings (id) ON DELETE CASCADE,
  type        text NOT NULL CHECK (type IN ('FRONT', 'EXPIRY', 'SEAL', 'OTHER')),
  storage_uri text NOT NULL,
  checksum    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listing_images_listing_idx ON listing_images (listing_id);

CREATE TABLE requests (
  id               text PRIMARY KEY,
  listing_id       text NOT NULL REFERENCES listings (id),
  seeker_id        text NOT NULL REFERENCES users (id),
  quantity         integer NOT NULL CHECK (quantity > 0),
  partner_id       text NOT NULL REFERENCES partners (id),
  prescription_uri text,
  status           text NOT NULL CHECK (status IN (
    'SUBMITTED', 'ACCEPTED', 'AWAITING_DROPOFF', 'READY_FOR_COLLECTION', 'COMPLETED',
    'DECLINED', 'EXPIRED', 'CANCELLED', 'REJECTED_AT_INSPECTION')),
  respond_by       timestamptz NOT NULL,
  cancel_reason    text,
  cancelled_by     text REFERENCES users (id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX requests_listing_idx ON requests (listing_id);
CREATE INDEX requests_seeker_idx ON requests (seeker_id);
CREATE INDEX requests_status_idx ON requests (status);

CREATE TABLE handovers (
  request_id           text PRIMARY KEY REFERENCES requests (id),
  dropoff_code         text NOT NULL,
  collection_code      text NOT NULL,
  codes_expire_at      timestamptz NOT NULL,
  dropoff_used_at      timestamptz,
  collection_used_at   timestamptz,
  inspection_result    text CHECK (inspection_result IS NULL OR inspection_result IN ('ACCEPTED', 'REJECTED')),
  inspection_checklist jsonb,
  inspection_note      text,
  received_staff_id    text REFERENCES users (id),
  received_at          timestamptz,
  released_staff_id    text REFERENCES users (id),
  released_at          timestamptz,
  needs_disposition    boolean NOT NULL DEFAULT false,
  disposition          text,
  UNIQUE (dropoff_code),
  UNIQUE (collection_code)
);

CREATE TABLE notifications (
  id          text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES users (id),
  template    text NOT NULL,
  params      jsonb NOT NULL DEFAULT '{}',
  mandatory   boolean NOT NULL DEFAULT false,
  channels    text[] NOT NULL DEFAULT '{}',
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE notification_preferences (
  user_id  text PRIMARY KEY REFERENCES users (id),
  push     boolean NOT NULL DEFAULT true,
  sms      boolean NOT NULL DEFAULT true,
  email    boolean NOT NULL DEFAULT false
);

CREATE TABLE reports (
  id           text PRIMARY KEY,
  reporter_id  text NOT NULL REFERENCES users (id),
  target_type  text NOT NULL CHECK (target_type IN ('LISTING', 'USER', 'REQUEST')),
  target_id    text NOT NULL,
  category     text NOT NULL,
  description  text NOT NULL,
  status       text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE devices (
  user_id    text NOT NULL REFERENCES users (id),
  token      text NOT NULL,
  platform   text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, token)
);

CREATE TABLE business_params (
  key         text PRIMARY KEY,
  value       integer NOT NULL
);
INSERT INTO business_params (key, value) VALUES
  ('minValidityDays', 90),
  ('reviewSlaHours', 24),
  ('donorResponseHours', 48),
  ('holdingDays', 7),
  ('maxActiveRequests', 3),
  ('codeValidityDays', 7);

CREATE TABLE restricted_terms (
  term text PRIMARY KEY
);

CREATE TABLE audit_logs (
  id           text PRIMARY KEY,
  actor_id     text,
  role         text,
  action       text NOT NULL,
  object_type  text,
  object_id    text,
  ip           text,
  details      jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_created_idx ON audit_logs (created_at DESC);
