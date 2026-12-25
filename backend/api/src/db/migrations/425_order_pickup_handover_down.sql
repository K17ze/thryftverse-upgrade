-- 425 down: drop the in-person handover columns and their unique index.
DROP INDEX IF EXISTS orders_pickup_handover_code_key;

ALTER TABLE orders
  DROP COLUMN IF EXISTS pickup_handover_confirmed_at;

ALTER TABLE orders
  DROP COLUMN IF EXISTS pickup_handover_code;