/**
 * State copy is rendered by a shared surface, or it is on the register.
 *
 * The reference applications treat an empty/error state as a named surface, not
 * as copy typed at the use site. The fresh 4 Nov pass (`.flagship/rea-20261104/`)
 * read the declarations: eBay ships a shared `RetryableErrorScreen` plus
 * `ErrorHandlingStrategy$ShowRetryMessage` and per-feature empty-state types
 * (`TransactionsEmptyStateCard`, `CollectibleFolderEmptyStates`,
 * `ParallelsEmptyView`) — harvested from the engine's paged `list_classes`
 * partial observations in `probes/ebay-*.json` (86,109 unique names; the class
 * search itself trips the duplicate-inventory guard, so this is a bounded
 * sample, recorded at `.flagship/rea-20261104/CROSS-REFERENCE-20261104.md`
 * item 1). Pinterest declares `PinterestEmptyStateLayout`/`EmptyView`/
 * `ErrorView` and a `PlaceholderSurface` family across its full 67,852-class
 * inventory (ev_02ec2e990fe0efbcac77bdba239728cc75df58ccdb161d5ead0877a4ac275c67).
 *
 * This tree already answers that pattern: `FlagshipState` (+ the
 * cooldown-guarded `RetryState`, + `ErrorFallback`) carries 61 consumer files,
 * `AppEmptyState` is reached through the `EmptyState.tsx` adapter from 67 more,
 * and `CoOwnStateCanvas` wraps the co-own domain. Wave-37 measured the residue
 * (.flagship/rea-20261104/empty-state-inventory.json → the detection below):
 * 25 files carried empty-state phrasing outside the primitives; 11 of them pass
 * that copy to a shared surface as title/subtitle props (the registry's own
 * sanctioned pattern), 12 were code comments or table-cell labels, and exactly
 * one — `PublicProfileConnectionsSheet` — hand-rolled a full state surface. It
 * now renders `FlagshipState` for both its retry and empty blocks (copy and
 * glyphs preserved through explicit props; surface geometry and the retry action
 * are the shared ones — one documented deviation, logged in the checkpoint).
 *
 * What is checked: every file that renders empty-state phrasing without using a
 * shared surface must appear on the register below, with its reason. The match
 * set must equal the register exactly — a new un-registered file fails, and a
 * register entry whose file has been migrated also fails, so the register
 * shrinks with the code and may not grow without a stated reason.
 *
 * What this test does not claim: it reads source text with comments stripped. A
 * match is a rendered string literal, not an observed UI; a shared-surface
 * exemption means the file routes copy through one of the primitives, which the
 * primitives' own suites police. Nothing here is verified on a device; there is
 * no device in this environment.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['__tests__', '__mocks__', 'coverage', '__screenshots__'].includes(entry.name)) walk(full, acc);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry.name)) continue;
    acc.push(full);
  }
  return acc;
};

// Rendering one of these (or importing the adapter) is compliance: the copy the
// file passes to a shared surface is resolved by the state-copy registry, which
// is the pattern the surfaces themselves document.
const SHARED_SURFACES = [
  'FlagshipState', 'RetryState', 'AppEmptyState', 'EmptyState',
  'CoOwnStateCanvas', 'SellerAuctionEmptyState', 'ErrorFallback',
];

// The surfaces define the vocabulary; their own files are the definition, not a
// call site restating it.
const DEFINITION_FILES = new Set([
  'components/flagship/FlagshipState.tsx',
  'components/flagship/stateCopyRegistry.ts', 'components/RetryState.tsx',
  'components/EmptyState.tsx', 'components/primitives/AppEmptyState.tsx',
  'components/coown/CoOwnStateCanvas.tsx', 'components/auction/SellerAuctionEmptyState.tsx',
  'components/ErrorFallback.tsx', 'components/primitives/index.ts',
]);

const PHRASE = /['"`]([^'"`]{0,80}(no results|nothing (here|yet)|no items|is empty|no listings|nothing found|no matches|no posts|no orders|no bids|no conversations|no notifications|not found|no saved|no recent|no active|no follow|no search|no followers|no following)[^'"`]{0,80})['"`]/gi;

// Comments are code narration, not copy a user reads. Block comments are
// removed wholesale; a line comment only when `//` starts at line head or after
// punctuation/whitespace, so strings carrying `//` (URLs) survive.
const stripComments = (src: string): string => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[\s{};([=+*/,<>{:])\/\/[^\n]*/g, '$1');

interface RegisterEntry {
  file: string;
  reason: string;
}

// Measured 2026-11-04 (wave-37) after the PublicProfileConnectionsSheet
// migration; every entry is a row- or strip-level label, a domain advisory,
// or a documented bespoke surface — not an area FlagshipState would render.
// Wave-38 closed the two entries that were genuinely state surfaces wearing
// plain rows (TrayExpandedContent, ProductPicker): FlagshipState gained a
// `compact` density (the references' section-scaled grammar — Pinterest
// `EmptyStateSectionView`, eBay `EmptySectionCardKt`), both files now render
// through it, and this register fell from 7 to 5 — which is the whole point
// of the ratchet.
// CoOwnConciergeCTA was registered as a documented bespoke surface. Its reason
// headers ("No recent trades", "Trading halted", "Not eligible in your region")
// now resolve through the shared state-copy catalogue and the market namespace,
// so the file no longer renders inline state copy and its entry is removed.
// The two that remained are cells inside an auction results table, which is a row
// grammar, not an area to occupy. Both are now removed. SellerAuctionRow compared against a
// "No bids" literal in the row and spelled its own price qualifier beside the amount.
// ResultRow authored five words of its own — Won, Lost, Cancelled, No bids, and Sold for
// everything else — which reported a lot that failed its reserve, and a lot whose payment window
// expired, as completed sales. Both now resolve through the shared auction vocabulary, which names
// the standing a lot is at and the words for it. The register is empty: every surface that shows
// an empty state shows it through a shared surface or a row that has no state copy of its own.
const REGISTER: RegisterEntry[] = [];

const detect = (): string[] => {
  const found: string[] = [];
  for (const full of walk(SRC)) {
    const rel = path.relative(SRC, full).replace(/\\/g, '/');
    if (DEFINITION_FILES.has(rel)) continue;
    const src = stripComments(readFileSync(full, 'utf8'));
    // Only files that actually render Text can render state copy.
    if (!/<Text[\s/>]/.test(src)) continue;
    const usesShared = SHARED_SURFACES.some((c) => new RegExp('<' + c + '[\\s/>]|from [\'"][^\']*' + c).test(src));
    if (usesShared) continue;
    if (PHRASE.test(src)) found.push(rel);
    PHRASE.lastIndex = 0;
  }
  return found;
};

describe('emptyStateSurfaceContract — state copy renders through a shared surface or the register', () => {
  const detected = detect();
  const registered = new Set(REGISTER.map((r) => r.file));

  it('every file rendering empty-state copy inline is on the register', () => {
    const unregistered = detected.filter((f) => !registered.has(f));
    expect(
      unregistered,
      `New empty-state copy rendered outside a shared surface (${unregistered.length}). Render FlagshipState/AppEmptyState/RetryState, or add the file to the register with its reason — the register records decisions, it is not a parking lot.`,
    ).toEqual([]);
  });

  it('the register shrinks with the code — a migrated entry fails until removed', () => {
    const detectedSet = new Set(detected);
    const stale = REGISTER.filter((r) => !detectedSet.has(r.file)).map((r) => r.file);
    expect(
      stale,
      `Register entries no longer render inline empty-state copy (${stale.join(', ')}). Delete them from the register — a ratchet keeps only live debt.`,
    ).toEqual([]);
  });

  it('each register entry still states a reason', () => {
    for (const entry of REGISTER) {
      expect(entry.reason.length, `${entry.file} has no reason on the register`).toBeGreaterThan(30);
    }
  });
});
