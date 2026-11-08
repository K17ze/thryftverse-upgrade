/**
 * Letter-spacing ledger (registered 2026-11-04, closed by the adoption
 * wave the same day).
 *
 * The census found 273 letterSpacing values in UI chrome — 264 non-zero
 * plus 9 explicit zeros. The shape of that distribution was the
 * diagnosis: a negative cluster at −0.1…−0.5 on blocks that already
 * spread a TypographyV2 role (legacy per-px tracking the published
 * em-curve had superseded), and a positive cluster at 0.8…2.0 on
 * uppercase chrome (the letterspaced-cap pattern the references use —
 * eBay measures +0.050em at 10–12sp).
 *
 * scripts/adopt-letter-spacing.mjs applied the app's own published
 * doctrine — "tracking is one em curve keyed to size, never a per-role
 * px guess", with the one exception it names itself:
 *   • 216 role-block overrides deleted (the role spread already carries
 *     trackingPxForSize(size), the measured curve);
 *   • 38 uppercase role blocks + 2 uppercase non-role positives adopted
 *     LetterSpacing.caps — the only tracking uppercase gets;
 *   • 19 sites stayed numeric: each carries a stated reason in an
 *     adjacent comment or has no role/case signal to match against.
 *
 * This test holds that registered remainder (16 after the 3 zero-forms
 * are folded into the explicit-zero exemption accounting) at a ceiling
 * that may only fall, and defends the caps adoption floor. Explicit
 * zeros remain exempt: they declare default tracking.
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

function scan(): { numeric: string[]; capsConsumers: number } {
  const numeric: string[] = [];
  let capsConsumers = 0;
  for (const root of ['src/components', 'src/screens']) {
    for (const file of walk(root)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/letterSpacing:\s*(-?[\d.]+|LetterSpacing\.caps)/);
        if (!m) continue;
        if (m[1] === 'LetterSpacing.caps') { capsConsumers++; continue; }
        if (m[1] === '0' || m[1] === '0.0') continue; // explicit default
        numeric.push(`${file.replace(/\\/g, '/')}:${i + 1} letterSpacing: ${m[1]}`);
      }
    }
  }
  return { numeric, capsConsumers };
}

describe('letter-spacing: closed to the published tracking system', () => {
  it('the registered numeric remainder may only fall', () => {
    const { numeric } = scan();
    // Drop-only ceiling. Re-based 2026-11-05 (16 → 3 → 1): the auction money
    // components adopted their published roles — AuctionValueLockup now
    // spells its scales in priceHero/priceGrid/numericMeta (the Depop Body5
    // grid grammar the scale documents) and both state badges take the
    // role/caps tracking those roles already carry; dead AuctionPriceBlock
    // was deleted; the ProductCard SOLD/condition badges adopted
    // LetterSpacing.caps (uppercase gets the measured band, nothing else).
    // The 1 remaining site (GroupAvatarMosaic) sits in a file owned by
    // concurrent group-chat work and must be resolved there, not
    // re-registered here.
    expect(
      numeric.length,
      `hand-typed letterSpacing grew past the 2026-11-05 re-based remainder (1): ${numeric.join('; ')}`,
    ).toBeLessThanOrEqual(1);
  });

  it('the caps band keeps its consumers', () => {
    const { capsConsumers } = scan();
    expect(capsConsumers).toBeGreaterThanOrEqual(40); // 38 role-uppercase + 2 adopted 2026-11-04; rises only
  });
});
