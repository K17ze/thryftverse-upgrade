-- 364: enforce_journal_balanced() — make the PAY-05 invariant executable.
--
-- 169_money_journal_kernel.sql declares the invariant twice:
--   "The enforce_journal_balanced trigger guarantees debits = credits per currency
--    per journal."                                              (169:110-111)
--   "PAY-05 fix: DB-enforced invariant that every journal has debits = credits per
--    currency."                                                (169:190-191)
-- The function it installed could never run. Its body reads the touched journals
-- through transition relations:
--   FROM (SELECT journal_id FROM NEW UNION SELECT journal_id FROM OLD) s   (169:167)
-- Transition tables exist only for a STATEMENT-level AFTER trigger that names them,
-- but the trigger is created FOR EACH ROW (169:185-188), where NEW and OLD are record
-- variables. PostgreSQL therefore resolved them as relation names and answered
--   relation "new" does not exist
-- for every insert into money_journal_lines, balanced or not. productionInvariants
-- observed exactly this: it expected the designed "Journal % is not balanced for
-- currency %: debit=…, credit=…, diff=…" rejection and received the missing-relation
-- error instead. So the double-entry rule was declared, tested for, and unenforceable.
--
-- A statement-level rewrite was tried first and is not legal here: PostgreSQL rejects
-- "transition tables cannot be specified for triggers with more than one event"
-- (SQLSTATE 0A000, trigger.c:499) for AFTER INSERT OR UPDATE. So the function is
-- corrected to the shape the existing row-level trigger actually provides: pick the
-- journal the row belongs to from NEW (INSERT) or OLD (UPDATE) via TG_OP, and verify
-- debits = credits per currency for that journal only. The raised message, the ERRCODE
-- R001, the per-currency aggregation and the trigger definition are unchanged from 169;
-- only the way the journal is identified changes.
--
-- Scope note kept deliberately unchanged from 169: the trigger covers INSERT and UPDATE,
-- not DELETE. A journal whose lines are deleted is therefore not re-checked; that is a
-- separate gap, not something this migration silently expands.

CREATE OR REPLACE FUNCTION enforce_journal_balanced()
RETURNS TRIGGER AS $$
DECLARE
  target_journal TEXT;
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
      USING ERRCODE = 'R001';
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION enforce_journal_balanced() IS
  'PAY-05: DB-enforced invariant that every journal has debits = credits per currency. '
  'Row-level AFTER trigger on money_journal_lines: identifies the journal from NEW '
  '(INSERT) or OLD (UPDATE) and re-checks that journal only.';
