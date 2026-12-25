-- 426 down: drop the buyer size-profile table and its indexes.
DROP INDEX IF EXISTS user_sizes_owner_idx;
DROP INDEX IF EXISTS user_sizes_owner_label_key;
DROP TABLE IF EXISTS user_sizes;