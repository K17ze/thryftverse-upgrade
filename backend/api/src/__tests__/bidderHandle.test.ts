// Canonical bidder-handle mask grammar — the single source of truth that
// replaced lib/bidderMask.ts (which exported a SECOND `maskBidderHandle` with
// a divergent grammar: 'unknown' for empty, `a**` for short names, and a
// silent viewer passthrough). Two same-named exports meant a future caller
// importing the wrong one either un-masked the viewer's own handle or masked
// it when the UI expects "You". This suite locks the one grammar.
//
// Grammar (documented in lib/bidderHandle.ts):
//   empty / null / blank  →  'u***'    the mask is always a mask — never the
//                                      raw user id
//   1–2 characters        →  `a***`    short handles reveal ONLY the first
//                                      character — `x***y` on a 2-char handle
//                                      would BE the whole handle
//   3+ characters         →  `a***y`   the eBay shape
//   viewer variant        →  own handle passthrough ('You' when blank),
//                            everyone else falls through to the canonical mask
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { maskBidderHandle, maskBidderHandleForViewer } from '../lib/bidderHandle.js';

// ── Canonical wire grammar (maskBidderHandle) ──────────────────────────────

test('3+ character handles mask eBay-style: first + *** + last', () => {
  assert.equal(maskBidderHandle('marie_fullery'), 'm***y');
  assert.equal(maskBidderHandle('collector_92'), 'c***2');
  assert.equal(maskBidderHandle('alice'), 'a***e');
});

test('missing handles degrade to u*** — never the raw id, never a passthrough', () => {
  assert.equal(maskBidderHandle(null), 'u***');
  assert.equal(maskBidderHandle(undefined), 'u***');
  assert.equal(maskBidderHandle(''), 'u***');
  assert.equal(maskBidderHandle('   '), 'u***');
});

test('short handles reveal only the first character', () => {
  // 1 char: there is no tail to reveal — the mask still holds the shape.
  assert.equal(maskBidderHandle('a'), 'a***');
  // 2 chars: the old wire grammar emitted `a***b`, which IS the whole
  // handle — a leak. Short names never get the tail character.
  assert.equal(maskBidderHandle('ab'), 'a***');
});

test('masking is idempotent for already-masked handles', () => {
  // A row that somehow already carries a mask must not be mangled into a
  // different-looking length that reveals the original.
  const once = maskBidderHandle('bidder_name');
  assert.equal(maskBidderHandle(once), 'b***e');
});

test('whitespace is trimmed before masking', () => {
  assert.equal(maskBidderHandle('  marie  '), 'm***e');
});

// ── Viewer variant (maskBidderHandleForViewer) ─────────────────────────────

test('the viewer sees their own handle so the app can say "You"', () => {
  assert.equal(maskBidderHandleForViewer('marie_fullery', true), 'marie_fullery');
  assert.equal(maskBidderHandleForViewer('  marie  ', true), 'marie');
  assert.equal(maskBidderHandleForViewer(null, true), 'You');
  assert.equal(maskBidderHandleForViewer('   ', true), 'You');
});

test('every other viewer falls through to the canonical wire mask', () => {
  // One grammar, not two: the non-viewer path is literally the wire
  // function, so the auction detail ledger and the live bid wire can never
  // drift apart on the same bidder handle again.
  assert.equal(maskBidderHandleForViewer('marie_fullery', false), 'm***y');
  assert.equal(maskBidderHandleForViewer(null, false), 'u***');
  assert.equal(maskBidderHandleForViewer('ab', false), 'a***');
  assert.equal(maskBidderHandleForViewer('bidder_name', false), maskBidderHandle('bidder_name'));
});

test('the viewer variant never masks the viewer\'s own short handle', () => {
  // The regression this consolidation exists to prevent: importing the
  // wire-only grammar for an entitled read silently masks "You" rows.
  assert.equal(maskBidderHandleForViewer('ab', true), 'ab');
  assert.equal(maskBidderHandleForViewer('a', true), 'a');
});

// ── Consolidation locks ────────────────────────────────────────────────────

test('grammar lock: the second mask module is gone and nothing imports it', () => {
  const srcRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const removedModule = path.join(srcRoot, 'lib', 'bidderMask.ts');
  assert.ok(
    !fs.existsSync(removedModule),
    'lib/bidderMask.ts is back — the duplicate mask primitive must not return',
  );

  // No source file may re-introduce the old import path (the canonical module
  // is lib/bidderHandle.ts and exports both grammar variants).
  const offenders: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(ts|tsx|mts|cts)$/.test(entry.name)) {
        const source = fs.readFileSync(full, 'utf8');
        if (/from\s+['"][^'']*bidderMask(\.js)?['"]/.test(source)) {
          offenders.push(path.relative(srcRoot, full));
        }
      }
    }
  };
  walk(srcRoot);
  assert.deepEqual(offenders, [], 'a source file still imports the deleted lib/bidderMask module');
});

test('grammar lock: the canonical module exports exactly the two grammar variants', () => {
  const moduleSource = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'bidderHandle.ts'),
    'utf8',
  );
  const exports = [...moduleSource.matchAll(/export function (\w+)/g)].map((m) => m[1]);
  assert.deepEqual(
    exports.sort(),
    ['maskBidderHandle', 'maskBidderHandleForViewer'],
    'the canonical mask module gained a third export — one grammar per behavior class, documented inline',
  );
});