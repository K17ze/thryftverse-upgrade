#!/usr/bin/env node
/**
 * Binds the shared modules that the two clients genuinely both import to the
 * capability IDs they serve, so `canonicalContracts` stops being empty for the
 * high-risk surfaces. Only pairs verified by an import on BOTH clients (and, for
 * most, the backend too) are added — this is evidence, not aspiration.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const manifestPath = path.join(root, 'docs/product/capabilities.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const exists = (rel) => fs.existsSync(path.join(root, rel));

const COOWN = 'packages/contracts/coown.js';
const COOWN_WINDOW = 'packages/contracts/coownWindow.js';
const COOWN_SCREENER = 'packages/domain/coownScreener.js';
const SUSTAINABILITY = 'packages/contracts/sustainabilityTags.js';
const CREATOR_AUDIO = 'packages/domain/creatorAudioContract.js';

/**
 * id -> shared modules. Each pair is backed by a real import on both supported
 * clients; the comment names the anchors.
 */
const BINDINGS = {
  // co-own issuance/trade semantics: native marketApi.ts + tradeFlow.ts and web
  // coownIssuance.ts/useTradeWorkflow.ts both parse/format through coown.js.
  'CO-01': [COOWN],
  'CO-02': [COOWN],
  'CO-03': [COOWN],
  'CO-04': [COOWN],
  'CO-05': [COOWN],
  'CO-06': [COOWN],
  // screener + window metrics: native AssetLeaderboardScreen and web
  // coown-queries/LeaderboardView both call collectCoOwnScreenerPages and
  // assertCoOwnWindowCoverage.
  'CO-07': [COOWN_WINDOW, COOWN_SCREENER],
  'CO-08': [COOWN_WINDOW, COOWN_SCREENER],
  // listing tags: native listingsApi/listingMapper and web listings.ts both
  // parse with parseSellerSustainabilityTags; backend listingPatch.ts too.
  'SELL-02': [SUSTAINABILITY],
  // creator audio content types: native AudioTypes.ts and web
  // CanonicalAudioTracksEditor.tsx both resolve through the shared contract.
  'CRE-03': [CREATOR_AUDIO],
};

let added = 0;
for (const [id, modules] of Object.entries(BINDINGS)) {
  const capability = manifest.capabilities.find((c) => c.id === id);
  if (!capability) {
    console.warn(`  ! ${id} not found — skipped`);
    continue;
  }
  const current = Array.isArray(capability.canonicalContracts) ? capability.canonicalContracts : [];
  const present = new Set(current.map((entry) => (typeof entry === 'string' ? entry : entry.file)));
  for (const file of modules) {
    if (!exists(file)) {
      console.warn(`  ! ${id}: ${file} does not exist — skipped`);
      continue;
    }
    if (present.has(file)) continue;
    current.push({ file, relation: 'shared_contract' });
    added += 1;
  }
  capability.canonicalContracts = current;
}

fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Added ${added} canonical contract reference(s) across ${Object.keys(BINDINGS).length} ids.`);
