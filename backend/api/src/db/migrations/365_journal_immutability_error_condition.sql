-- 365: prevent_journal_mutation() — the immutability invariant could not raise its own
-- error.
--
-- 169_money_journal_kernel.sql declares posted journals immutable (169:196-197, 234-235)
-- and raises with `USING ERRCODE = 'R002'` (169:208, 169:219). PostgreSQL accepts a
-- predefined condition name, a five-character hexadecimal SQLSTATE, or a three-character
-- user-defined name R00..R99. 'R002' is none of those, so the RAISE statement fails
-- before it can raise:
--
--   error: unrecognized exception condition "R002"
--   where: PL/pgSQL function prevent_journal_mutation() line 17 at RAISE
--   code: 42704
--
-- Observed directly against this database while probing the money-journal kernel:
-- deleting a posted journal produced 42704 instead of "Cannot delete posted journal …".
-- The trigger fires, blocks the statement, and then reports its own malformed condition
-- instead of the rule it exists to state — the opposite of a truthful invariant.
--
-- Same correction as 364: keep the messages, the branching and the trigger exactly as 169
-- wrote them, and use P0001, the ERRCODE this repository already uses in 067, 071 and 305.

CREATE OR REPLACE FUNCTION prevent_journal_mutation()
RETURNS TRIGGER AS $$
BEGIN
  -- Block UPDATE of a posted journal unless it is being reversed.
  IF (TG_OP = 'UPDATE') THEN
    IF (OLD.status = 'posted' AND NEW.status = 'posted') THEN
      RAISE EXCEPTION
        'Journal % is posted and immutable. Use reversal + replacement to correct it.',
        OLD.id
        USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  -- Block DELETE of a posted journal entirely.
  IF (TG_OP = 'DELETE') THEN
    IF (OLD.status = 'posted') THEN
      RAISE EXCEPTION
        'Cannot delete posted journal %. Use reversal + replacement to correct it.',
        OLD.id
        USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION prevent_journal_mutation() IS
  'Makes posted journals immutable. Correction only via reversal + replacement.';
