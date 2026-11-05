/**
 * The shop mosaic's bottom clearance is a layout contract, not a bare number.
 *
 * eBay's storefront river insets its list 48dp (`ebayPadding6x`, decoded from
 * `userpresence_impl_river_content` in com.ebay.mobile 6.277.0.3) so the last row
 * clears the app's own bottom chrome. Ours floats a tab bar over the content
 * (`ChromeGeometry.tabBar`) plus the device safe-area, so the same rule needs 120dp
 * here. That number used to be two inline literals in this component — the kind of
 * value that silently drifts when the tab bar changes and no test notices.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const listSource = readFileSync(
  path.join(SRC, 'components', 'userprofile', 'UserProfileList.tsx'),
  'utf8',
);

describe('profile shop grid bottom inset', () => {
  it('declares the inset once, with the reference reasoning', () => {
    expect(listSource).toContain('const SHOP_GRID_BOTTOM_INSET = 120;');
    // The citation is what makes this a decision rather than a magic number.
    expect(listSource).toContain('ebayPadding6x');
    expect(listSource).toContain('userpresence_impl_river_content');
    expect(listSource).toContain('ChromeGeometry.tabBar');
  });

  it('uses the constant in both list implementations and nowhere as a literal', () => {
    const uses = listSource.match(/paddingBottom: SHOP_GRID_BOTTOM_INSET/g) ?? [];
    // Native FlashList + web ScrollView path both carry the inset.
    expect(uses.length).toBe(2);
    expect(listSource).not.toContain('paddingBottom: 120');
  });
});
