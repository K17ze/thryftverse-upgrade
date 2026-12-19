/**
 * Wave-84 publication media-binding lock (behavioural).
 *
 * catalogImportMediaBinding is the seam that finally attaches the media the
 * catalogue-import saga ingested to the draft listing publication creates.
 * These tests drive the real function against a scripted PoolClient fake and
 * pin the contract:
 *
 *   - finalized + (gated: published) media binds with the canonical attach
 *     grammar — deterministic `limg_<media row id>`, dense sort_order,
 *     media_bindings upsert for published assets, finalization re-scope,
 *     first image becomes listings.image_url (cover convention);
 *   - fail-closed: unverified / quarantined / owner-mismatched / condemned /
 *     non-media rows are skipped — a text-only draft is honest, a broken
 *     image reference never is;
 *   - production gate parity: gate ON binds only published assets via
 *     canonical_url (attachListingMedia's rule), never a pre-moderation URL;
 *   - replay safety: re-running the binding converges on the same deterministic
 *     ids with upsert grammar — no duplicated rows.
 *
 * The module deliberately imports nothing but pg types + the logger, so this
 * test runs offline without Redis/Postgres. The gate is a parameter (same as
 * attachListingMedia), not a module-level config read.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { bindImportedMediaToDraft } from './catalogImportMediaBinding.js';

const USER = 'usr_seller1';
const LISTING = 'listing_pub1';
const ITEM = 'cimp_item1';

interface CandidateRow {
  media_id: string;
  position: number;
  fetch_status: string;
  import_width: number | null;
  import_height: number | null;
  sniffed_mime_type: string | null;
  finalization_id: string | null;
  finalization_status: string | null;
  public_url: string | null;
  finalization_owner_id: string | null;
  content_type: string | null;
  asset_id: string | null;
  asset_status: string | null;
  canonical_url: string | null;
  media_kind: string | null;
  asset_width: number | null;
  asset_height: number | null;
  blurhash: string | null;
  focal_x: string | number | null;
  focal_y: string | number | null;
  poster_url: string | null;
}

function verifiedCandidate(overrides: Partial<CandidateRow> = {}): CandidateRow {
  return {
    media_id: 'cam_media1',
    position: 0,
    fetch_status: 'verified',
    import_width: 1200,
    import_height: 1600,
    sniffed_mime_type: 'image/jpeg',
    finalization_id: 'ufin_cam_media1',
    finalization_status: 'finalized',
    public_url: 'https://cdn.example.com/catalog-import/b/i/cam_media1.jpg',
    finalization_owner_id: USER,
    content_type: 'image/jpeg',
    asset_id: 'masset_cam_media1',
    asset_status: 'published',
    canonical_url: 'https://cdn.example.com/canonical/cam_media1.webp',
    media_kind: 'image',
    asset_width: 1200,
    asset_height: 1600,
    blurhash: 'uLOf%~4n9t~q00%M00D%-;jZ%2WB',
    focal_x: '0.50000',
    focal_y: '0.25000',
    poster_url: null,
    ...overrides,
  };
}

interface RecordedCall {
  sql: string;
  params: unknown[];
}

/** Scripted PoolClient: candidate SELECT returns the given rows; everything else is recorded. */
function makeFakeClient(candidates: CandidateRow[]) {
  const calls: RecordedCall[] = [];
  const client = {
    async query(sql: string, params: unknown[] = []) {
      calls.push({ sql, params });
      if (sql.includes('FROM catalog_import_media')) {
        return { rows: candidates, rowCount: candidates.length };
      }
      if (sql.includes('INSERT INTO listing_images')) {
        return { rows: [{ id: String(params[0]) }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as PoolClient;
  return { client, calls };
}

const listingImageInserts = (calls: RecordedCall[]) =>
  calls.filter((c) => c.sql.includes('INSERT INTO listing_images'));
const mediaBindingInserts = (calls: RecordedCall[]) =>
  calls.filter((c) => c.sql.includes('INSERT INTO media_bindings'));
const coverUpdates = (calls: RecordedCall[]) =>
  calls.filter((c) => c.sql.includes('UPDATE listings') && c.sql.includes('image_url'));

// ── Bind grammar ────────────────────────────────────────────────────────────

test('binds finalized media with the canonical attach grammar and a cover', async () => {
  const { client, calls } = makeFakeClient([
    verifiedCandidate(),
    verifiedCandidate({
      media_id: 'cam_media2',
      position: 1,
      finalization_id: 'ufin_cam_media2',
      public_url: 'https://cdn.example.com/2.jpg',
    }),
  ]);

  const summary = await bindImportedMediaToDraft(client, LISTING, USER, ITEM, false);

  assert.equal(summary.boundCount, 2);
  assert.equal(summary.skippedCount, 0);

  const inserts = listingImageInserts(calls);
  assert.equal(inserts.length, 2);
  // Deterministic provenance ids + dense source order; first image = cover.
  assert.equal(inserts[0].params[0], 'limg_cam_media1');
  assert.equal(inserts[1].params[0], 'limg_cam_media2');
  assert.equal(inserts[0].params[3], 0);
  assert.equal(inserts[1].params[3], 1);
  assert.equal(inserts[0].params[2], 'https://cdn.example.com/catalog-import/b/i/cam_media1.jpg');
  // Upsert grammar, not blind INSERT — replay must converge.
  assert.ok(inserts[0].sql.includes('ON CONFLICT (id) DO UPDATE'));

  // Cover convention: sort_order 0 URL becomes listings.image_url.
  assert.equal(summary.coverImageUrl, 'https://cdn.example.com/catalog-import/b/i/cam_media1.jpg');
  const covers = coverUpdates(calls);
  assert.equal(covers.length, 1);
  assert.equal(covers[0].params[0], LISTING);
  assert.equal(covers[0].params[1], summary.coverImageUrl);

  // media_bindings written for the published asset (role = media kind).
  const bindings = mediaBindingInserts(calls);
  assert.equal(bindings.length, 2);
  assert.equal(bindings[0].params[1], 'masset_cam_media1');
  assert.equal(bindings[0].params[3], LISTING);
  assert.equal(bindings[0].params[4], 'image');
  assert.ok(bindings[0].sql.includes("ON CONFLICT (media_asset_id, target_type, target_ref_id, role)"));

  // Finalization re-scoped to the listing (attach grammar).
  const rescope = calls.filter((c) => c.sql.includes('UPDATE upload_finalizations'));
  assert.equal(rescope.length, 2);
  assert.equal(rescope[0].params[0], 'ufin_cam_media1');
  assert.equal(rescope[0].params[1], LISTING);
});

test('media asset dimensions and normalised focal values are carried onto the listing row', async () => {
  const { client, calls } = makeFakeClient([
    verifiedCandidate({ asset_width: null, asset_height: null, focal_x: '0.75000', focal_y: null }),
  ]);

  await bindImportedMediaToDraft(client, LISTING, USER, ITEM, false);

  const insert = listingImageInserts(calls)[0];
  // Processor-measured dims win; import-row dims are the fallback.
  assert.equal(insert.params[4], 1200); // asset_width null → import_width
  assert.equal(insert.params[5], 1600);
  // pg NUMERIC arrives as a string — the binding converts it.
  assert.equal(insert.params[9], 0.75);
  assert.equal(insert.params[10], null);
});

// ── Production gate parity ──────────────────────────────────────────────────

test('gate ON binds only published assets and serves the canonical URL', async () => {
  const { client, calls } = makeFakeClient([
    verifiedCandidate(), // published
    verifiedCandidate({
      media_id: 'cam_media2',
      position: 1,
      asset_status: 'moderation_pending',
      canonical_url: null,
    }),
  ]);

  const summary = await bindImportedMediaToDraft(client, LISTING, USER, ITEM, true);

  assert.equal(summary.boundCount, 1);
  assert.equal(summary.skippedCount, 1);
  const insert = listingImageInserts(calls)[0];
  assert.equal(insert.params[2], 'https://cdn.example.com/canonical/cam_media1.webp');
});

// ── Fail-closed ─────────────────────────────────────────────────────────────

test('unfinalized, quarantined, foreign-owned and condemned media never bind', async () => {
  const { client, calls } = makeFakeClient([
    // Fetch never finalized — the saga's receipt is absent.
    verifiedCandidate({ media_id: 'cam_a', fetch_status: 'quarantined', finalization_id: null, finalization_status: null, public_url: null, asset_id: null, asset_status: null, canonical_url: null }),
    // Verified bytes but the finalization is missing.
    verifiedCandidate({ media_id: 'cam_b', finalization_status: null }),
    // Finalization belongs to another seller.
    verifiedCandidate({ media_id: 'cam_c', finalization_owner_id: 'usr_other' }),
    // Asset condemned by the pipeline — listingClone's filter, not ours to resurrect.
    verifiedCandidate({ media_id: 'cam_d', asset_status: 'revoked' }),
    // Not image/video content.
    verifiedCandidate({ media_id: 'cam_e', content_type: 'application/pdf' }),
  ]);

  const summary = await bindImportedMediaToDraft(client, LISTING, USER, ITEM, false);

  assert.equal(summary.boundCount, 0);
  assert.equal(summary.skippedCount, 5);
  assert.equal(summary.coverImageUrl, null);
  assert.equal(listingImageInserts(calls).length, 0);
  assert.equal(mediaBindingInserts(calls).length, 0);
  assert.equal(coverUpdates(calls).length, 0);
});

test('gate ON with no published media yields an honest text-only draft', async () => {
  const { client, calls } = makeFakeClient([
    verifiedCandidate({ asset_status: 'processing', canonical_url: null }),
  ]);

  const summary = await bindImportedMediaToDraft(client, LISTING, USER, ITEM, true);

  assert.equal(summary.boundCount, 0);
  assert.equal(summary.skippedCount, 1);
  assert.equal(summary.coverImageUrl, null);
  assert.equal(listingImageInserts(calls).length, 0);
});

// ── Replay safety ───────────────────────────────────────────────────────────

test('re-running the binding converges on the same ids without duplicating rows', async () => {
  const candidates = [verifiedCandidate(), verifiedCandidate({ media_id: 'cam_media2', position: 1 })];

  const firstRun = await bindImportedMediaToDraft(
    makeFakeClient(candidates).client, LISTING, USER, ITEM, false,
  );

  // Fresh client pair — the deterministic ids must be identical across runs.
  const { client, calls } = makeFakeClient(candidates);
  const secondRun = await bindImportedMediaToDraft(client, LISTING, USER, ITEM, false);

  assert.equal(firstRun.boundCount, secondRun.boundCount);
  const ids = listingImageInserts(calls).map((c) => c.params[0]);
  assert.deepEqual(ids, ['limg_cam_media1', 'limg_cam_media2']);
  // Both writes carry upsert grammar — a converging replay, not duplicates.
  for (const insert of listingImageInserts(calls)) {
    assert.ok(insert.sql.includes('ON CONFLICT (id) DO UPDATE'));
  }
  for (const binding of mediaBindingInserts(calls)) {
    assert.ok(binding.sql.includes('DO UPDATE SET removed_at = NULL'));
  }
});