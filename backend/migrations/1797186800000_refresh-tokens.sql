-- Refresh tokens: one row per logged-in device.
-- The token itself lives only in the user's cookie, here we keep its id (jti) to be able to revoke it.

-- Up Migration

CREATE TABLE refresh_tokens (
  id           uuid        PRIMARY KEY,                -- jti from the refresh JWT
  user_id      bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,                            -- set on logout, rotation or theft detection
  replaced_by  uuid,                                   -- next token after rotation
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refresh_tokens_expiry_chk CHECK (expires_at > created_at)
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id) WHERE revoked_at IS NULL;
-- for a future cleanup job that deletes old rows
CREATE INDEX refresh_tokens_expires_idx ON refresh_tokens (expires_at);


-- Down Migration
DROP TABLE IF EXISTS refresh_tokens;
