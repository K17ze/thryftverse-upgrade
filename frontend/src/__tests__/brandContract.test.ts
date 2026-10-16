import { describe, expect, it } from 'vitest';

// The gate itself is scripts/brand-consistency.mjs so that `npm run check:brand` and this test read
// the same rules. The types for it live in scripts/brand-consistency.d.mts.
const loadPolicy = async () => import('../../scripts/brand-consistency.mjs');

describe('brand contract — the product presents one name to a person', () => {
  it('has no non-canonical spelling of the product name in app source', async () => {
    const { scanBrandConsistency } = await loadPolicy();
    const result = scanBrandConsistency();
    expect(result.violations).toEqual([]);
  });

  it('keeps the all-caps lockup confined to the declared exception sites', async () => {
    const { scanBrandConsistency, LOCKUP_EXCEPTIONS } = await loadPolicy();
    const result = scanBrandConsistency();
    // Nothing outside the allow-list renders the lockup.
    expect(result.unallowedLockup).toEqual([]);
    // And an allow-listed exception that has disappeared is a defect too: the list must describe the
    // code as it is, not as it was when the exception was written.
    expect(result.staleExceptions).toEqual([]);
    const declared = LOCKUP_EXCEPTIONS.map((e) => e.file).sort();
    const observed = result.lockupSites.map(([file]) => file).sort();
    expect(observed).toEqual(declared);
  });

  it('declares the display form to the operating system and the identifier form to the toolchain', async () => {
    const { scanBrandConsistency, DISPLAY, IDENTIFIER } = await loadPolicy();
    const result = scanBrandConsistency();
    expect(result.configFindings).toEqual([]);

    const fs = await import('node:fs');
    const config = JSON.parse(fs.readFileSync('app.json', 'utf8')).expo;
    expect(config.name).toBe(DISPLAY);
    expect(config.slug).toBe(IDENTIFIER);
    expect(config.scheme).toBe(IDENTIFIER);
    expect(config.android.package).toBe(`com.${IDENTIFIER}.app`);
    expect(config.ios.bundleIdentifier).toBe(`com.${IDENTIFIER}.app`);
  });

  it('spells the name the same way in the header and in the copy catalogues', async () => {
    const { scanBrandConsistency, DISPLAY } = await loadPolicy();
    const result = scanBrandConsistency();
    // The count of accepted display-form occurrences is reported by the gate; a copy catalogue that
    // used the identifier form as a name would already have failed rule C above.
    expect(result.acceptedCounts[DISPLAY]).toBeGreaterThan(0);
  });
});
