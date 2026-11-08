/**
 * A skeleton declares the final geometry — not an approximation of it.
 *
 * The 2026-11-01 references converge on this (VNT-022/VNT-039: Vinted's
 * skeleton cells derive from the same layout parameters as the live cells,
 * density variants included; EBAY-010: placeholder lists reserve the real
 * row geometry). The reason is not decoration: a skeleton that reserves a
 * different box reflows the screen the moment data lands, and on a checkout
 * that reflow happens under the user's thumb.
 *
 * Wave-34 (2026-11-04, item 11) found exactly that in the app's own most
 * commercially-important surface: the checkout item card draws a 96×120
 * media box (the published AspectRatio.marketplace ratio at card width)
 * while its skeleton reserved a 72×72 square — despite CheckoutSkeleton's
 * header promising "no layout shift" (AGENTS.md §14). Both sides now name
 * `CommerceLayout.checkoutItemMedia*`, so the pair cannot drift again.
 *
 * The remaining skeleton files carry measured hand-typed dimensions and are
 * held at a ceiling that only falls: each one needs a real pairing with its
 * live surface (which rung the row reserves, which text lines it stands in
 * for) before it can be named — guessing a skeleton's counterpart is how
 * the next drift starts.
 *
 * UX-polish pass (P1-2, 2026-11): the shimmer grammar converged on the
 * shared directional sweep (`flagship/skeleton/shimmerSweep.tsx`) while the
 * geometry contract stayed untouched — every skeleton added in that pass
 * (BalanceHistory ledger, InventoryManagement list, BundleBag rows,
 * ResolutionCentre tickets, ProfileLooksGrid tiles, CoOwn issuance/recurring
 * cards) names the same rungs its live surface declares (Control.row,
 * TypographyV2 line heights, Space/ButtonGeometry boxes), so no ceiling
 * movement was needed.
 */
import { readFileSync, readdirSync, type Dirent } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { CommerceLayout, AspectRatio } from '../theme/designTokens';

const SRC = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'components');

const readComponent = (rel: string): string => readFileSync(path.join(SRC, rel), 'utf8');

describe('the checkout skeleton reserves the checkout card', () => {
  it('the published media box is the marketplace ratio at card width', () => {
    expect(
      CommerceLayout.checkoutItemMediaWidth / CommerceLayout.checkoutItemMediaHeight,
    ).toBeCloseTo(AspectRatio.marketplace, 10);
  });

  it('card and skeleton name the same geometry token', () => {
    const live = readComponent('checkout/CheckoutItemSummary.tsx');
    const skeleton = readComponent('checkout/CheckoutSkeleton.tsx');
    for (const [name, source] of [['CheckoutItemSummary', live], ['CheckoutSkeleton', skeleton]] as const) {
      expect(source, `${name} must reference checkoutItemMediaWidth`).toContain('CommerceLayout.checkoutItemMediaWidth');
      expect(source, `${name} must reference checkoutItemMediaHeight`).toContain('CommerceLayout.checkoutItemMediaHeight');
    }
    // The approximate square is gone and cannot come back silently.
    expect(skeleton).not.toMatch(/skeletonImage:\s*\{[^}]*width:\s*\d/);
  });
});

describe('other reserved geometries are on a drop-only ceiling', () => {
  /**
   * Measured 2026-11-04 (wave-34 item 11): hand-typed ≥2-digit dimensions
   * across skeleton components. Each removal must come from pairing the
   * skeleton with its live surface and naming the rung that pair shares —
   * the checkout pair above is the template.
   * Retightened 33 → 27 the same day: the product-detail pair (avatar →
   * AvatarSize.md, row floor → Control.row) and the checkout pair (line
   * heights → the text roles, row/icon/C-button → the components' exported
   * pair constants) removed six hand-typed dimensions.
   * Retightened 27 → 21 in the same pass: the auction composition pair —
   * grid/featured heights are now derived the way AuctionGridCard computes
   * them (width / AspectRatio.portrait + role line-heights), the attention
   * strip mirrors its live Control.row band, and the header/segment/rail
   * placeholders take the market header's and rail's own rungs.
   */
  const CEILING = 21;

  it('hand-typed skeleton dimensions never exceed the measured baseline', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true }) as Dirent[]) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { walk(full); continue; }
        if (/\.tsx$/.test(entry.name) && /Skeleton/.test(entry.name)) files.push(full);
      }
    };
    walk(SRC);
    let measured = 0;
    const perFile: string[] = [];
    for (const file of files) {
      const source = stripComments(readFileSync(file, 'utf8'));
      const matches = [...source.matchAll(/(?:width|height):\s*\d{2,}(?![\d.])/g)];
      measured += matches.length;
      if (matches.length > 0) perFile.push(`${path.basename(file)}=${matches.length}`);
    }
    expect(
      measured,
      `skeleton files hand-type ${measured} dimensions (${perFile.join(', ')}); ceiling ${CEILING}, fall only by naming each pair's shared rung`,
    ).toBeLessThanOrEqual(CEILING);
  });
});

const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
