/**
 * Wave-80 write-path wiring lock — every listing mutation path that accepts
 * free-text category/subcategory/brand/size/condition must normalise them
 * against taxonomy_nodes before the INSERT/UPDATE.
 *
 * This is a source-guard test, the same convention listingQuantityPatch.test.ts
 * and offerFloor.test.ts use: the POST /listings and PATCH routes live inline
 * in src/index.ts and importing it boots the server and its pools, so the
 * guard reads the real bodies. The pure grammar itself is locked in
 * lib/taxonomyNormalisation.test.ts; this file locks the CALL SITES — the
 * six paths a taxonomy write can take:
 *
 *   1. POST /listings (create/upsert)                — index.ts
 *   2. PATCH /listings/:id + POST /:id/revisions     — applyListingPatch, index.ts
 *   3. applyListingFieldPatch (batch edit, sellers)  — lib/listingPatch.ts
 *   4. catalog import publication (draft creation)   — catalogImportPublication.ts
 *   5. device sync push (upsert)                     — routes/sync.ts
 *   6. clone / relist                                — lib/listingClone.ts
 *
 * A new listing write path that forgets the call fails here, not in a facet
 * split six months later.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (rel: string) => readFileSync(path.join(SRC, rel), 'utf8');

const indexSource = read('index.ts');
const patchSource = read('lib/listingPatch.ts');
const publicationSource = read('domain/catalogImports/catalogImportPublication.ts');
const syncSource = read('routes/sync.ts');
const cloneSource = read('lib/listingClone.ts');

const CALL = 'normaliseListingWriteFields';

/** Slice the source between two anchors, failing loudly when either rots. */
function sliceBetween(source: string, from: string, to: string, label: string): string {
  const start = source.indexOf(from);
  assert.ok(start >= 0, `${label}: anchor '${from}' not found — the guard rotted`);
  const end = source.indexOf(to, start + from.length);
  assert.ok(end > start, `${label}: end anchor '${to}' not found after the start`);
  return source.slice(start, end);
}

// ── 1. POST /listings (create/upsert) ─────────────────────────────────────

test('POST /listings normalises taxonomy fields before validation and the INSERT', () => {
  const createHandler = sliceBetween(
    indexSource,
    "app.post('/listings', {",
    'INSERT INTO listings (',
    'POST /listings',
  );
  assert.ok(
    createHandler.includes(CALL),
    'POST /listings must call normaliseListingWriteFields before the INSERT',
  );
  // The call sits BEFORE the activation-validation gate, so the policy
  // checks see canonical values, not raw free text.
  assert.ok(
    createHandler.indexOf(CALL) < createHandler.indexOf('validateListingActivation'),
    'normalisation must run before validateListingActivation',
  );
});

// ── 2. PATCH /listings/:id + revisions ────────────────────────────────────

test('applyListingPatch normalises before the column loop (PATCH + revisions)', () => {
  const patchFn = sliceBetween(
    indexSource,
    'async function applyListingPatch',
    "app.delete('/listings/:listingId'",
    'applyListingPatch',
  );
  assert.ok(
    patchFn.includes(CALL),
    'applyListingPatch must call normaliseListingWriteFields before building the SET clause',
  );
  assert.ok(
    patchFn.indexOf(CALL) < patchFn.indexOf("add('category', payload.category)"),
    'normalisation must run before the category column write',
  );
  // Both entry points share the function — the route registrations prove it.
  assert.ok(indexSource.includes("app.patch('/listings/:listingId', (request, reply) => applyListingPatch(request, reply, false))"));
  assert.ok(indexSource.includes("app.post('/listings/:listingId/revisions', (request, reply) => applyListingPatch(request, reply, true))"));
});

// ── 3. applyListingFieldPatch (batch edit + price adjust) ─────────────────

test('applyListingFieldPatch normalises before the batch column loop', () => {
  const fn = sliceBetween(
    patchSource,
    'export async function applyListingFieldPatch',
    'async function recordListingEditAudit',
    'applyListingFieldPatch',
  );
  assert.ok(
    fn.includes(CALL),
    'applyListingFieldPatch must call normaliseListingWriteFields — the batch surface shares the single-listing contract',
  );
  assert.ok(
    fn.indexOf(CALL) < fn.indexOf('LISTING_EDIT_PATCH_COLUMNS'),
    'normalisation must run before the column loop reads the patch',
  );
});

// ── 4. Catalog import publication ─────────────────────────────────────────

test('createDraftListing normalises the published fields at the INSERT', () => {
  const fn = sliceBetween(
    publicationSource,
    'async function createDraftListing',
    'function isTimeoutError',
    'createDraftListing',
  );
  assert.ok(
    fn.includes(CALL),
    'createDraftListing must normalise — seller review edits store raw scalars',
  );
  assert.ok(
    fn.includes('taxonomy.category ?? null'),
    'the INSERT must write the normalised values, not the raw fields',
  );
  // Wave-84: subcategory carries through when the source's normalised_fields
  // include one — resolved to a node id by the normaliser, honest null
  // otherwise (never a guessed child node).
  assert.ok(
    fn.includes('subcategory: fields.subcategory'),
    'createDraftListing must pass the extracted subcategory to the normaliser',
  );
  assert.ok(
    fn.includes('taxonomy.subcategory ?? null'),
    'the draft INSERT must write the normalised subcategory column',
  );
});

// ── 5. Device sync push ───────────────────────────────────────────────────

test('sync push normalises before the listing UPDATE/INSERT branches', () => {
  const pushRoute = sliceBetween(
    syncSource,
    "app.post('/sync/push'",
    'Unsupported operation',
    'sync push',
  );
  assert.ok(
    pushRoute.includes(CALL),
    'device sync is a seller-authored listing write and must normalise',
  );
  assert.ok(
    pushRoute.includes('UPDATE listings') && pushRoute.includes('INSERT INTO listings'),
    'the guard must cover both the UPDATE and INSERT branches',
  );
  assert.ok(
    pushRoute.indexOf(CALL) < pushRoute.indexOf('UPDATE listings'),
    'normalisation must run before either write branch',
  );
});

// ── 6. Clone / relist ─────────────────────────────────────────────────────

test('cloneListingRow normalises the copied taxonomy values', () => {
  const fn = sliceBetween(
    cloneSource,
    'export async function cloneListingRow',
    '// listing_images rows',
    'cloneListingRow',
  );
  assert.ok(
    fn.includes(CALL),
    'a clone/relist is an INSERT INTO listings and must converge legacy values',
  );
  assert.ok(
    fn.includes('taxonomy.category ?? null'),
    'the clone INSERT must write the normalised values',
  );
});

// ── Import presence (guards against comment-only false positives) ─────────

test('every wired file imports the normaliser from lib/taxonomyValidation', () => {
  for (const [name, source] of [
    ['index.ts', indexSource],
    ['lib/listingPatch.ts', patchSource],
    ['catalogImportPublication.ts', publicationSource],
    ['routes/sync.ts', syncSource],
    ['lib/listingClone.ts', cloneSource],
  ] as const) {
    assert.match(
      source,
      /import\s+\{[^}]*normaliseListingWriteFields[^}]*\}\s+from\s+'[^']*lib\/taxonomyValidation\.js'|import\s+\{[^}]*normaliseListingWriteFields[^}]*\}\s+from\s+'\.[^']*taxonomyValidation\.js'/,
      `${name} must import normaliseListingWriteFields from taxonomyValidation`,
    );
  }
});

// ── No raw taxonomy writes bypass the normaliser in the create route ──────

test('the POST /listings INSERT binds the normalised payload fields', () => {
  // The slice spans the SQL text AND its params array (the params bind
  // after the ON CONFLICT clause in the statement string).
  const insert = sliceBetween(
    indexSource,
    'INSERT INTO listings (',
    'Listing ID belongs to another seller',
    'POST /listings INSERT',
  );
  // The INSERT binds payload.category/brand/size/condition — which the
  // handler reassigns from the normaliser before this statement runs.
  assert.ok(insert.includes('payload.category ?? null'));
  assert.ok(insert.includes('payload.brand ?? null'));
  assert.ok(insert.includes('payload.size ?? null'));
  assert.ok(insert.includes('payload.condition ?? null'));
});
