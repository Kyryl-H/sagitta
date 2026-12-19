-- Favorite venues of a buyer. Venues, not offers: an offer lives a few hours,
-- a venue keeps posting new ones, and /favorites shows what they have right now.

-- Up Migration

CREATE TABLE favorite_venues (
  user_id    bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  venue_id   bigint      NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, venue_id)
);

-- "Who follows this venue" (later: notify followers about new offers)
CREATE INDEX favorite_venues_venue_idx ON favorite_venues (venue_id);

-- Down Migration

DROP TABLE IF EXISTS favorite_venues;
