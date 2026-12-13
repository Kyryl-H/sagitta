-- Initial schema for Izhyk MVP.
-- Money is stored in kopecks (integer), all times are timestamptz.

-- Up Migration

-- Shared trigger function: keeps updated_at fresh on every UPDATE
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TYPE user_role AS ENUM ('buyer', 'venue', 'fund', 'admin');

CREATE TABLE users (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  phone              text        NOT NULL,                 -- login, normalized to +380XXXXXXXXX
  password_hash      text        NOT NULL,                 -- argon2
  role               user_role   NOT NULL,
  name               text        NOT NULL,
  token_version      integer     NOT NULL DEFAULT 0,       -- bump to log out all sessions
  terms_accepted_at  timestamptz NOT NULL,
  terms_version      text        NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_phone_uq    UNIQUE (phone),
  CONSTRAINT users_phone_chk   CHECK (phone ~ '^\+380[0-9]{9}$'),
  CONSTRAINT users_name_chk    CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  CONSTRAINT users_token_chk   CHECK (token_version >= 0)
);

CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- Down Migration
-- Drop in reverse order: children before parents.
DROP TABLE IF EXISTS users;
DROP TYPE  IF EXISTS user_role;
DROP FUNCTION IF EXISTS set_updated_at();
