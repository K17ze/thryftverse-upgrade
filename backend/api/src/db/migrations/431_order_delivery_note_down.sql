-- 431 down: drop the delivery-note column.
ALTER TABLE orders DROP COLUMN IF EXISTS delivery_note;