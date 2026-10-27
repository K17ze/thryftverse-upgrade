-- 381_return_case_evidence_identity.sql
--
-- `return_cases.evidence_media_urls` is a `text[]`, and a list of addresses is not
-- a set of things. With no row per attachment, the record could not name one: the
-- only control this application had for taking a photograph back off a return
-- restated the whole array minus the first occurrence of its address
-- (frontend src/components/returns/ReturnCaseActionSheet.tsx,
-- withoutReturnCaseEvidenceAttachment), which is the workaround a missing identity
-- forces — and it was only ever half right, because the same address on a case
-- twice describes two attachments and a match-by-value removes whichever one the
-- scan reaches first. A buyer who attached the wrong photograph could say which
-- one they meant to the screen, and the record could not act on that sentence.
--
-- The references make each attachment a thing with its own identity. eBay's return
-- photo cells are components with identity methods of their own —
-- `aftersales.rtn.component.ReturnPhotoCellComponent` and its `getUniqueId():
-- java.lang.String` / `getComparisonIdentifier(): java.lang.Object` (verified
-- against the shipped base.apk,
-- ev_3d3944807063a7e4e48c032715b82a062f840f83c56b11632f09564185fa6a76) — the
-- state behind a cell holds a removal in flight beside the action it offers
-- (`aftersales.common.ui.compose.photo.PhotoCellUxState`, `_removeLoadingState`,
-- `updateRemoveLoadingState(boolean)`,
-- ev_33746e008c6dc907fc880fc59edc038eac5c7281013418bbaa8ddfb6417ac4e5), and
-- where eBay's dispute flow models evidence at all it models it as a record with
-- an id — `aftersales.paymentdispute.wiremodel.EvidenceModel`, `evidenceId:
-- String` (ev_88bf313b857c501cb6b6a27c12e438deab0887e18a827fb5e3946c75f4eb9ad4).
-- This is the same shape this repository already chose for reported UGC:
-- `ugc_report_evidence` (376_ugc_report_evidence.sql) persists one row per
-- attachment with a position and the submitted URI, because a reviewer needs to be
-- able to say *that* attachment. A return case's seller is in exactly that
-- position — deciding on specific photographs — and the record has never let
-- anyone name one.
--
-- So: a row per attachment, carrying an id a client can address a removal to
-- (`rcev_` ids, generated the way `ugev_` ids are, in routes/returns.ts), the
-- media address, and the position the record holds it in. `ordinal` with a UNIQUE
-- pair is the listing order the tiles and the media viewer already read, not a new
-- fact; it is what the subquery every case read projects orders itself by, so the
-- third tile on a strip keeps being the third attachment in the record.
--
-- The backfill gives every stored address a row in the order the array held it.
-- The array never recorded when each attachment was added, so `added_at` is
-- attributed to the case's own creation time — the earliest moment the case can be
-- shown to have held it — stated here rather than hidden, because a timestamp a
-- surface could render must be either a recorded fact or a documented attribution,
-- and no screen shows a per-attachment date today. Blank entries the array could
-- hold are not attachments and get no row.
--
-- The `return_cases` column goes with it. Leaving both would be two sources for
-- one fact, and the whole point of this migration is that there is now one.

CREATE TABLE IF NOT EXISTS return_case_evidence (
  id TEXT PRIMARY KEY,
  return_case_id TEXT NOT NULL REFERENCES return_cases(id) ON DELETE CASCADE,
  -- The position the record holds this attachment in, 0-based: the order every
  -- surface lists them in. Appends continue from the highest ordinal the case
  -- holds, so taking one out leaves the others where the reader left them.
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  media_url TEXT NOT NULL,
  -- Set by the route that inserts the row. Backfilled rows carry the case's
  -- creation time, attributed rather than recorded — see the header.
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- No two attachments share a position on one case. There is deliberately no
  -- UNIQUE (return_case_id, media_url): the same address twice on a case is two
  -- attachments the buyer attached twice, and each gets its own row.
  UNIQUE (return_case_id, ordinal)
);

CREATE INDEX IF NOT EXISTS return_case_evidence_case_idx
  ON return_case_evidence (return_case_id, ordinal);

-- Guarded so the backfill runs only while the column it reads is still there:
-- the migration is safe to reach again on a database that already moved.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'return_cases' AND column_name = 'evidence_media_urls'
  ) THEN
    INSERT INTO return_case_evidence (id, return_case_id, media_url, ordinal, added_at)
    SELECT
      'rcev_' || gen_random_uuid()::text,
      rc.id,
      attachment.media_url,
      attachment.ordinal - 1,
      rc.created_at
    FROM return_cases rc
    CROSS JOIN LATERAL unnest(rc.evidence_media_urls)
      WITH ORDINALITY AS attachment(media_url, ordinal)
    WHERE attachment.media_url IS NOT NULL
      AND btrim(attachment.media_url) <> ''
    ON CONFLICT (return_case_id, ordinal) DO NOTHING;
  END IF;
END $$;

ALTER TABLE return_cases
  DROP COLUMN IF EXISTS evidence_media_urls;

COMMENT ON TABLE return_case_evidence IS
  'One row per attachment on a return case''s record. Ids are generated by '
  'routes/returns.ts (rcev_ prefix); order is ordinal ASC, which is what every '
  'case read projects them in.';
