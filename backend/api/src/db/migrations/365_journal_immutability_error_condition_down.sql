-- Rollback for 365: restore prevent_journal_mutation() exactly as 169 installed it,
-- including ERRCODE = 'R002'. What that restores is worth naming: the RAISE itself fails
-- with 42704 "unrecognized exception condition", so the immutability rule blocks the
-- statement but cannot state itself. The rollback is for completeness, not preference.

CREATE OR REPLACE FUNCTION prevent_journal_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF (TG_OP = 'UPDATE') THEN
    IF (OLD.status = 'posted' AND NEW.status = 'posted') THEN
      RAISE EXCEPTION
        'Journal % is posted and immutable. Use reversal + replacement to correct it.',
        OLD.id
        USING ERRCODE = 'R002';
    END IF;
    RETURN NEW;
  END IF;

  IF (TG_OP = 'DELETE') THEN
    IF (OLD.status = 'posted') THEN
      RAISE EXCEPTION
        'Cannot delete posted journal %. Use reversal + replacement to correct it.',
        OLD.id
        USING ERRCODE = 'R002';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION prevent_journal_mutation() IS
  'Makes posted journals immutable. Correction only via reversal + replacement.';
