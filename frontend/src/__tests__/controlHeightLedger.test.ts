/**
 * Control-height ledger (wave-34, 2026-11-04).
 *
 * The published control grammar is Control (row 48 / hit 44 / chrome 36 /
 * chromeCompact 32 / explainerRow 54 / topBar 56 — topBar from VNT-022,
 * Vinted's nav_height and actionBarSize 56dp) plus the dock's published
 * primaryButtonHeight 52. The clean half of the hand-typed 52/56 heights
 * adopted it (16 sites: six full-width chrome bars, ten primary CTAs).
 *
 * What remains is honestly undecided per-surface grammar: list rows that
 * want to read taller than 48, text inputs, and secondary row actions.
 * Collapsing those onto rungs would either change their measured height
 * or pick a rung whose role-text does not name them. This ledger holds
 * the remaining count at the value measured on 2026-11-04 and only lets
 * it fall; each future removal must name a rung whose documented role
 * covers the call site.
 *
 * Heights other than 52/56 are out of scope here: content min-heights
 * (media boxes, canvases, skeletons) are per-component layout decisions,
 * not control rungs.
 *
 * Wave 72 (2026-11-21): src/creator is now inside this ledger. It never was before, which is how 90
 * control-shaped numeric geometries - 58 of them a number that already equals a published rung, plus a
 * cluster of 14 buttons declaring height 50, a value no rung carries - accumulated in the editing half of
 * the app without anything noticing (.flagship/ops/wave71CreatorControlGrammar.cjs,
 * .flagship/metrics/creator-control-grammar-wave71.json). All 58 on-rung cases were routed to their rung,
 * the 50 cluster went to ButtonGeometry.lg - whose radius and label those buttons already matched - and the
 * three 52-typed rows went to Control.row. The count that was 24 in components/screens is now 0 there and 1
 * in creator: `tools/MediaBrowser/mediaBrowserStyles.ts:70 albumRow` at 56, which is not a control height
 * at all but a media row carrying a 48x48 thumbnail, i.e. the surface Design.md publishes as
 * `flat-data-row-height: 52-64px depending on media and metadata`. It stays, and it is named here rather
 * than counted as a slip.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.tsx') || (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'))) yield full;
  }
}

function scan(): { undecided: string[]; topBarConsumers: number; primaryCtaConsumers: number; buttonLgConsumers: number } {
  const undecided: string[] = [];
  let topBarConsumers = 0;
  let primaryCtaConsumers = 0;
  let buttonLgConsumers = 0;
  for (const root of ['src/components', 'src/screens', 'src/creator']) {
    for (const file of walk(root)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/minHeight:\s*(\d+)(?![\d.])/);
        if (m && (m[1] === '52' || m[1] === '56')) {
          undecided.push(`${file.replace(/\\/g, '/')}:${i + 1} minHeight: ${m[1]}`);
        }
        if (/minHeight:\s*Control\.topBar/.test(lines[i])) topBarConsumers++;
        if (/minHeight:\s*DockConstants\.primaryButtonHeight/.test(lines[i])) primaryCtaConsumers++;
        if (/ButtonGeometry\.lg\.minHeight/.test(lines[i])) buttonLgConsumers++;
      }
    }
  }
  return { undecided, topBarConsumers, primaryCtaConsumers, buttonLgConsumers };
}

describe('control heights: adopted rungs have consumers, the rest is a drop-only ledger', () => {
  it('the topBar, primary-CTA and labelled-action adoptions stand', () => {
    const { topBarConsumers, primaryCtaConsumers, buttonLgConsumers } = scan();
    expect(topBarConsumers).toBeGreaterThanOrEqual(6); // six bars adopted 2026-11-04; rises only
    expect(primaryCtaConsumers).toBeGreaterThanOrEqual(10); // ten CTAs adopted; rises only
    // 30 call sites read ButtonGeometry.lg on 2026-11-21, when the creator department's 50-typed and
    // 48-typed labelled actions were routed onto it. Rises only.
    expect(buttonLgConsumers).toBeGreaterThanOrEqual(30);
  });

  it('undecided 52/56 heights are registered and may only shrink', () => {
    const { undecided } = scan();
    // Measured 2026-11-04 after scripts/adopt-control-heights.mjs (24 remaining
    // rows/inputs/secondary controls). Re-baselined 2026-11-21 with src/creator in scope:
    // components/screens are at 0, and the one remaining entry is
    // `tools/MediaBrowser/mediaBrowserStyles.ts:70 albumRow` at 56 - a media row carrying a 48x48
    // thumbnail, i.e. the surface Design.md publishes as flat-data-row-height 52-64px, not a control rung.
    // Growing this list is a design decision,
    // not a slip: name a rung whose role text covers the call site first.
    expect(
      undecided.length,
      `hand-typed 52/56 min-heights grew past the 2026-11-21 registration of 1: ${undecided.join('; ')}`,
    ).toBeLessThanOrEqual(1);
  });
});
