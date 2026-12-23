-- Migration 004: Bind refresh_tokens to the authenticating user's token_version.

ALTER TABLE refresh_tokens
  ADD COLUMN token_version integer NOT NULL DEFAULT 0 CHECK (token_version >= 0);
