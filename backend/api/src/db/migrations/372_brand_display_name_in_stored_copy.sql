-- 372: the product name a person reads must be one form, everywhere, including copy that is
-- already stored in the database.
--
-- Why this number moved. My first attempt at this change was filed as 367_, and the migration
-- runner applied it. It then emerged that another lane already has an untracked
-- 367_media_typed_failure_contract.sql in the same directory. The runner orders migrations by
-- filename (src/db/migrate.ts:52-59) and records them by name (schema_migrations.name), so two
-- files sharing a numeric prefix sort by the text after the number rather than by intent:
-- 367_brand… would always run before 367_media…, which is not what a numbered sequence is for.
-- This file is the same change under a unique number; the duplicate-prefixed row was removed from
-- the ledger and this one applied in its place.
--
-- The measurement that produced this decision is .flagship/oct13-rea/brand-variants-2026-10-16.json:
-- every shipped reference app presents its own name in ONE capitalisation to a person and reserves
-- lowercase for identifiers. Depop: 4339 "Depop" against 11 lowercase. eBay: 2728 "eBay" against
-- 108. Snapchat: 2191 "Snapchat". Pinterest: 1300 "Pinterest" — and its 548 lowercase occurrences
-- are help.pinterest.com and res/layout/pinterest_*.xml, i.e. URLs and file paths, not a second
-- display form.
--
-- Thryftverse presented four forms on surfaces a person can read: the launcher showed "thryftverse"
-- (android app_name, generated from app.json "name"), the home header rendered "Thryftverse", the
-- age-declaration screen rendered "ThryftVerse", and the branded splash rendered "THRYFTVERSE".
-- Source copy has been normalised to the contract — display form "Thryftverse", identifiers
-- lowercase, the splash lockup as the single stylised exception, "ThryftVerse" banned — but the
-- seeded copy that migrations 152, 153, 137, 139, 167, 172, 174, 207 and 345 already wrote into
-- this database could not be edited, because applied migrations are immutable by checksum
-- (src/db/migrate.ts:67-80). This corrects the stored text; it does not rewrite those seed files.
--
-- Scope: only columns whose value literally contains the banned token "ThryftVerse". That token is a
-- precise discriminator — the display form and the identifier form are spelled differently, so
-- nothing already correct is touched. Generated columns are skipped. Columns are discovered through
-- the information schema so the sweep cannot silently miss a table added later. On a
-- production-size database this should run in batches per table; for a one-time copy correction the
-- full scan is acceptable, and it reports what it changed.
--
-- A fresh database reaches the same state: the seeds still run first with their original text, and
-- 372 corrects it afterwards. Append-only history still produces one spelling.
--
-- Verified against this database, not only authored: after it ran, a second information-schema sweep
-- (.flagship/w81/verify-db-brand.sql) reported "stored values still carrying the banned spelling = 0".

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
      ) USING 'ThryftVerse', 'Thryftverse', '%ThryftVerse%';
      GET DIAGNOSTICS changed = ROW_COUNT;
      IF changed > 0 THEN
        total := total + changed;
        RAISE NOTICE '372: corrected % value(s) in %.%', changed, r.table_name, c.column_name;
      END IF;
    END LOOP;
  END LOOP;
  RAISE NOTICE '372: brand display-name correction finished, total rows = %', total;
END;
$$;
