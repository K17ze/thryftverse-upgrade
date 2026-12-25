-- 427 down: drop the feed-mute table and its indexes.
DROP INDEX IF EXISTS feed_mutes_owner_idx;
DROP INDEX IF EXISTS feed_mutes_owner_kind_value_key;
DROP TABLE IF EXISTS feed_mutes;