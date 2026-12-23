-- Migration 003: Persistent token_version for immediate access-token invalidation on password change/reset.

ALTER TABLE users
  ADD COLUMN token_version integer NOT NULL DEFAULT 0 CHECK (token_version >= 0);
