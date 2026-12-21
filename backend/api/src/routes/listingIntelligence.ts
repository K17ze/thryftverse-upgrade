import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  loadListingTaxonomyVocabulary,
  type TaxonomyVocabularyNode,
} from '../lib/taxonomyValidation.js';
import {
  normalizeBrandToken,
  type TaxonomyBrandNode,
} from '../lib/brandResolver.js';

type ListingIntelligenceRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
};

// v2 (wave 81): brand suggestions resolve against the live taxonomy
// vocabulary instead of a hand-copied brand list — every proposal is a
// canonical taxonomy brand name, and an unavailable taxonomy fails closed
// to abstention rather than proposing spellings the write path would have
// to renormalise.
// v2.2 (wave 88): condition suggestions follow the same rule — the four
// canonical conditions + their migration-414 synonyms are the only source,
// so 'New' / 'Like new' / 'Fair' can never be proposed again.
const LISTING_INTELLIGENCE_VERSION = 'listing-intel-v2-2026-12-21.3';

const runSuggestionsSchema = z.object({
  listingId: z.string().min(2).max(120).optional(),
  photos: z
    .array(
      z.object({
        id: z.string().min(2).max(120),
        url: z.string().url().max(2048),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
      }),
    )
    .min(1)
    .max(20),
  filename: z.string().min(1).max(500).optional(),
  sellerNotes: z.string().max(2000).optional(),
  categoryHint: z.string().max(120).optional(),
  idempotencyKey: z.string().min(8).max(140).optional(),
});

/**
 * Field-level suggestion candidate for a single listing field.
 * Each candidate carries evidence (what in the input supports this value)
 * and an abstention flag (the system can say "I don't know").
 */
type FieldCandidate = {
  field: string;
  value: string;
  evidence: {
    source: 'filename' | 'photo' | 'seller_notes' | 'category_hint';
    detail: string;
  };
  abstained: boolean;
};

type SuggestionRun = {
  id: string;
  listingId: string | null;
  candidates: FieldCandidate[];
  version: string;
  createdAt: string;
};

// ── Brand evidence over the taxonomy vocabulary (wave 81) ─────────────────
//
// The suggestions this route makes are advisory, but a suggestion the seller
// accepts lands in a listing row — so a brand proposal must be a canonical
// taxonomy brand name, not a hand-copied spelling ('adidas', 'UNIQLO',
// 'Stüssy') the write path would have to renormalise afterwards. The
// vocabulary is the same rows the composer, import mapping and write-path
// normaliser converge on (loadListingTaxonomyVocabulary, 60s cache), and the
// matching grammar is lib/brandResolver.ts's: NFKD + case/punctuation
// folding, so 'HERMÈS', 'hermes' and "Levi's" all evidence their brand.

/**
 * The brand rows suggestions may propose — taxonomy brands in sort order,
 * minus the 'Other' picker tail (a fallback row for sellers, not a brand a
 * filename or note evidences). Empty when the taxonomy is unavailable: brand
 * detection fails closed to abstention rather than proposing a spelling the
 * vocabulary cannot confirm.
 */
function suggestionBrands(
  vocabulary: readonly TaxonomyVocabularyNode[],
): TaxonomyBrandNode[] {
  return vocabulary
    .filter((n) => n.type === 'brand' && n.id !== 'brand-other')
    .map((n) => ({ id: n.id, name: n.name, synonyms: n.synonyms }));
}

/** Precomputed match tokens per brand (name + synonyms, normalised). */
function brandTokenIndex(
  brands: readonly TaxonomyBrandNode[],
): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const brand of brands) {
    index.set(
      brand.id,
      [normalizeBrandToken(brand.name), ...(brand.synonyms ?? []).map(normalizeBrandToken)]
        .filter((t) => t.length > 0),
    );
  }
  return index;
}

// ── Condition evidence over the taxonomy vocabulary (wave 88) ─────────────
//
// A condition is a material claim: the seller accepts a suggestion and it
// lands in a listing row. So a condition proposal must be one of the four
// canonical tiers (migration 171) — never a colloquial label ('New',
// 'Like new', 'Fair') the canonical scale does not contain and the write
// path cannot normalise. The evidence set is the vocabulary's own names +
// migration-414 synonyms ('nwt' → New with tags, 'excellent' → Very good,
// 'fair' → Satisfactory); an unavailable taxonomy fails closed to
// abstention, exactly like the brand path above.

/**
 * The condition rows suggestions may propose — the canonical conditions in
 * taxonomy sort order (best → worst), each carrying its name + synonyms.
 * Empty when the taxonomy is unavailable: condition detection abstains
 * rather than proposing a tier the vocabulary cannot confirm.
 */
function suggestionConditions(
  vocabulary: readonly TaxonomyVocabularyNode[],
): TaxonomyVocabularyNode[] {
  return vocabulary
    .filter((n) => n.type === 'condition')
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

// ── Colour / material evidence over the taxonomy vocabulary (wave 419) ─────
//
// The same rule the brand (v2) and condition (v2.2) waves established: a
// proposal the seller accepts lands in a listing row, so it must be a
// canonical taxonomy name — never a hand-copied spelling the write path
// would have to renormalise afterwards, and never a value from a hardcoded
// list the vocabulary cannot confirm. The colour rows are migration 419's;
// the material rows are migration 413's. An unavailable taxonomy fails
// closed to abstention for BOTH fields, exactly like the brand/condition
// paths — the old hardcoded knownColors list is gone with this wave.

function suggestionColours(
  vocabulary: readonly TaxonomyVocabularyNode[],
): TaxonomyVocabularyNode[] {
  return vocabulary
    .filter((n) => n.type === 'colour')
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

function suggestionMaterials(
  vocabulary: readonly TaxonomyVocabularyNode[],
): TaxonomyVocabularyNode[] {
  return vocabulary
    .filter((n) => n.type === 'material')
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * First vocabulary node evidenced by the text — names and synonyms matched
 * on word boundaries, in taxonomy sort order (the condition grammar, reused:
 * colour synonyms like 'navy blue' and material synonyms like '18kt gold'
 * are multi-word phrases where substring matching would false-positive).
 * The proposal is always the canonical name.
 */
function findVocabularyNodeInText(
  text: string,
  nodes: readonly TaxonomyVocabularyNode[],
): TaxonomyVocabularyNode | null {
  const lower = text.toLowerCase();
  for (const node of nodes) {
    const tokens = [node.name, ...node.synonyms];
    if (tokens.some((token) => noteMentionsWord(lower, token))) {
      return node;
    }
  }
  return null;
}

/**
 * First colour evidenced by the filename's parts. Filename tokens are
 * hyphen/underscore/space-split, so a multi-word synonym ('navy blue')
 * arrives as two adjacent parts — the match folds the parts back into a
 * word-boundary text and reuses the condition grammar. Single-token
 * matches are exact part equality, so 'blueprint' never evidences Blue.
 */
function findColourInParts(
  parts: readonly string[],
  colours: readonly TaxonomyVocabularyNode[],
): (TaxonomyVocabularyNode & { evidenced: string }) | null {
  const joined = parts.join(' ');
  for (const colour of colours) {
    const tokens = [colour.name, ...colour.synonyms];
    for (const token of tokens) {
      const escaped = token
        .trim()
        .toLowerCase()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!escaped) continue;
      if (new RegExp(`\\b${escaped}\\b`).test(joined.toLowerCase())) {
        return { ...colour, evidenced: token };
      }
    }
  }
  return null;
}

/**
 * Word-boundary, case-insensitive containment of `token` in the note.
 * Stricter than the brand grammar's folded-token containment: condition
 * synonyms include bare common words ('fair', 'good', 'excellent'), where
 * substring matching would false-positive on 'fairly' / 'goods'.
 */
function noteMentionsWord(notesLower: string, token: string): boolean {
  const escaped = token
    .trim()
    .toLowerCase()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!escaped) return false;
  return new RegExp(`\\b${escaped}\\b`).test(notesLower);
}

/**
 * First condition evidenced by the seller's notes — the vocabulary's own
 * canonical names and 414 synonyms, matched on word boundaries, in
 * taxonomy order (best tier first). The proposal is always the canonical
 * name; a phrase with no canonical tier ('brand new', 'like new', 'worn')
 * matches nothing and the field abstains — migration 414's anti-upgrade
 * rule refuses to converge an ambiguous 'new' onto 'New with tags', and
 * no colloquial label may be invented as a proposal.
 */
function findConditionInNotes(
  notes: string,
  conditions: readonly TaxonomyVocabularyNode[],
): TaxonomyVocabularyNode | null {
  const notesLower = notes.toLowerCase();
  for (const condition of conditions) {
    const tokens = [condition.name, ...condition.synonyms];
    if (tokens.some((token) => noteMentionsWord(notesLower, token))) {
      return condition;
    }
  }
  return null;
}

/**
 * First brand evidenced by the filename's parts — brand-major, taxonomy
 * order (the grammar the hardcoded list had): a part matches when its
 * normalised token equals a brand token or contains one ('rednike' → Nike).
 * The proposal is the taxonomy's canonical display name, never the source
 * spelling.
 */
function findBrandInFilename(
  parts: readonly string[],
  brands: readonly TaxonomyBrandNode[],
): { brand: TaxonomyBrandNode; part: string } | null {
  const tokens = brandTokenIndex(brands);
  for (const brand of brands) {
    const brandTokens = tokens.get(brand.id) ?? [];
    for (const part of parts) {
      const token = normalizeBrandToken(part);
      if (!token) continue;
      if (brandTokens.some((t) => token === t || token.includes(t))) {
        return { brand, part };
      }
    }
  }
  return null;
}

/**
 * First brand mentioned in the seller's free-text notes. One normalisation
 * pass over the whole note (spaces included dropped — 'the north face
 * jacket' becomes one token stream containing 'thenorthface'), then the
 * same token-containment grammar as the filename.
 */
function findBrandInNotes(
  notes: string,
  brands: readonly TaxonomyBrandNode[],
): TaxonomyBrandNode | null {
  const haystack = normalizeBrandToken(notes);
  if (!haystack) return null;
  const tokens = brandTokenIndex(brands);
  for (const brand of brands) {
    const brandTokens = tokens.get(brand.id) ?? [];
    if (brandTokens.some((t) => haystack.includes(t))) return brand;
  }
  return null;
}

/**
 * Extract field-level candidates from the filename.
 * This is a heuristic parser — it does NOT fabricate fields it cannot
 * evidence from the filename. Fields with no evidence are abstained.
 */
function parseFilename(
  filename: string,
  brands: readonly TaxonomyBrandNode[],
  colours: readonly TaxonomyVocabularyNode[],
  materials: readonly TaxonomyVocabularyNode[],
): FieldCandidate[] {
  const candidates: FieldCandidate[] = [];
  const baseName = filename.replace(/\.[^.]+$/, ''); // strip extension
  const parts = baseName.split(/[-_\s]+/).filter(Boolean);

  // Brand detection: evidence from the taxonomy vocabulary only — the
  // proposal is always the canonical brand name.
  const evidence = findBrandInFilename(parts, brands);
  if (evidence) {
    candidates.push({
      field: 'brand',
      value: evidence.brand.name,
      evidence: {
        source: 'filename',
        detail: `Found "${evidence.part}" in filename`,
      },
      abstained: false,
    });
  }

  const lowerParts = parts.map((p) => p.toLowerCase());

  // Size detection: look for common size patterns.
  const sizePattern = /^(xs|s|m|l|xl|xxl|xxxl|2xl|3xl|4xl|5xl|6xl|onesize|os)$/i;
  const sizeMatch = lowerParts.find((p) => sizePattern.test(p));
  if (sizeMatch) {
    candidates.push({
      field: 'size',
      value: sizeMatch.toUpperCase().replace('OS', 'One Size'),
      evidence: {
        source: 'filename',
        detail: `Found size token "${sizeMatch}" in filename`,
      },
      abstained: false,
    });
  }

  // Numeric size detection (e.g., "32", "28W", "40R").
  const numericSizePattern = /^(\d{2})([wrlx])?$/i;
  const numericMatch = parts.find((p) => numericSizePattern.test(p));
  if (numericMatch && !sizeMatch) {
    candidates.push({
      field: 'size',
      value: numericMatch.toUpperCase(),
      evidence: {
        source: 'filename',
        detail: `Found numeric size "${numericMatch}" in filename`,
      },
      abstained: false,
    });
  }

  // Colour detection: the migration-419 vocabulary is the only source —
  // filename parts are matched against the nodes' names + synonyms on word
  // boundaries (a part equals a token, or a multi-word synonym like
  // 'navy blue' spans adjacent parts). The proposal is the canonical name.
  const colourEvidence = findColourInParts(lowerParts, colours);
  if (colourEvidence) {
    candidates.push({
      field: 'color',
      value: colourEvidence.name,
      evidence: {
        source: 'filename',
        detail: `Found "${colourEvidence.evidenced}" in filename`,
      },
      abstained: false,
    });
  }

  // Material detection: the migration-413 vocabulary, same grammar.
  const materialEvidence = findVocabularyNodeInText(baseName, materials);
  if (materialEvidence) {
    candidates.push({
      field: 'material',
      value: materialEvidence.name,
      evidence: {
        source: 'filename',
        detail: `Found material "${materialEvidence.name}" in filename`,
      },
      abstained: false,
    });
  }

  // Title: use the filename itself as a title candidate, cleaned up.
  const cleanTitle = baseName
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleanTitle.length >= 3) {
    candidates.push({
      field: 'title',
      value: capitalizeWords(cleanTitle),
      evidence: {
        source: 'filename',
        detail: 'Derived from the uploaded filename',
      },
      abstained: false,
    });
  }

  return candidates;
}

/**
 * Extract candidates from seller notes (free-text the seller typed).
 */
function parseSellerNotes(
  notes: string,
  brands: readonly TaxonomyBrandNode[],
  conditions: readonly TaxonomyVocabularyNode[],
  colours: readonly TaxonomyVocabularyNode[],
  materials: readonly TaxonomyVocabularyNode[],
): FieldCandidate[] {
  const candidates: FieldCandidate[] = [];

  // Condition detection from seller notes — the taxonomy condition
  // vocabulary (canonical names + migration-414 synonyms) is the only
  // source: a proposal is always a canonical tier the write path can
  // store, and an unevidenced phrase ('like new', 'brand new') abstains
  // instead of inventing a tier.
  const condition = findConditionInNotes(notes, conditions);
  if (condition) {
    candidates.push({
      field: 'condition',
      value: condition.name,
      evidence: {
        source: 'seller_notes',
        detail: `Seller wrote: "${notes.slice(0, 100)}"`,
      },
      abstained: false,
    });
  }

  // Brand mention in notes — taxonomy vocabulary only, canonical name out.
  const mentioned = findBrandInNotes(notes, brands);
  if (mentioned) {
    candidates.push({
      field: 'brand',
      value: mentioned.name,
      evidence: {
        source: 'seller_notes',
        detail: `Seller mentioned "${mentioned.name}" in notes`,
      },
      abstained: false,
    });
  }

  // Colour / material mentions in notes — the same vocabulary-only grammar
  // as the condition path: word-boundary matches against names + synonyms,
  // canonical name out, abstention when nothing is evidenced.
  const colourMention = findVocabularyNodeInText(notes, colours);
  if (colourMention) {
    candidates.push({
      field: 'color',
      value: colourMention.name,
      evidence: {
        source: 'seller_notes',
        detail: `Seller wrote "${colourMention.name}" in notes`,
      },
      abstained: false,
    });
  }

  const materialMention = findVocabularyNodeInText(notes, materials);
  if (materialMention) {
    candidates.push({
      field: 'material',
      value: materialMention.name,
      evidence: {
        source: 'seller_notes',
        detail: `Seller wrote "${materialMention.name}" in notes`,
      },
      abstained: false,
    });
  }

  return candidates;
}

/**
 * Generate abstention candidates for fields that have no evidence.
 * This is the key anti-fabrication mechanism: the system explicitly
 * says "I don't know" for fields it cannot evidence.
 */
function generateAbstentions(presentFields: Set<string>): FieldCandidate[] {
  const allFields = ['title', 'brand', 'size', 'color', 'material', 'condition', 'category'];
  const abstentions: FieldCandidate[] = [];
  for (const field of allFields) {
    if (!presentFields.has(field)) {
      abstentions.push({
        field,
        value: '',
        evidence: {
          source: 'filename',
          detail: 'No evidence found in the provided input',
        },
        abstained: true,
      });
    }
  }
  return abstentions;
}

function capitalizeFirst(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function capitalizeWords(s: string): string {
  return s.split(' ').map(capitalizeFirst).join(' ');
}

export const registerListingIntelligenceRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
}: ListingIntelligenceRouteDependencies) => {
  // ── POST /listing-intelligence/run — generate field-level suggestions ─────
  //
  // This endpoint is advisory only. It never auto-applies suggestions.
  // The seller reviews each field candidate and decides whether to accept
  // or reject it. Fields with no evidence are explicitly abstained.
  app.post('/listing-intelligence/run', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const payload = runSuggestionsSchema.parse(request.body);

    const runId = `lir_${crypto.randomUUID()}`;
    const candidates: FieldCandidate[] = [];

    // Brand and condition evidence resolve against the live taxonomy
    // vocabulary — the same rows the composer, import mapping and
    // write-path normaliser converge on. An unavailable taxonomy yields no
    // brand, condition, colour or material proposals: those fields abstain rather than
    // suggesting spellings the vocabulary cannot confirm.
    const vocabulary = await loadListingTaxonomyVocabulary(db);
    const brands = suggestionBrands(vocabulary);
    const conditions = suggestionConditions(vocabulary);
    const colours = suggestionColours(vocabulary);
    const materials = suggestionMaterials(vocabulary);

    // Parse filename for evidence.
    if (payload.filename) {
      candidates.push(...parseFilename(payload.filename, brands, colours, materials));
    }

    // Parse seller notes for evidence.
    if (payload.sellerNotes) {
      candidates.push(...parseSellerNotes(payload.sellerNotes, brands, conditions, colours, materials));
    }

    // Deduplicate: if multiple sources suggest the same field, prefer the
    // first evidence (filename > seller notes).
    const seenFields = new Set<string>();
    const dedupedCandidates: FieldCandidate[] = [];
    for (const candidate of candidates) {
      if (!seenFields.has(candidate.field)) {
        dedupedCandidates.push(candidate);
        seenFields.add(candidate.field);
      }
    }

    // Generate abstentions for fields with no evidence.
    const abstentions = generateAbstentions(seenFields);
    const allCandidates = [...dedupedCandidates, ...abstentions];

    const run: SuggestionRun = {
      id: runId,
      listingId: payload.listingId ?? null,
      candidates: allCandidates,
      version: LISTING_INTELLIGENCE_VERSION,
      createdAt: new Date().toISOString(),
    };

    // Persist the run for auditability.
    const client = await db.connect();
    try {
      await client.query(
        `INSERT INTO listing_intelligence_runs (
           id, listing_id, seller_id, candidates, version, created_at
         )
         VALUES ($1, $2, $3, $4::jsonb, $5, $6)
         ON CONFLICT DO NOTHING`,
        [
          runId,
          payload.listingId ?? null,
          actorUserId,
          JSON.stringify(allCandidates),
          LISTING_INTELLIGENCE_VERSION,
          run.createdAt,
        ],
      );
    } catch (error) {
      // Non-fatal: the run is returned to the client regardless. Persistence
      // is for audit only.
      app.log.error({ err: error, runId }, 'Failed to persist listing intelligence run');
    } finally {
      client.release();
    }

    reply.code(200);
    return { ok: true, run };
  });

  // ── GET /listing-intelligence/runs/:runId — retrieve a past run ───────────
  app.get('/listing-intelligence/runs/:runId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { runId } = z
      .object({ runId: z.string().min(2).max(120) })
      .parse(request.params);

    const result = await db.query<{
      id: string;
      listing_id: string | null;
      seller_id: string;
      candidates: FieldCandidate[];
      version: string;
      created_at: string;
    }>(
      `SELECT id, listing_id, seller_id, candidates, version, created_at::text
       FROM listing_intelligence_runs
       WHERE id = $1
       LIMIT 1`,
      [runId],
    );
    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Listing intelligence run not found' };
    }
    const row = result.rows[0];
    if (row.seller_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Only the requesting seller can view this run' };
    }
    return {
      ok: true,
      run: {
        id: row.id,
        listingId: row.listing_id,
        candidates: row.candidates,
        version: row.version,
        createdAt: row.created_at,
      },
    };
  });
};
