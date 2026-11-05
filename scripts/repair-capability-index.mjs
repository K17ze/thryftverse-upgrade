#!/usr/bin/env node
/**
 * One-off repair for docs/product/capabilities.json after the retired co-own
 * pool screens were deleted.
 *
 * It removes entrypoint references to files that no longer exist and records
 * that CO-11's subject surface was retired (the pools were pruned on both
 * clients: web redirects to /co-own, native screens removed), so the finding is
 * closed by removal rather than by a code fix. Run once; the capability gate
 * then verifies the result.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const manifestPath = path.join(root, 'docs/product/capabilities.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const exists = (rel) => fs.existsSync(path.join(root, rel));

const removed = [];
for (const capability of manifest.capabilities) {
  for (const field of ['nativeEntrypoints', 'browserEntrypoints', 'canonicalContracts', 'backendHandlers', 'assessmentReports']) {
    if (!Array.isArray(capability[field])) continue;
    capability[field] = capability[field].filter((entry) => {
      const file = typeof entry === 'string' ? entry : entry.file;
      if (exists(file)) return true;
      removed.push(`${capability.id}/${field}: ${file}`);
      return false;
    });
  }
}

const co11 = manifest.capabilities.find((c) => c.id === 'CO-11');
if (co11) {
  co11.assessment = 'audit_corrected';
  co11.title = 'Mobile pool directory pagination — surface retired';
  co11.runtimeLimit =
    'Retired by removal, not by a code fix: the co-own group-buy pools were pruned on both clients '
    + '(web /co-own/pools* redirect to /co-own; the native pool screens, route types and deep links were '
    + 'deleted). The 50-pool pagination defect no longer has a surface to describe.';
  co11.auditSnapshot = {
    ...co11.auditSnapshot,
    kind: 'Retired surface',
    correction:
      'The audited screen (SyndicatePoolsScreen) was removed with the pools feature, so no pagination '
      + 'repair is applicable. Recorded as corrected-by-removal so the index stops pointing at a deleted file.',
  };
}

fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Removed ${removed.length} stale reference(s):`);
for (const line of removed) console.log(`  - ${line}`);
console.log('CO-11 reclassified: audit_corrected (surface retired).');
