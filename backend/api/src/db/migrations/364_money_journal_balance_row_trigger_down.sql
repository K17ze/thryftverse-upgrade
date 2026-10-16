-- Rollback for 364: restore enforce_journal_balanced() exactly as 169 installed it.
-- What that restores is worth stating plainly: the 169 body reads
--   FROM (SELECT journal_id FROM NEW UNION SELECT journal_id FROM OLD) s
-- which is invalid in the row-level trigger 169 created, so rolling back re-introduces
-- the failure `relation "new" does not exist` on every insert into money_journal_lines.
-- The rollback exists for completeness, not because the earlier state was working.

CREATE OR REPLACE FUNCTION enforce_journal_balanced()
RETURNS TRIGGER AS $$
DECLARE
  unbalanced RECORD;
BEGIN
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
      WHERE journal_id IN (
        SELECT DISTINCT journal_id
        FROM (SELECT journal_id FROM NEW UNION SELECT journal_id FROM OLD) s
      )
      GROUP BY journal_id, currency
    ) agg
    JOIN money_journals j ON j.id = agg.journal_id
    WHERE agg.total_debit <> agg.total_credit
  LOOP
    RAISE EXCEPTION
      'Journal % is not balanced for currency %: debit=%, credit=%, diff=%',
      unbalanced.journal_id, unbalanced.currency,
      unbalanced.total_debit, unbalanced.total_credit, unbalanced.diff
      USING ERRCODE = 'R001';
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION enforce_journal_balanced() IS
  'PAY-05 fix: DB-enforced invariant that every journal has debits = credits per currency.';
