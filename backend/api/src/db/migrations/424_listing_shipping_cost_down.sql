-- Rollback for the seller-declared postage cost (migration 424).

ALTER TABLE listings DROP COLUMN IF EXISTS shipping_cost_minor;