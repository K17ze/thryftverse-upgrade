/**
 * Fixture `pg.Pool` for the search-eval harness (W28-H).
 *
 * `computeSearchResults` (routes/searchExtended.ts) is written against raw
 * Postgres — tsvector/tsquery full-text, pg_trgm similarity, reach-weighted
 * ranking. No JS driver can run that SQL, so this module provides a Pool-
 * shaped object that recognises the exact query shapes the function emits
 * and evaluates the *documented* semantics in JS over the eval corpus:
 *
 *   - `search_vector @@ websearch_to_tsquery('simple', f_unaccent($1))`
 *     → every folded query term must equal a folded title/description
 *     lexeme (the 'simple' dictionary lowercases and splits on
 *     non-alphanumerics; it does not stem — migrations 008/327).
 *   - `POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(<field>))) > 0`
 *     → case/accent-folded whole-query substring on the long-text
 *     columns (fallback leg only: title/description).
 *   - `<field> ~* ('\m' || <regexp-escaped folded q> || '(e?s)?\M')`
 *     → word-boundary match on the categorical columns (brand/category/
 *     size/condition): the folded query must occur delimited by word
 *     boundaries on both ends, tolerating a trailing 's'/'es' plural so
 *     'bag' still reaches 'bags'. 'men' no longer reaches 'women' and
 *     'tote' no longer reaches 'Toteme' (W33 fix).
 *   - `x % $1` / `similarity(x, $1) > t` → JS trigram similarity
 *     (Jaccard over padded 3-char shingles — an approximation of pg_trgm,
 *     not a byte-exact port; thresholds 0.3 / 0.2 / 0.25 mirrored).
 *   - `COALESCE(u.reach_state,'normal') <> 'suspended'` and the
 *     limited-seller ×0.3 rank multiplier (sellerReach.ts).
 *   - Structured filters, status scope, ORDER BY variants, LIMIT/OFFSET.
 *
 * Queries it does not recognise throw loudly — if the production SQL
 * changes shape, the eval fails rather than silently mis-scoring.
 *
 * HONEST LABEL: corpus-eval. This validates retrieval wiring, filter
 * plumbing, fallback routing and judged relevance on a fixed corpus. It is
 * NOT a production ranking-quality number; ts_rank_cd is approximated.
 */

import type { QueryResult, QueryResultRow } from 'pg';
import {
  EVAL_LISTINGS,
  EVAL_TAXONOMY_CATEGORIES,
  EVAL_USERS,
  type EvalListingRow,
} from './evalCorpus.js';

// ── Text folding & lexemes ────────────────────────────────────────────────

/** f_unaccent + lower: fold diacritics, lowercase. Mirrors migration 327. */
function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}


/** 'simple'-dictionary lexemes: lowercase folded tokens on non-alphanumerics. */
function lexemes(value: string): string[] {
  return fold(value)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

/**
 * websearch_to_tsquery('simple', q) approximation: whitespace-separated
 * terms AND'd, each folded to a lexeme. Quoting/OR/negation operators are
 * out of scope for the judged set — documented approximation.
 */
function queryTerms(q: string): string[] {
  return lexemes(q);
}

/**
 * pg_trgm similarity approximation: Jaccard over the set of 3-char
 * shingles of '  ' + folded text + ' ' (Postgres pads with two leading
 * spaces and one trailing). Real pg_trgm is close to, but not exactly,
 * set-Jaccard — this is documented as approximate.
 */
export function trigramSimilarity(a: string, b: string): number {
  const shingles = (s: string): Set<string> => {
    const padded = `  ${fold(s)} `;
    const set = new Set<string>();
    for (let i = 0; i + 3 <= padded.length; i += 1) {
      set.add(padded.slice(i, i + 3));
    }
    return set;
  };
  const sa = shingles(a);
  const sb = shingles(b);
  if (sa.size === 0 && sb.size === 0) return 1;
  if (sa.size === 0 || sb.size === 0) return 0;
  let shared = 0;
  for (const t of sa) if (sb.has(t)) shared += 1;
  return shared / (sa.size + sb.size - shared);
}

// ── Categorical word-boundary match ───────────────────────────────────────

/**
 * Mirrors the SQL leg emitted for the categorical columns:
 *   f_unaccent(lower(COALESCE(<field>, ''))) ~*
 *     ('\m' || <regexp-escaped folded q> || '(e?s)?\M')
 * The folded query must occur inside the folded field delimited by word
 * boundaries on both ends — Postgres \m/\M treat [a-z0-9_] as word
 * characters — tolerating a trailing 's' or 'es' plural before the
 * closing boundary so 'bag' still reaches 'bags' and 'watch' reaches
 * 'watches'. 'men' no longer reaches 'women' (the 'm' is mid-word) and
 * 'tote' no longer reaches 'Toteme' (the match doesn't end on a
 * boundary).
 */
const WORD_CHAR = /[a-z0-9_]/;

function categoricalWordMatch(field: string, q: string): boolean {
  const fq = fold(q);
  const ff = fold(field);
  if (fq.length === 0 || ff.length === 0) return false;
  const boundaryAt = (i: number): boolean =>
    i < 0 || i >= ff.length || !WORD_CHAR.test(ff[i]!);
  let idx = ff.indexOf(fq);
  while (idx !== -1) {
    const startOk = boundaryAt(idx - 1);
    const end = idx + fq.length;
    // After the literal match the regex allows a trailing 's' or 'es'
    // plural before the closing \M.
    const endOk =
      boundaryAt(end) ||
      (ff[end] === 's' && boundaryAt(end + 1)) ||
      (ff[end] === 'e' && ff[end + 1] === 's' && boundaryAt(end + 2));
    if (startOk && endOk) return true;
    idx = ff.indexOf(fq, idx + 1);
  }
  return false;
}

// ── SQL shape recognition ─────────────────────────────────────────────────

const isTaxonomyQuery = (text: string) => text.includes('FROM taxonomy_nodes');
const isMediaQuery = (text: string) =>
  text.includes('FROM listing_images') || text.includes('FROM media_derivatives');
// Paid-bump batch read (migration 423) and the wishlist like-count batch
// read. The eval corpus ships no listing_bumps or interactions rows, so the
// honest answer for both shapes is an empty result set — no bumped marker,
// no social proof — exactly what a listing with neither row serves.
const isBumpQuery = (text: string) => text.includes('FROM listing_bumps');
const isLikeCountQuery = (text: string) =>
  text.includes('FROM interactions') && text.includes("action = 'wishlist'");
const isCountQuery = (text: string) => text.includes('COUNT(DISTINCT l.id)');
const isFtsQuery = (text: string) => text.includes('l.search_vector @@');
const isFallbackQuery = (text: string) =>
  text.includes('POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(l.title)))');

function paramAt(text: string, re: RegExp, params: unknown[]): unknown {
  const m = text.match(re);
  if (!m) return undefined;
  return params[Number(m[1]) - 1];
}

// ── Row evaluation ────────────────────────────────────────────────────────

type Joined = EvalListingRow & {
  seller_username: string | null;
  reach_state: string;
};

function joinUsers(listings: EvalListingRow[]): Joined[] {
  const byId = new Map(EVAL_USERS.map((u) => [u.id, u]));
  return listings.map((l) => {
    const u = byId.get(l.seller_id);
    return {
      ...l,
      seller_username: u?.username ?? null,
      reach_state: u?.reach_state ?? 'normal',
    };
  });
}

const reachMultiplier = (row: Joined): number =>
  row.reach_state === 'limited' ? 0.3 : row.reach_state === 'suspended' ? 0 : 1;

/** Apply the WHERE-scope fragments every leg shares: status + reach + filters. */
function applyScope(
  rows: Joined[],
  text: string,
  params: unknown[],
): Joined[] {
  // Status scope — 'Sold items' widens the match to the sold ledger.
  const includeSold = text.includes("l.status IN ('active', 'sold')");
  rows = rows.filter((r) =>
    includeSold ? r.status === 'active' || r.status === 'sold' : r.status === 'active',
  );

  // Reach exclusion — suspended sellers leave distribution entirely.
  rows = rows.filter((r) => r.reach_state !== 'suspended');

  // Structured filters — clause presence detected in the SQL text, bound
  // values pulled from the referenced $n parameter.
  const categoryAny = paramAt(text, /LOWER\(l\.category\) = ANY\(\$(\d+)\)/, params);
  if (Array.isArray(categoryAny)) {
    const terms = categoryAny as string[];
    rows = rows.filter((r) => terms.includes(fold(r.category ?? '')));
  }
  const conditionAny = paramAt(text, /l\.condition = ANY\(\$(\d+)\)/, params);
  const conditionEq = paramAt(text, /l\.condition = \$(\d+)/, params);
  if (Array.isArray(conditionAny)) {
    rows = rows.filter((r) => (conditionAny as string[]).includes(r.condition ?? ''));
  } else if (conditionEq !== undefined) {
    rows = rows.filter((r) => r.condition === conditionEq);
  }
  const sizeAny = paramAt(text, /l\.size = ANY\(\$(\d+)\)/, params);
  // Scalar forms can't collide with the ANY( variants — 'ANY(' sits
  // between '=' and '$'.
  const sizeEq = paramAt(text, /l\.size = \$(\d+)/, params);
  if (Array.isArray(sizeAny)) {
    rows = rows.filter((r) => (sizeAny as string[]).includes(r.size ?? ''));
  } else if (sizeEq !== undefined) {
    rows = rows.filter((r) => r.size === sizeEq);
  }
  const brandAny = paramAt(text, /l\.brand = ANY\(\$(\d+)\)/, params);
  if (Array.isArray(brandAny)) {
    rows = rows.filter((r) => (brandAny as string[]).includes(r.brand ?? ''));
  }
  const priceMin = paramAt(text, /l\.price_gbp >= \$(\d+)/, params);
  const priceMax = paramAt(text, /l\.price_gbp <= \$(\d+)/, params);
  if (priceMin !== undefined) {
    rows = rows.filter((r) => Number(r.price_gbp) >= Number(priceMin));
  }
  if (priceMax !== undefined) {
    rows = rows.filter((r) => Number(r.price_gbp) <= Number(priceMax));
  }
  if (text.includes("sustainability_grade IN ('A', 'B')")) {
    rows = rows.filter((r) => r.sustainability_grade === 'A' || r.sustainability_grade === 'B');
  }
  return rows;
}

function docLexemes(row: Joined): string[] {
  return [...lexemes(row.title ?? ''), ...lexemes(row.description ?? '')];
}

/** Deterministic ts_rank_cd approximation: weighted term-frequency density. */
function approxRank(row: Joined, terms: string[]): number {
  const doc = docLexemes(row);
  if (doc.length === 0 || terms.length === 0) return 0;
  const titleLex = lexemes(row.title ?? '');
  let score = 0;
  for (const t of terms) {
    score += titleLex.filter((x) => x === t).length * 2;
    score += lexemes(row.description ?? '').filter((x) => x === t).length;
  }
  return score / Math.sqrt(1 + doc.length);
}

function ftsMatch(row: Joined, q: string): boolean {
  const terms = queryTerms(q);
  const doc = new Set(docLexemes(row));
  const ftsHit = terms.length > 0 && terms.every((t) => doc.has(t));
  if (ftsHit) return true;
  const fq = fold(q);
  if (fq.length === 0) return false;
  return [row.brand, row.category, row.size, row.condition].some(
    (field) => field != null && categoricalWordMatch(field, q),
  );
}

function fallbackMatch(row: Joined, q: string, useTrgm: boolean): boolean {
  const fq = fold(q);
  if (fq.length === 0) return false;
  // Long-text columns keep literal substring matching; the categorical
  // columns require a word-boundary hit (mirrors the emitted SQL legs).
  const substringHit =
    [row.title, row.description].some(
      (field) => field != null && fold(field).includes(fq),
    ) ||
    [row.brand, row.category, row.size, row.condition].some(
      (field) => field != null && categoricalWordMatch(field, q),
    );
  if (substringHit) return true;
  if (!useTrgm) return false;
  // Mirrors the emitted clauses: `%` at pg_trgm.similarity_threshold (0.3),
  // explicit similarity() bars at 0.2 (title) and 0.25 (brand).
  const titleSim = trigramSimilarity(row.title ?? '', q);
  const brandSim = trigramSimilarity(row.brand ?? '', q);
  return titleSim >= 0.3 || titleSim > 0.2 || brandSim >= 0.3 || brandSim > 0.25;
}

type Scored = Joined & { rank_score: number };

function orderRows(rows: Scored[], text: string, q: string): Scored[] {
  const descId = (a: Scored, b: Scored) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
  const createdDesc = (a: Scored, b: Scored) =>
    Date.parse(b.created_at) - Date.parse(a.created_at) || descId(a, b);
  const orderBy = text.slice(text.indexOf('ORDER BY'));

  if (orderBy.includes('ts_rank_cd') || orderBy.includes('GREATEST(similarity')) {
    // Ranked sorts apply the seller-reach multiplier to the score.
    return [...rows].sort(
      (a, b) =>
        b.rank_score * reachMultiplier(b) - a.rank_score * reachMultiplier(a) ||
        createdDesc(a, b),
    );
  }
  if (orderBy.includes('l.price_gbp ASC')) {
    return [...rows].sort(
      (a, b) => Number(a.price_gbp) - Number(b.price_gbp) || descId(a, b),
    );
  }
  if (orderBy.includes('l.price_gbp DESC')) {
    return [...rows].sort(
      (a, b) => Number(b.price_gbp) - Number(a.price_gbp) || descId(a, b),
    );
  }
  if (orderBy.includes('like_count DESC') || orderBy.includes('a.ends_at')) {
    // Fixture has no interactions/auctions — every row ties at 0 / NULLS
    // LAST, so the query's tiebreak (created_at DESC, id DESC) decides.
    return [...rows].sort(createdDesc);
  }
  // 'recent'
  return [...rows].sort(createdDesc);
}

function project(row: Scored, hasRank: boolean, text: string) {
  const out: Record<string, unknown> = {
    id: row.id,
    seller_id: row.seller_id,
    title: row.title,
    description: row.description,
    price_gbp: row.price_gbp,
    image_url: row.image_url,
    created_at: row.created_at,
    seller_username: row.seller_username,
    brand: row.brand,
    size: row.size,
    condition: row.condition,
    category: row.category,
  };
  if (hasRank) out.rank_score = String(row.rank_score);
  if (text.includes('like_count')) out.like_count = 0;
  if (text.includes('a.ends_at')) out.ends_at = null;
  // The corpus has no auctions or postage declarations — the projected
  // live-auction/shipping legs are honestly null on every row.
  if (text.includes('auction_ends_at')) {
    out.auction_ends_at = null;
    out.auction_bid_count = null;
    out.auction_current_bid_gbp = null;
  }
  if (text.includes('shipping_payer')) {
    out.shipping_method = null;
    out.shipping_payer = null;
  }
  return out;
}

// ── Pool factory ──────────────────────────────────────────────────────────

export interface EvalCorpus {
  listings: EvalListingRow[];
  users: typeof EVAL_USERS;
  taxonomy: typeof EVAL_TAXONOMY_CATEGORIES;
}

export const DEFAULT_EVAL_CORPUS: EvalCorpus = {
  listings: EVAL_LISTINGS,
  users: EVAL_USERS,
  taxonomy: EVAL_TAXONOMY_CATEGORIES,
};

/**
 * Structural minimum the eval consumers need — `computeSearchResults` and
 * `loadListingMedia` only ever issue `(text, params)` calls. Cast to `Pool`
 * at the injection seam (same pattern as searchExtended.test.ts).
 */
export interface EvalQueryable {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
  end(): Promise<void>;
}

export function createSearchEvalFixturePool(
  corpus: EvalCorpus = DEFAULT_EVAL_CORPUS,
): EvalQueryable {
  const listings = joinUsers(corpus.listings);

  async function query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<QueryResult<T>> {
    const finish = (rows: T[]): QueryResult<T> => ({ rows, rowCount: rows.length }) as QueryResult<T>;

    if (isTaxonomyQuery(text)) {
      const categoryOnly = text.includes("type = 'category'");
      const rows = corpus.taxonomy.filter((r) => !categoryOnly || r.type === 'category');
      return finish(rows as unknown as T[]);
    }
    if (isMediaQuery(text)) {
      // The fixture ships no listing_images rows — callers fall back to
      // l.image_url via listingImageUrls(), same as a pre-media row.
      return finish([]);
    }
    if (isBumpQuery(text) || isLikeCountQuery(text)) {
      return finish([]);
    }

    const q = String(params[0] ?? '');
    const limitM = text.match(/LIMIT \$(\d+) OFFSET \$(\d+)/);
    const limit = limitM ? Number(params[Number(limitM[1]) - 1]) : 24;
    const offset = limitM ? Number(params[Number(limitM[2]) - 1]) : 0;

    if (isFtsQuery(text)) {
      const terms = queryTerms(q);
      const matched = applyScope(listings, text, params)
        .filter((r) => ftsMatch(r, q))
        .map((r) => ({ ...r, rank_score: approxRank(r, terms) }));
      if (isCountQuery(text)) return finish([{ total: matched.length }] as unknown as T[]);
      const ordered = orderRows(matched, text, q).slice(offset, offset + limit);
      return finish(ordered.map((r) => project(r, true, text)) as unknown as T[]);
    }

    if (isFallbackQuery(text)) {
      const useTrgm = text.includes('similarity(');
      const matched = applyScope(listings, text, params)
        .filter((r) => fallbackMatch(r, q, useTrgm))
        .map((r) => ({
          ...r,
          rank_score: Math.max(
            trigramSimilarity(r.title ?? '', q),
            trigramSimilarity(r.brand ?? '', q),
          ),
        }));
      if (isCountQuery(text)) return finish([{ total: matched.length }] as unknown as T[]);
      const ordered = orderRows(matched, text, q).slice(offset, offset + limit);
      return finish(ordered.map((r) => project(r, false, text)) as unknown as T[]);
    }

    throw new Error(
      `[evalFixturePool] unrecognised query shape — computeSearchResults SQL may have changed:\n${text.slice(0, 200)}`,
    );
  }

  return { query, end: async () => undefined };
}
