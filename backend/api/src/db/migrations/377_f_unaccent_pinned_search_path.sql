-- Pin f_unaccent's search_path. Migration 327 defined the IMMUTABLE
-- wrapper as `SELECT unaccent('unaccent', $1)` with the default search
-- path, so the function only resolves the unaccent() overloads while
-- `public` is on the path. Any caller that empties search_path first —
-- pg_dump always does `set_config('search_path', '')` — makes the SQL
-- function fail during inlining ("function unaccent(unknown, text) does
-- not exist"), which breaks logical backups and migration tooling.
-- SET search_path makes the resolution self-contained.
CREATE OR REPLACE FUNCTION public.f_unaccent(text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
SET search_path = public, pg_temp
AS $$ SELECT unaccent('unaccent', $1) $$;
