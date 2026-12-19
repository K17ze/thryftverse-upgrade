/**
 * POST /listing-intelligence/run — brand and condition suggestions resolve
 * against the live taxonomy vocabulary (wave 81 brands, wave 88 conditions).
 *
 * The contract this pins:
 *
 *   - A brand proposal is ALWAYS a canonical taxonomy brand name — the
 *     vocabulary's own display name — never a source spelling ('adidas',
 *     'UNIQLO', 'Stüssy') the write path would have to renormalise after
 *     the seller accepts the suggestion.
 *   - Matching goes through the brandResolver grammar (NFKD + case/
 *     punctuation folding, synonyms included): 'hermes' evidences Hermès,
 *     'docs' evidences Dr. Martens, 'northface' evidences The North Face.
 *   - The 'Other' picker tail is never proposed — it is a fallback row for
 *     sellers, not a brand a filename or note evidences.
 *   - A condition proposal is ALWAYS one of the four canonical tiers
 *     (migration 171) — 'New' / 'Like new' / 'Fair' can never be proposed.
 *     Evidence is the vocabulary's own names + migration-414 synonyms
 *     ('nwt' → New with tags, 'excellent' → Very good, 'fair' →
 *     Satisfactory), matched on word boundaries; a colloquial phrase with
 *     no canonical tier abstains (migration 414's anti-upgrade rule).
 *   - An unavailable taxonomy FAILS CLOSED: no brand or condition
 *     proposals, those fields abstain — never a hand-copied list standing
 *     in for the vocabulary.
 *
 * Route-level tests run the real `registerListingIntelligenceRoutes` against
 * a scripted `pg.Pool` (the searchAutocomplete.test.ts pattern). Note the
 * vocabulary loader caches for 60s per process: the fail-closed case is
 * declared FIRST (a failed load never caches, so a later successful load
 * cannot poison it), and every later test shares the one cached vocabulary.
 */
import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

import { registerListingIntelligenceRoutes } from "./listingIntelligence.js";

// ── Scripted pool harness (searchScoped.test.ts pattern) ─────────────────────

function empty<T extends QueryResultRow>(): QueryResult<T> {
  return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
}

function rows<T extends QueryResultRow>(r: T[]): QueryResult<T> {
  return { rows: r, rowCount: r.length } as QueryResult<T>;
}

/** The vocabulary statement loadListingTaxonomyVocabulary issues. */
const isVocabularyQuery = (text: string) => text.includes("FROM taxonomy_nodes");

interface ScriptedNode {
  id: string;
  name: string;
  type: "brand" | "condition";
  synonyms?: string[];
  sortOrder?: number;
}

/**
 * A representative slice of the migration-413 vocabulary — the brands the
 * cases below evidence, in taxonomy sort order, plus the 'Other' tail.
 */
const SCRIPTED_BRANDS: ScriptedNode[] = [
  { id: "brand-nike", name: "Nike", type: "brand" },
  { id: "brand-adidas", name: "Adidas", type: "brand" },
  { id: "brand-hm", name: "H&M", type: "brand", synonyms: ["hm"] },
  { id: "brand-levis", name: "Levi's", type: "brand", synonyms: ["levi", "levis", "levi strauss"] },
  { id: "brand-the-north-face", name: "The North Face", type: "brand", synonyms: ["north face", "tnf"] },
  { id: "brand-stussy", name: "Stussy", type: "brand", synonyms: ["stüssy"] },
  { id: "brand-hermes", name: "Hermès", type: "brand" },
  { id: "brand-dr-martens", name: "Dr. Martens", type: "brand", synonyms: ["docs"] },
  { id: "brand-tommy-hilfiger", name: "Tommy Hilfiger", type: "brand", synonyms: ["tommy"] },
  { id: "brand-other", name: "Other", type: "brand" },
];

/**
 * The migration-171/414 condition vocabulary — the four canonical tiers in
 * sort order (best → worst) with the used-market synonyms a seller note can
 * evidence. This is the ONLY condition source the route may propose from.
 */
const SCRIPTED_CONDITIONS: ScriptedNode[] = [
  { id: "condition-new-with-tags", name: "New with tags", type: "condition", synonyms: ["nwt", "with tags"], sortOrder: 0 },
  { id: "condition-very-good", name: "Very good", type: "condition", synonyms: ["very good condition", "used - very good", "excellent"], sortOrder: 1 },
  { id: "condition-good", name: "Good", type: "condition", synonyms: ["good condition", "used - good"], sortOrder: 2 },
  { id: "condition-satisfactory", name: "Satisfactory", type: "condition", synonyms: ["fair", "used - fair", "acceptable"], sortOrder: 3 },
];

const SCRIPTED_VOCABULARY = [...SCRIPTED_BRANDS, ...SCRIPTED_CONDITIONS];

function fakeDb(nodes: ScriptedNode[] | null) {
  const calls: string[] = [];
  // The scripted-pool pattern of searchAutocomplete.test.ts: a text matcher
  // answers the statements this route issues; anything unmatched is empty.
  const matcher = (text: string): QueryResult | undefined => {
    if (isVocabularyQuery(text)) {
      if (!nodes) throw new Error("taxonomy table not available");
      return rows(
        nodes.map(
          (n): QueryResultRow => ({
            id: n.id,
            name: n.name,
            display_key: n.name,
            type: n.type,
            parent_id: null,
            sort_order: n.sortOrder ?? 0,
            synonyms: n.synonyms ?? [],
          }),
        ),
      );
    }
    return undefined;
  };
  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
    ): Promise<QueryResult<T>> {
      calls.push(text);
      return (matcher(text) ?? empty()) as QueryResult<T>;
    },
    async connect() {
      return {
        async query(text: string) {
          calls.push(text);
          return empty();
        },
        release() {},
      };
    },
  };
  return db as unknown as Pool & { calls: string[] };
}

async function buildApp(nodes: ScriptedNode[] | null) {
  const db = fakeDb(nodes);
  const app = Fastify();
  registerListingIntelligenceRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => "user_1",
  });
  await app.ready();
  return { app, db };
}

type Candidate = {
  field: string;
  value: string;
  evidence: { source: string; detail: string };
  abstained: boolean;
};

type RunBody = {
  ok: boolean;
  run: {
    id: string;
    candidates: Candidate[];
    version: string;
  };
};

async function runSuggestions(
  app: Awaited<ReturnType<typeof buildApp>>["app"],
  body: Record<string, unknown>,
): Promise<RunBody> {
  const response = await app.inject({
    method: "POST",
    url: "/listing-intelligence/run",
    payload: {
      // The schema requires at least one photo — the endpoint's own contract.
      photos: [{ id: "p1", url: "https://example.com/p.jpg" }],
      ...body,
    },
  });
  assert.equal(response.statusCode, 200);
  return response.json() as RunBody;
}

const brandCandidate = (body: RunBody): Candidate | undefined =>
  body.run.candidates.find((c) => c.field === "brand" && !c.abstained);

const brandAbstention = (body: RunBody): Candidate | undefined =>
  body.run.candidates.find((c) => c.field === "brand" && c.abstained);

const conditionCandidate = (body: RunBody): Candidate | undefined =>
  body.run.candidates.find((c) => c.field === "condition" && !c.abstained);

const conditionAbstention = (body: RunBody): Candidate | undefined =>
  body.run.candidates.find((c) => c.field === "condition" && c.abstained);

// ── Fail-closed: an unavailable taxonomy proposes nothing ───────────────────
// Declared FIRST on purpose: a failed vocabulary load never populates the
// 60s cache, so this case cannot be poisoned by a later successful load.

test("brand and condition suggestions fail closed when the taxonomy is unavailable", async () => {
  const { app } = await buildApp(null);

  const body = await runSuggestions(app, {
    filename: "nike-air-max.jpg",
    sellerNotes: "NWT, excellent condition",
  });

  // No brand or condition proposal — and the fields honestly abstain
  // instead of falling back to hand-copied spellings or colloquial tiers.
  assert.equal(brandCandidate(body), undefined);
  assert.ok(brandAbstention(body), "brand should abstain without the vocabulary");
  assert.equal(conditionCandidate(body), undefined);
  assert.ok(conditionAbstention(body), "condition should abstain without the vocabulary");
  assert.ok(body.run.version.startsWith("listing-intel-v2"));
});

// ── Filename evidence → canonical taxonomy names ────────────────────────────

test("filename brand evidence proposes the canonical taxonomy name", async () => {
  const { app } = await buildApp(SCRIPTED_VOCABULARY);

  // Source spellings the old hardcoded list + capitalizeBrand map produced
  // ('adidas', 'UNIQLO', 'Stüssy') now converge on the vocabulary's names.
  const adidas = await runSuggestions(app, { filename: "ADIDAS_SAMBA_RED.jpg" });
  assert.equal(brandCandidate(adidas)?.value, "Adidas");
  assert.equal(brandCandidate(adidas)?.evidence.source, "filename");

  const northFace = await runSuggestions(app, { filename: "northface-windrunner.jpg" });
  assert.equal(brandCandidate(northFace)?.value, "The North Face");

  const tnf = await runSuggestions(app, { filename: "tnf-nuptse.jpg" });
  assert.equal(brandCandidate(tnf)?.value, "The North Face");

  const stussy = await runSuggestions(app, { filename: "stüssy-hoodie.jpg" });
  assert.equal(brandCandidate(stussy)?.value, "Stussy");

  const hermes = await runSuggestions(app, { filename: "hermes-birkin.jpg" });
  assert.equal(brandCandidate(hermes)?.value, "Hermès");

  const levis = await runSuggestions(app, { filename: "levis-501.jpg" });
  assert.equal(brandCandidate(levis)?.value, "Levi's");
});

test("a brand embedded in a filename part still evidences its brand", async () => {
  const { app } = await buildApp(SCRIPTED_VOCABULARY);

  // The containment grammar the hardcoded list had ('rednike' → Nike)
  // survives the vocabulary convergence.
  const body = await runSuggestions(app, { filename: "rednike-tracktop.jpg" });
  assert.equal(brandCandidate(body)?.value, "Nike");
});

// ── Seller-notes evidence through the same grammar ──────────────────────────

test("seller-notes brand evidence resolves through synonyms to canonical names", async () => {
  const { app } = await buildApp(SCRIPTED_VOCABULARY);

  const docs = await runSuggestions(app, {
    sellerNotes: "Authentic docs, barely worn — original box included.",
  });
  assert.equal(brandCandidate(docs)?.value, "Dr. Martens");
  assert.equal(brandCandidate(docs)?.evidence.source, "seller_notes");

  const northFace = await runSuggestions(app, {
    sellerNotes: "The north face jacket, size M.",
  });
  assert.equal(brandCandidate(northFace)?.value, "The North Face");

  const tommy = await runSuggestions(app, { sellerNotes: "Tommy shirt, NWT." });
  assert.equal(brandCandidate(tommy)?.value, "Tommy Hilfiger");
});

// ── The vocabulary is the only source ───────────────────────────────────────

test("off-vocabulary brands are never proposed", async () => {
  const { app } = await buildApp(SCRIPTED_VOCABULARY);

  const body = await runSuggestions(app, { filename: "guapisimo-x.jpg" });
  assert.equal(brandCandidate(body), undefined);
  assert.ok(brandAbstention(body));
});

test("the 'Other' picker tail is never proposed", async () => {
  const { app } = await buildApp(SCRIPTED_VOCABULARY);

  // 'Other' is in the scripted vocabulary but is the picker's fallback row —
  // a filename or note containing the word must not turn it into a brand
  // proposal.
  const body = await runSuggestions(app, { filename: "other-vintage-item.jpg" });
  assert.equal(brandCandidate(body), undefined);
  assert.ok(brandAbstention(body));
});

// ── Condition evidence (wave 88): canonical tiers only ──────────────────────

test("seller-notes condition evidence proposes canonical tiers via 414 synonyms", async () => {
  const { app } = await buildApp(SCRIPTED_VOCABULARY);

  // 'nwt' is a migration-414 synonym of New with tags — the proposal is the
  // canonical name, never the source spelling.
  const nwt = await runSuggestions(app, { sellerNotes: "Jacket, NWT with box." });
  assert.equal(conditionCandidate(nwt)?.value, "New with tags");
  assert.equal(conditionCandidate(nwt)?.evidence.source, "seller_notes");

  const excellent = await runSuggestions(app, { sellerNotes: "Excellent condition, barely used." });
  assert.equal(conditionCandidate(excellent)?.value, "Very good");

  const fair = await runSuggestions(app, { sellerNotes: "Fair condition, some pilling." });
  assert.equal(conditionCandidate(fair)?.value, "Satisfactory");

  const goodCondition = await runSuggestions(app, { sellerNotes: "Good condition overall." });
  assert.equal(conditionCandidate(goodCondition)?.value, "Good");

  const acceptable = await runSuggestions(app, { sellerNotes: "Acceptable shape, honest pricing." });
  assert.equal(conditionCandidate(acceptable)?.value, "Satisfactory");
});

test("condition phrases outside the vocabulary abstain — no invented tiers", async () => {
  const { app } = await buildApp(SCRIPTED_VOCABULARY);

  // 'Like new' / 'worn once' have no canonical tier: the old hardcoded
  // table proposed 'Like new' — a value the canonical scale does not
  // contain and the write path cannot normalise. It must abstain now.
  const likeNew = await runSuggestions(app, { sellerNotes: "Like new, worn once." });
  assert.equal(conditionCandidate(likeNew), undefined);
  assert.ok(conditionAbstention(likeNew), "'like new' must abstain, not propose a tier");

  // 'Brand new' carries the same ambiguity migration 414's anti-upgrade
  // rule refuses to converge onto 'New with tags' (tags unstated).
  const brandNew = await runSuggestions(app, { sellerNotes: "Brand new with box." });
  assert.equal(conditionCandidate(brandNew), undefined);

  // Word-boundary matching: 'fairly' must not evidence 'fair'.
  const fairly = await runSuggestions(app, { sellerNotes: "Fairly priced, no flaws." });
  assert.equal(conditionCandidate(fairly), undefined);
});

// ── Run shape ────────────────────────────────────────────────────────────────

test("the run carries the v2 version and honest abstentions", async () => {
  const { app } = await buildApp(SCRIPTED_VOCABULARY);

  // No filename, no notes — every field the endpoint answers must abstain.
  // (A filename alone derives a title candidate; that is the parser's own
  // evidence, not a fabrication.)
  const body = await runSuggestions(app, {});

  assert.ok(body.run.version.startsWith("listing-intel-v2"));
  const abstainedFields = body.run.candidates
    .filter((c) => c.abstained)
    .map((c) => c.field);
  for (const field of ["title", "brand", "size", "color", "condition", "category"]) {
    assert.ok(abstainedFields.includes(field), `${field} should abstain`);
  }
});