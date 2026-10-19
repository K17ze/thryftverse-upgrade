-- Rollback for 377_f_unaccent_pinned_search_path: restore the original
-- definition from 327 (unpinned search_path).
CREATE OR REPLACE FUNCTION public.f_unaccent(text) RETURNS text AS $$
  SELECT unaccent('unaccent', $1);
$$ LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE;
