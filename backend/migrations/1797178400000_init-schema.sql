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

CREATE TYPE org_status        AS ENUM ('pending', 'verified', 'rejected', 'archived');
CREATE TYPE venue_member_role AS ENUM ('owner', 'manager', 'staff');

CREATE TABLE venues (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                 text             NOT NULL,
  address              text             NOT NULL,
  lat                  double precision NOT NULL,
  lng                  double precision NOT NULL,
  phone                text             NOT NULL,
  opening_hours        text             NOT NULL,
  photo_url            text,                               -- optional, Cloudinary
  payout_iban          text,
  quality_accepted_at  timestamptz      NOT NULL,          -- venue accepted food quality rules
  status               org_status       NOT NULL DEFAULT 'pending',
  reject_reason        text,
  verified_at          timestamptz,
  verified_by          bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at           timestamptz      NOT NULL DEFAULT now(),
  updated_at           timestamptz      NOT NULL DEFAULT now(),
  CONSTRAINT venues_name_chk     CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  CONSTRAINT venues_lat_chk      CHECK (lat BETWEEN -90 AND 90),
  CONSTRAINT venues_lng_chk      CHECK (lng BETWEEN -180 AND 180),
  CONSTRAINT venues_phone_chk    CHECK (phone ~ '^\+380[0-9]{9}$'),
  CONSTRAINT venues_iban_chk     CHECK (payout_iban IS NULL OR payout_iban ~ '^UA[0-9]{27}$'),
  CONSTRAINT venues_rejected_chk CHECK (status <> 'rejected' OR reject_reason IS NOT NULL),
  CONSTRAINT venues_verified_chk CHECK (status <> 'verified' OR verified_at IS NOT NULL)
);
CREATE INDEX venues_status_idx ON venues (status);

CREATE TRIGGER venues_set_updated_at BEFORE UPDATE ON venues
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Who can manage a venue (owner/manager/staff); many-to-many users <-> venues
CREATE TABLE venue_members (
  user_id     bigint            NOT NULL REFERENCES users (id)  ON DELETE CASCADE,
  venue_id    bigint            NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
  role        venue_member_role NOT NULL DEFAULT 'owner',
  created_at  timestamptz       NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, venue_id)
);
CREATE INDEX venue_members_venue_idx ON venue_members (venue_id);

CREATE TYPE offer_category AS ENUM ('bakery', 'ready_meal', 'dessert', 'groceries', 'drinks', 'other');
CREATE TYPE offer_status   AS ENUM ('active', 'withdrawn', 'expired', 'donated');

CREATE TABLE offers (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venue_id              bigint         NOT NULL REFERENCES venues (id) ON DELETE RESTRICT,
  title                 text           NOT NULL,
  description           text,
  category              offer_category NOT NULL,
  photo_url             text,
  price_kop             integer        NOT NULL,           -- money in kopecks, never float
  old_price_kop         integer        NOT NULL,
  qty_total             integer        NOT NULL,           -- pieces or portions
  qty_left              integer        NOT NULL,
  pickup_from           timestamptz    NOT NULL,
  pickup_until          timestamptz    NOT NULL,
  status                offer_status   NOT NULL DEFAULT 'active',
  copied_from_offer_id  bigint REFERENCES offers (id) ON DELETE SET NULL,
  created_by            bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at            timestamptz    NOT NULL DEFAULT now(),
  updated_at            timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT offers_id_venue_uq   UNIQUE (id, venue_id),   -- target for composite FKs below
  CONSTRAINT offers_title_chk     CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT offers_price_chk     CHECK (price_kop > 0 AND old_price_kop > price_kop),
  CONSTRAINT offers_qty_total_chk CHECK (qty_total BETWEEN 1 AND 999),
  CONSTRAINT offers_qty_left_chk  CHECK (qty_left BETWEEN 0 AND qty_total),
  CONSTRAINT offers_donated_chk   CHECK (status <> 'donated' OR qty_left = 0),
  -- pickup window: from < until, and no more than 24 hours ahead
  CONSTRAINT offers_window_chk    CHECK (pickup_from < pickup_until),
  CONSTRAINT offers_horizon_chk   CHECK (pickup_until > created_at
                                         AND pickup_until <= created_at + interval '24 hours')
);
CREATE INDEX offers_active_idx        ON offers (pickup_until) WHERE status = 'active';
CREATE INDEX offers_venue_created_idx ON offers (venue_id, created_at DESC);
-- "repeat yesterday": an offer can be copied only once (double-click protection)
CREATE UNIQUE INDEX offers_copied_from_uq ON offers (copied_from_offer_id)
  WHERE copied_from_offer_id IS NOT NULL;

CREATE TRIGGER offers_set_updated_at BEFORE UPDATE ON offers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TYPE reservation_status AS ENUM ('pending_payment', 'payment_failed', 'active',
                                        'picked_up', 'cancelled', 'expired');
CREATE TYPE cancel_reason      AS ENUM ('buyer', 'venue_unavailable', 'admin');

CREATE TABLE reservations (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offer_id        bigint             NOT NULL,
  venue_id        bigint             NOT NULL,
  buyer_id        bigint             NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  quantity        integer            NOT NULL,             -- no upper limit, checked against qty_left in code
  code            char(4)            NOT NULL,             -- pickup code shown to buyer
  status          reservation_status NOT NULL DEFAULT 'pending_payment',
  unit_price_kop  integer            NOT NULL,             -- price snapshot at booking time
  total_kop       integer            NOT NULL,
  pay_until       timestamptz        NOT NULL,             -- created_at + 15 min payment hold
  expires_at      timestamptz        NOT NULL,             -- pickup_until + 15 min grace (no-show after this)
  created_at      timestamptz        NOT NULL DEFAULT now(),
  paid_at         timestamptz,
  picked_up_at    timestamptz,
  picked_up_by    bigint REFERENCES users (id) ON DELETE SET NULL,
  cancelled_at    timestamptz,
  cancel_reason   cancel_reason,
  CONSTRAINT reservations_offer_venue_fk FOREIGN KEY (offer_id, venue_id)
    REFERENCES offers (id, venue_id) ON DELETE RESTRICT,
  CONSTRAINT reservations_qty_chk       CHECK (quantity >= 1),
  CONSTRAINT reservations_code_chk      CHECK (code ~ '^[0-9]{4}$'),
  CONSTRAINT reservations_money_chk     CHECK (unit_price_kop > 0 AND total_kop = unit_price_kop * quantity),
  CONSTRAINT reservations_hold_chk      CHECK (pay_until <= created_at + interval '15 minutes'),
  CONSTRAINT reservations_deadline_chk  CHECK (pay_until <= expires_at),
  CONSTRAINT reservations_paid_chk      CHECK ((status IN ('pending_payment', 'payment_failed')) = (paid_at IS NULL)),
  CONSTRAINT reservations_picked_chk    CHECK ((status = 'picked_up') = (picked_up_at IS NOT NULL)),
  CONSTRAINT reservations_cancelled_chk CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL
                                                                         AND cancel_reason IS NOT NULL))
);
-- code is unique among "live" reservations of one venue
CREATE UNIQUE INDEX reservations_live_code_uq ON reservations (venue_id, code)
  WHERE status IN ('pending_payment', 'active');
CREATE INDEX reservations_buyer_idx  ON reservations (buyer_id, created_at DESC);
CREATE INDEX reservations_venue_idx  ON reservations (venue_id, created_at DESC);
CREATE INDEX reservations_offer_idx  ON reservations (offer_id);
-- fast lookups for cron/lazy expiry and the "max 2 unpaid" check
CREATE INDEX reservations_pay_idx    ON reservations (buyer_id, pay_until) WHERE status = 'pending_payment';
CREATE INDEX reservations_expire_idx ON reservations (expires_at)          WHERE status = 'active';

CREATE TYPE payment_provider AS ENUM ('wayforpay', 'monobank');
CREATE TYPE payment_status   AS ENUM ('pending', 'succeeded', 'failed', 'expired');
CREATE TYPE refund_status    AS ENUM ('pending', 'succeeded', 'failed');
CREATE TYPE payout_status    AS ENUM ('pending', 'paid');

-- Weekly payout to a venue (10% commission, min 5 UAH per payment)
CREATE TABLE venue_payouts (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venue_id        bigint        NOT NULL REFERENCES venues (id) ON DELETE RESTRICT,
  period_start    date          NOT NULL,
  period_end      date          NOT NULL,
  payments_count  integer       NOT NULL,
  gross_kop       integer       NOT NULL,
  commission_kop  integer       NOT NULL,
  net_kop         integer       NOT NULL,
  status          payout_status NOT NULL DEFAULT 'pending',
  paid_at         timestamptz,
  paid_by         bigint REFERENCES users (id) ON DELETE SET NULL,
  reference       text,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT venue_payouts_period_uq  UNIQUE (venue_id, period_start),
  CONSTRAINT venue_payouts_period_chk CHECK (period_end > period_start),
  CONSTRAINT venue_payouts_money_chk  CHECK (payments_count > 0 AND gross_kop > 0
                                             AND commission_kop BETWEEN 0 AND gross_kop
                                             AND net_kop = gross_kop - commission_kop),
  CONSTRAINT venue_payouts_paid_chk   CHECK ((status = 'paid') = (paid_at IS NOT NULL))
);
CREATE INDEX venue_payouts_status_idx ON venue_payouts (status, period_start);

-- One payment per reservation; marked succeeded only by a verified webhook
CREATE TABLE payments (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reservation_id       bigint           NOT NULL REFERENCES reservations (id) ON DELETE RESTRICT,
  provider             payment_provider NOT NULL,
  external_id          text,                               -- orderReference at the provider
  amount_kop           integer          NOT NULL,
  commission_kop       integer          NOT NULL,
  currency             char(3)          NOT NULL DEFAULT 'UAH',
  status               payment_status   NOT NULL DEFAULT 'pending',
  paid_at              timestamptz,
  refund_status        refund_status,
  refund_requested_at  timestamptz,
  refunded_at          timestamptz,
  refund_external_id   text,
  refund_error         text,
  payout_id            bigint REFERENCES venue_payouts (id) ON DELETE RESTRICT,
  webhook_payload      jsonb,
  webhook_received_at  timestamptz,
  created_at           timestamptz      NOT NULL DEFAULT now(),
  updated_at           timestamptz      NOT NULL DEFAULT now(),
  CONSTRAINT payments_reservation_uq UNIQUE (reservation_id),
  CONSTRAINT payments_external_uq    UNIQUE (provider, external_id),  -- webhook idempotency
  CONSTRAINT payments_currency_chk   CHECK (currency = 'UAH'),
  CONSTRAINT payments_money_chk      CHECK (amount_kop > 0 AND commission_kop BETWEEN 0 AND amount_kop),
  CONSTRAINT payments_paid_chk       CHECK ((status = 'succeeded') = (paid_at IS NOT NULL)),
  CONSTRAINT payments_refund_chk     CHECK (refund_status IS NULL
                                            OR (status = 'succeeded' AND refund_requested_at IS NOT NULL)),
  CONSTRAINT payments_refunded_chk   CHECK ((refund_status IS NOT DISTINCT FROM 'succeeded') = (refunded_at IS NOT NULL)),
  CONSTRAINT payments_payout_chk     CHECK (payout_id IS NULL OR (status = 'succeeded' AND refund_status IS NULL))
);
CREATE INDEX payments_pending_idx ON payments (created_at)          WHERE status = 'pending';
CREATE INDEX payments_refund_idx  ON payments (refund_requested_at) WHERE refund_status IN ('pending', 'failed');
CREATE INDEX payments_payout_idx  ON payments (payout_id)           WHERE payout_id IS NOT NULL;

CREATE TRIGGER payments_set_updated_at BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TYPE donation_status AS ENUM ('offered', 'accepted', 'expired');

CREATE TABLE funds (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        bigint      NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  name           text        NOT NULL,
  address        text,
  phone          text        NOT NULL,
  description    text,
  status         org_status  NOT NULL DEFAULT 'pending',
  reject_reason  text,
  verified_at    timestamptz,
  verified_by    bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT funds_user_uq      UNIQUE (user_id),
  CONSTRAINT funds_rejected_chk CHECK (status <> 'rejected' OR reject_reason IS NOT NULL),
  CONSTRAINT funds_verified_chk CHECK (status <> 'verified' OR verified_at IS NOT NULL)
);
CREATE INDEX funds_status_idx ON funds (status);

CREATE TRIGGER funds_set_updated_at BEFORE UPDATE ON funds
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Leftovers offered to funds; first fund to accept gets them
CREATE TABLE donations (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offer_id      bigint          NOT NULL,
  venue_id      bigint          NOT NULL,
  fund_id       bigint REFERENCES funds (id) ON DELETE RESTRICT,
  quantity      integer         NOT NULL,
  status        donation_status NOT NULL DEFAULT 'offered',
  pickup_until  timestamptz     NOT NULL,
  note          text,
  created_by    bigint REFERENCES users (id) ON DELETE SET NULL,
  accepted_by   bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at    timestamptz     NOT NULL DEFAULT now(),
  accepted_at   timestamptz,
  CONSTRAINT donations_offer_venue_fk FOREIGN KEY (offer_id, venue_id)
    REFERENCES offers (id, venue_id) ON DELETE RESTRICT,
  CONSTRAINT donations_offer_uq   UNIQUE (offer_id),
  CONSTRAINT donations_qty_chk    CHECK (quantity > 0),
  CONSTRAINT donations_pickup_chk CHECK (pickup_until > created_at),
  CONSTRAINT donations_accept_chk CHECK ((status = 'accepted') = (fund_id IS NOT NULL AND accepted_at IS NOT NULL))
);
CREATE INDEX donations_open_idx  ON donations (pickup_until)             WHERE status = 'offered';
CREATE INDEX donations_fund_idx  ON donations (fund_id, accepted_at DESC) WHERE fund_id IS NOT NULL;
CREATE INDEX donations_venue_idx ON donations (venue_id, created_at DESC);


-- Down Migration
-- Drop in reverse order: children before parents.
DROP TABLE IF EXISTS donations, funds;
DROP TYPE  IF EXISTS donation_status;
DROP TABLE IF EXISTS payments, venue_payouts;
DROP TYPE  IF EXISTS payout_status, refund_status, payment_status, payment_provider;
DROP TABLE IF EXISTS reservations;
DROP TYPE  IF EXISTS cancel_reason, reservation_status;
DROP TABLE IF EXISTS offers;
DROP TYPE  IF EXISTS offer_status, offer_category;
DROP TABLE IF EXISTS venue_members, venues;
DROP TYPE  IF EXISTS venue_member_role, org_status;
DROP TABLE IF EXISTS users;
DROP TYPE  IF EXISTS user_role;
DROP FUNCTION IF EXISTS set_updated_at();
