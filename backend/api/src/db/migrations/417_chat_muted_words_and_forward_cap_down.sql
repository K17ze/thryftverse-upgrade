-- Down migration for 417_chat_muted_words_and_forward_cap.sql
-- Drops the forward-window index and the receiver muted-words column.

DROP INDEX IF EXISTS chat_messages_forward_window_idx;

ALTER TABLE users
  DROP COLUMN IF EXISTS muted_words;