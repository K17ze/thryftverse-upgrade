-- Rollback for 372. Stated honestly: this cannot restore the previous state exactly.
--
-- 372 changed only values containing the token "ThryftVerse". The inverse sweep below rewrites every
-- value containing "Thryftverse", which includes copy that was already spelled the canonical way
-- before 372 ran — the mobile catalogues and several seeded rows used it. The rollback would move
-- text 372 never touched. The prior state was a mixture of spellings, not a transformation, so it is
-- not recoverable by token replacement.
--
-- This file exists because the migration runner requires every applied migration to be reversible
-- (src/db/migrate.ts, `*_down.sql` files are rollback-only artefacts, see migrate.ts:52-58). If 372
-- is ever rolled back the result is a deliberately uniform "ThryftVerse" in every text column rather
-- than the original mixture, and that is worth knowing rather than hidden.

DO $$
DECLARE
  r RECORD;
  c RECORD;
  changed BIGINT;
  total BIGINT := 0;
BEGIN
  FOR r IN
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  LOOP
    FOR c IN
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = r.table_name
        AND data_type IN ('text', 'character varying')
        AND is_generated = 'NEVER'
      ORDER BY ordinal_position
    LOOP
      EXECUTE format(
        'UPDATE %I SET %I = replace(%I, $1, $2) WHERE %I LIKE $3',
        r.table_name, c.column_name, c.column_name, c.column_name
      ) USING 'Thryftverse', 'ThryftVerse', '%Thryftverse%';
      GET DIAGNOSTICS changed = ROW_COUNT;
      IF changed > 0 THEN total := total + changed; END IF;
    END LOOP;
  END LOOP;
  RAISE NOTICE '372-down: uniform "ThryftVerse" applied to % value(s); this is not the pre-372 mixture', total;
END;
$$;
