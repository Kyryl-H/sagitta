-- Sign in with Google: an account can have a phone + password, a Google identity, or both.

-- Up Migration

ALTER TABLE users
  ALTER COLUMN phone DROP NOT NULL,
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD COLUMN email      text,   -- from Google, only verified addresses
  ADD COLUMN google_sub text;   -- Google account id ("sub" in the ID token), never changes

ALTER TABLE users
  ADD CONSTRAINT users_google_sub_uq UNIQUE (google_sub),
  ADD CONSTRAINT users_email_chk CHECK (email IS NULL OR (length(email) <= 254 AND email ~ '^[^@\s]+@[^@\s]+$')),
  -- every account must have a way to log in
  ADD CONSTRAINT users_login_chk CHECK ((phone IS NOT NULL AND password_hash IS NOT NULL) OR google_sub IS NOT NULL);

-- One account per email, case doesn't matter
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));

-- Down Migration

-- Fails while Google-only accounts exist: they have no phone to fall back to
DROP INDEX IF EXISTS users_email_uq;
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_login_chk,
  DROP CONSTRAINT IF EXISTS users_email_chk,
  DROP CONSTRAINT IF EXISTS users_google_sub_uq,
  DROP COLUMN IF EXISTS google_sub,
  DROP COLUMN IF EXISTS email,
  ALTER COLUMN password_hash SET NOT NULL,
  ALTER COLUMN phone SET NOT NULL;
