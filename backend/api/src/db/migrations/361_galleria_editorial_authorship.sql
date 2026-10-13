-- 361_galleria_editorial_authorship.sql
--
-- Authorship for Galleria editorials. `POST /galleria/editorials` existed but
-- only an admin could call it and nothing could return the caller's own rows,
-- so the write path had no product surface: a member could not draft a story,
-- could not see a draft they had made, and could not correct or remove one.
--
-- This adds the two columns that make authorship a fact rather than a string:
-- author_id (the account that wrote it) and updated_at (the edit time the
-- author's own list is ordered by). author_name/author_avatar stay — they are
-- the byline a reader sees, and a desk post may be published under a desk
-- member's display name while author_id records who actually wrote it.
--
-- body_blocks carries the same story WITH its structure — subheads, pull
-- quotes, lists. It is additive and nullable: body_content remains the plain
-- paragraph array every existing consumer reads (the Expo reader, any text
-- search, every row written before this migration), and the API writes both
-- forms from one request, so a story saved with subheads still has its flat
-- text. Nothing is asked to choose between the two.
ALTER TABLE galleria_editorials
  ADD COLUMN IF NOT EXISTS author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS body_blocks JSONB;

-- The author's own desk inbox: their rows, any status, newest edit first.
CREATE INDEX IF NOT EXISTS galleria_editorials_author_idx
  ON galleria_editorials (author_id, updated_at DESC);

-- Existing rows keep author_id NULL and body_blocks NULL: those are the desk's
-- published pieces, and `/galleria/editorials/mine` filters on author_id, so a
-- member's list never picks up the masthead's back catalogue. Reads treat a
-- null body_blocks as "the flat body_content is the whole story", which is
-- exactly what those rows are.
