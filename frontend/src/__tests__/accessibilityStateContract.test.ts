/**
 * Regression contract for the screen-reader audit's state/semantics findings.
 *
 * A radio is only announced when its state travels through `checked`; `selected`
 * is tab semantics and leaves the selection silent. The reverse defect — a
 * `button` carrying `checked` — is equally silent, so a toggle must name itself
 * `switch`. These are static checks for the same reason the audit was static:
 * the failure is a prop mismatch, not a rendering path.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MAX_FONT_SCALE } from '../theme/typography.v2';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const BROWSE_SORT = read('../components/browse/BrowseSortMenu.tsx');
const FILTER_ROW = read('../components/filters/FilterOptionRow.tsx');
const CATEGORY_DETAIL = read('../screens/CategoryDetailScreen.tsx');
const MY_BIDS = read('../screens/MyBidsScreen.tsx');
const HEALTH_PILLS = read('../components/settings/SettingsHealthPills.tsx');
const SETTINGS_ROW = read('../components/settings/SettingsRow.tsx');

describe('radio state — checked, never selected', () => {
  it('BrowseSortMenu announces the active sort radio through checked', () => {
    expect(BROWSE_SORT).toMatch(/accessibilityRole="radio"/);
    expect(BROWSE_SORT).toMatch(/accessibilityState=\{\{\s*checked:\s*isActive\s*\}\}/);
    expect(BROWSE_SORT).not.toMatch(/accessibilityState=\{\{\s*selected:/);
  });

  it('FilterOptionRow uses checked for both radio and checkbox roles', () => {
    expect(FILTER_ROW).toMatch(/accessibilityState=\{\{\s*checked:\s*selected\s*\}\}/);
    expect(FILTER_ROW).not.toMatch(/role\s*===\s*'radio'\s*\?\s*\{\s*selected\s*\}/);
  });

  it('CategoryDetailScreen sort options are radios with checked state', () => {
    expect(CATEGORY_DETAIL).toMatch(/accessibilityRole="radio"/);
    expect(CATEGORY_DETAIL).toMatch(/accessibilityState=\{\{\s*checked:\s*isActive\s*\}\}/);
    expect(CATEGORY_DETAIL).not.toMatch(/accessibilityState=\{\{\s*selected:\s*isActive\s*\}\}/);
  });
});

describe('toggle state — role and state agree', () => {
  it('MyBids ending-soonest toggle is a switch with checked state', () => {
    expect(MY_BIDS).toMatch(/accessibilityRole="switch"/);
    expect(MY_BIDS).toMatch(/accessibilityState=\{\{\s*checked:\s*endingSoonest\s*\}\}/);
    expect(MY_BIDS).not.toMatch(
      /accessibilityRole="button"\s*\n\s*accessibilityLabel=\{endingSoonest \?/,
    );
  });
});

describe('truthful health pill state', () => {
  it('SettingsHealthPills gates the biometric pill on hardware availability', () => {
    expect(HEALTH_PILLS).toMatch(/useBiometricGate/);
    expect(HEALTH_PILLS).toMatch(/biometricEnabled\s*&&\s*isBiometricAvailable/);
  });
});

describe('dynamic-type ceiling', () => {
  it('reuses the item-detail content cap (2) rather than inventing a value', () => {
    expect(MAX_FONT_SCALE.content).toBe(2);
    for (const src of [BROWSE_SORT, FILTER_ROW, CATEGORY_DETAIL, MY_BIDS, HEALTH_PILLS, SETTINGS_ROW]) {
      expect(src).toMatch(/maxFontSizeMultiplier=\{MAX_FONT_SCALE\.content\}/);
    }
  });

  it('SettingsRow grows with large text instead of fixing its height', () => {
    // The settings row declares Control.row (48) as its floor — the named
    // row box the references publish (ui_ebaybutton_height 48dp class);
    // the earlier hand-typed 56 was one of the 24 undecided literals the
    // 2026-11-05 control-height adoption closed. minHeight, never height:
    // the row must still grow with dynamic type.
    expect(SETTINGS_ROW).toMatch(/minHeight:\s*Control\.row/);
    expect(SETTINGS_ROW).not.toMatch(/^\s*height:\s*56/m);
  });
});
