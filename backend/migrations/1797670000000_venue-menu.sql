-- Venue menu: what a venue usually has left at the end of the day.
-- "Post all" turns ticked menu items into offers in one click (POST /offers/bulk).

-- Up Migration

CREATE TABLE menu_items (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venue_id          bigint         NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
  title             text           NOT NULL,
  description       text,
  category          offer_category NOT NULL,
  photo_url         text,                    -- Cloudinary, izhyk/menu; copied into offers
  regular_price_kop integer        NOT NULL, -- the usual price; becomes old_price_kop of an offer
  default_quantity  integer        NOT NULL DEFAULT 1,
  created_at        timestamptz    NOT NULL DEFAULT now(),
  updated_at        timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT menu_items_title_chk       CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT menu_items_description_chk CHECK (description IS NULL OR length(description) <= 500),
  CONSTRAINT menu_items_price_chk       CHECK (regular_price_kop BETWEEN 100 AND 5000000),
  CONSTRAINT menu_items_quantity_chk    CHECK (default_quantity BETWEEN 1 AND 999)
);
CREATE INDEX menu_items_venue_idx ON menu_items (venue_id);

CREATE TRIGGER menu_items_set_updated_at BEFORE UPDATE ON menu_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Which menu item an offer was posted from: "already on sale" in the menu, stats later.
-- A deleted menu item keeps its old offers.
ALTER TABLE offers
  ADD COLUMN menu_item_id bigint REFERENCES menu_items (id) ON DELETE SET NULL;
CREATE INDEX offers_menu_item_idx ON offers (menu_item_id) WHERE menu_item_id IS NOT NULL;

-- Down Migration

DROP INDEX IF EXISTS offers_menu_item_idx;
ALTER TABLE offers DROP COLUMN IF EXISTS menu_item_id;
DROP TABLE IF EXISTS menu_items;
