-- 366: enforce_journal_balanced() — finish what 364 started.
--
-- 364 rewrote the function for the row-level trigger that actually exists. As applied it
-- still carried two defects of its own, and this repository's migration runner refuses to
-- edit an applied migration ("Applied migrations must not be modified. Create a new
-- migration instead.", src/db/migrate.ts:76), so they are corrected here rather than by
-- editing 364.
--
--   1. `target_journal` was declared TEXT while money_journal_lines.journal_id is BIGINT,
--      so the first statement of the function failed with
--        operator does not exist: bigint = text
--      Measured: the integration suite still reported the journal test as failing.
--
--   2. `USING ERRCODE = 'R001'` is not a valid condition name. PostgreSQL accepts a
--      predefined condition name, a five-character hexadecimal SQLSTATE, or a
--      three-character user-defined name R00..R99. 'R001' is none of them, so the RAISE
--      fails before it can raise, with 42704 "unrecognized exception condition" — the same
--      defect 365 fixes for prevent_journal_mutation(), whose 'R002' was observed
--      directly against this database.
--
-- Corrected: the journal is read as BIGINT, the message is 169's own wording verbatim,
-- and the ERRCODE is P0001 — the convention this repository already uses in 067, 071 and
-- 305. The trigger definition stays as 169 created it (AFTER INSERT OR UPDATE, FOR EACH
-- ROW); the function identifies the journal from NEW on INSERT and from OLD on UPDATE via
-- TG_OP, and re-checks debits = credits per currency for that journal only.
--
-- Verified against this database by direct probes, not only by the suite:
--   one-sided posting      -> "Journal N is not balanced for currency GBP:
--                            debit=2500, credit=0, diff=2500"  (rejected)
--   balanced pair, one stmt -> accepted
--   debit 4000 / credit 2500 -> "…debit=6500, credit=5000, diff=1500" (rejected)

CREATE OR REPLACE FUNCTION enforce_journal_balanced()
RETURNS TRIGGER AS $$
DECLARE
  target_journal BIGINT;
  unbalanced RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    target_journal := NEW.journal_id;
  ELSE
    target_journal := OLD.journal_id;
  END IF;

  FOR unbalanced IN
    SELECT
      j.id        AS journal_id,
      agg.currency,
      agg.total_debit,
      agg.total_credit,
      (agg.total_debit - agg.total_credit) AS diff
    FROM (
      SELECT
        journal_id,
        currency,
        SUM(CASE WHEN side = 'debit'  THEN amount_minor ELSE 0 END) AS total_debit,
        SUM(CASE WHEN side = 'credit' THEN amount_minor ELSE 0 END) AS total_credit
      FROM money_journal_lines
      WHERE journal_id = target_journal
      GROUP BY journal_id, currency
    ) agg
    JOIN money_journals j ON j.id = agg.journal_id
    WHERE agg.total_debit <> agg.total_credit
  LOOP
    RAISE EXCEPTION
      'Journal % is not balanced for currency %: debit=%, credit=%, diff=%',
      unbalanced.journal_id, unbalanced.currency,
      unbalanced.total_debit, unbalanced.total_credit, unbalanced.diff
      USING ERRCODE = 'P0001';
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION enforce_journal_balanced() IS
  'PAY-05: DB-enforced invariant that every journal has debits = credits per currency. '
  'Row-level AFTER trigger on money_journal_lines: identifies the journal from NEW '
  '(INSERT) or OLD (UPDATE) and re-checks that journal only.';
