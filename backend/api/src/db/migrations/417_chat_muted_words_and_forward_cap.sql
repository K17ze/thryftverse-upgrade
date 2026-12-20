-- 417: receiver-side muted words + forward anti-spam window index (wave 98)
--
-- Part 1 — users.muted_words: the viewer's own word list. A message that
-- contains one of the RECEIVER's muted words is not deleted, not altered and
-- never blocked at send: the sender's message is real. The receiver chose to
-- mute, so the word list is a per-account viewer preference — the same
-- grammar as personalisation_gender_filter (105) and the chat-privacy
-- columns. Bounded at the API (100 words, 50 chars each) so the column can
-- never grow into an unbounded list.
--
-- Part 2 — a partial index for the forward cap's window count. The send
-- path counts this user's forwarded inserts inside a rolling window
-- (metadata ? 'forwardedFromMessageId'); the partial index keeps that count
-- to exactly the rows it reads instead of scanning every message the user
-- ever sent.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS muted_words TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS chat_messages_forward_window_idx
  ON chat_messages (sender_user_id, created_at)
  WHERE metadata ? 'forwardedFromMessageId';