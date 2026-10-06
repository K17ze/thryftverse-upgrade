-- 347: Listing templates — reusable sell-form scaffolding per seller.
--
-- The sell composer already persists an in-progress draft (localStorage on
-- web, seller draft shelf on the hub) and the bulk/importer surfaces exist,
-- but a seller who lists the same kind of item repeatedly re-enters the
-- same category, condition, description boilerplate and price defaults on
-- every item. Depop/eBay audits flag reusable listing templates as the
-- missing seller-tooling primitive.
--
--   listing_templates — one row per saved template. `payload` carries the
--     sell-draft field subset (category, subcategory, condition, size,
--     brand, description, tags, price/originalPrice defaults,
--     sustainabilityTags, shippingMethod/shippingPayer) — the same shape
--     the web composer's persisted draft uses, minus the per-item fields
--     that can never be templated: title (item identity) and photos
--     (per-item media). The API strips any photos/media keys on write, so
--     this table can never hold a media reference.
--
-- Rows are seller-private and cascade on user deletion (GDPR Art.17).

CREATE TABLE IF NOT EXISTS listing_templates (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  -- Sell-draft field subset; see routes/listingTemplates.ts for the
  -- validated wire schema. JSONB so the draft shape can grow without a
  -- column migration per field.
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Apply telemetry — lets the picker order by recency-of-use and gives
  -- seller analytics an honest "template is earning its keep" signal.
  use_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS listing_templates_seller_idx
  ON listing_templates (seller_id, updated_at DESC);
