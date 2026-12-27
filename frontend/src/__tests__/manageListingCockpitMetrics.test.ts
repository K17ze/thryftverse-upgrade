import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

/**
 * Round 22 — the manage screen's cockpit performance readout.
 *
 * Views and units sold are owner-only backend facts (GET /listings/:id
 * computes them from the real interactions/orders rows for the seller's
 * own read alone). The screen states them in the Buyer activity section
 * with the section's own absence grammar: a null (not carried) reads
 * '—', never a fabricated zero. A prior build fabricated view counts and
 * was corrected — these rows must stay wired to the backend's fields.
 *
 * Source contracts — the family dialect for screens (see
 * sellerListingVerbs.test.ts).
 */

const SRC = (rel: string) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

const LOCALES_WITH_MANAGE_BLOCK = ['en', 'ja', 'zh', 'ko', 'ru', 'tr', 'pt', 'ar', 'hi', 'id'];

describe('the cockpit states views and units sold from the backend fields', () => {
  const manage = SRC('screens/ManageListingScreen.tsx');

  it('reads the owner-only engagement facts, never fabricating them', () => {
    expect(manage).toContain('engagement?.viewCount');
    expect(manage).toContain('engagement?.unitsSold');
    // The null-tolerant read: a missing field stays null, it never becomes 0.
    expect(manage).toContain('const viewCount = engagement?.viewCount ?? null;');
    expect(manage).toContain('const unitsSold = engagement?.unitsSold ?? null;');
  });

  it('renders both metric rows with the section absence grammar', () => {
    expect(manage).toContain("tl('manage.views')");
    expect(manage).toContain("tl('manage.unitsSold')");
    // '—' when the backend did not carry the fact — the same grammar
    // time-on-market uses for an unknown value.
    expect(manage).toContain("viewCount != null ? String(viewCount) : '—'");
    expect(manage).toContain("unitsSold != null ? String(unitsSold) : '—'");
  });

  it('no longer claims views are unavailable — the stale comment is gone', () => {
    expect(manage).not.toContain('Views intentionally omitted');
    expect(manage).not.toContain('There is no `views`');
  });
});

describe('the wire contracts carry the cockpit facts', () => {
  it('listingsApi engagement summary declares them nullable-optional', () => {
    const api = SRC('services/listingsApi.ts');
    expect(api).toContain('viewCount?: number | null;');
    expect(api).toContain('unitsSold?: number | null;');
  });

  it('the listing detail contract declares them nullable-optional', () => {
    const contract = SRC('platform/product/listingDetailContract.ts');
    expect(contract).toContain('viewCount?: number | null;');
    expect(contract).toContain('unitsSold?: number | null;');
  });
});

describe('every locale with the manage block carries the two keys', () => {
  for (const locale of LOCALES_WITH_MANAGE_BLOCK) {
    it(`${locale}.json manage.views + manage.unitsSold exist`, () => {
      const catalogue = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, '..', 'i18n', 'locales', `${locale}.json`), 'utf8'),
      ) as Record<string, Record<string, Record<string, string>>>;
      // The manage block lives under the `listing` namespace — the same one
      // the screen reads through useAppTranslation('listing').
      const manage = catalogue.listing?.manage;
      expect(manage, locale + ' manage block').toBeTruthy();
      expect(typeof manage.views, locale + ' views').toBe('string');
      expect((manage.views ?? '').trim().length, locale + ' views non-empty').toBeGreaterThan(0);
      expect(typeof manage.unitsSold, locale + ' unitsSold').toBe('string');
      expect((manage.unitsSold ?? '').trim().length, locale + ' unitsSold non-empty').toBeGreaterThan(0);
    });
  }
});
