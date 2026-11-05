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

function scan(): { undecided: string[]; topBarConsumers: number; primaryCtaConsumers: number } {
  const undecided: string[] = [];
  let topBarConsumers = 0;
  let primaryCtaConsumers = 0;
  for (const root of ['src/components', 'src/screens']) {
    for (const file of walk(root)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/minHeight:\s*(\d+)(?![\d.])/);
        if (m && (m[1] === '52' || m[1] === '56')) {
          undecided.push(`${file.replace(/\\/g, '/')}:${i + 1} minHeight: ${m[1]}`);
        }
        if (/minHeight:\s*Control\.topBar/.test(lines[i])) topBarConsumers++;
        if (/minHeight:\s*DockConstants\.primaryButtonHeight/.test(lines[i])) primaryCtaConsumers++;
      }
    }
  }
  return { undecided, topBarConsumers, primaryCtaConsumers };
}

describe('control heights: adopted rungs have consumers, the rest is a drop-only ledger', () => {
  it('the topBar and primary-CTA adoptions stand', () => {
    const { topBarConsumers, primaryCtaConsumers } = scan();
    expect(topBarConsumers).toBeGreaterThanOrEqual(6); // six bars adopted 2026-11-04; rises only
    expect(primaryCtaConsumers).toBeGreaterThanOrEqual(10); // ten CTAs adopted; rises only
  });

  it('undecided 52/56 heights are registered and may only shrink', () => {
    const { undecided } = scan();
    // Measured 2026-11-04 after scripts/adopt-control-heights.mjs (24 remaining
    // rows/inputs/secondary controls). Growing this list is a design decision,
    // not a slip: name a rung whose role text covers the call site first.
    expect(
      undecided.length,
      `hand-typed 52/56 min-heights grew past the 2026-11-04 registration of 24: ${undecided.join('; ')}`,
    ).toBeLessThanOrEqual(24);
  });
});
