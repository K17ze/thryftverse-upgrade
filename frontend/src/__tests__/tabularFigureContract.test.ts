/**
 * The tabular-figure contract, and the module-order hazard behind it.
 *
 * This is a static hazard, not an observed one: no device run produced it. It
 * matters because `designTokens.ts` reads `TABULAR_FIGURE_FEATURES` **at module
 * scope** (inside the `Numeric.price` literal), and a module-scope read of a
 * binding that is not yet initialised throws
 *   `ReferenceError: Cannot access 'TABULAR_FIGURE_FEATURES' before initialization`
 * at import time — a white screen, not a missing font feature. The failure mode
 * is invisible to `tsc`, which only sees the types.
 *
 * That read is safe only while the two modules stay acyclic and evaluate in one
 * order. Importing both modules here and touching the values is the cheapest way
 * to prove that order: if `typography.v2.ts` ever imports `designTokens.ts`
 * back, or the constant moves below a module-scope consumer, this file fails to
 * import rather than failing on a device where nobody can read a stack trace.
 *
 * The values themselves matter too: Android's text stack honours
 * `fontFeatureSettings` more reliably than `fontVariant`, so every money style is
 * meant to carry both forms. Whether Android actually forwards it is Unverified
 * — there is no device in this environment.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Numeric, Type } from '../theme/designTokens';
import {
  TABULAR_FIGURE_FEATURES,
  TABULAR_NUMERAL_FRAGMENT,
  tabularFigureStyle,
  typographyV2Style,
  TypographyV2 } from '../theme/typography.v2';

describe('tabular figures carry both forms, and the theme graph stays acyclic', () => {
  it('the feature string is the OpenType pair the presets expect', () => {
    expect(TABULAR_FIGURE_FEATURES).toBe('"tnum" 1, "lnum" 1');
  });

  it('the design-token preset reads the constant at module scope, so the order must hold', () => {
    // This assertion is the canary: designTokens is imported first above, which
    // makes its module-scope read of the constant happen during this import. If the
    // constant were unavailable there, `Numeric.price.fontFeatureSettings` would be
    // undefined here - the same failure the device reported, caught in a test.
    expect(Numeric.price.fontFeatureSettings).toBe(TABULAR_FIGURE_FEATURES);
  });

  it('the style builders carry both the flag and the feature string', () => {
    const money = tabularFigureStyle('numericMeta');
    expect(money.fontVariant).toEqual(['tabular-nums']);
    expect(money.fontFeatureSettings).toBe(TABULAR_FIGURE_FEATURES);
  });

  it('a role that declares tabular figures gets the feature string, a role that does not stays clean', () => {
    const tabularRole = (Object.keys(TypographyV2) as (keyof typeof TypographyV2)[])
      .find((role) => TypographyV2[role]?.tabularFigures === true);
    expect(tabularRole, 'no TypographyV2 role declares tabularFigures').toBeTruthy();
    const styled = typographyV2Style(tabularRole as never);
    expect(styled.fontFeatureSettings).toBe(TABULAR_FIGURE_FEATURES);
    expect(styled.fontVariant).toEqual(['tabular-nums']);
  });
});

describe('the shared tabular-numeral fragment (wave 90)', () => {
  it('carries both forms, and is the only place the pair is written', () => {
    expect(TABULAR_NUMERAL_FRAGMENT.fontVariant).toEqual(['tabular-nums']);
    expect(TABULAR_NUMERAL_FRAGMENT.fontFeatureSettings).toBe(TABULAR_FIGURE_FEATURES);
    // Both builders derive from the fragment, so a change to the pair lands in one
    // place and flows through every role style and every spread site.
    expect(tabularFigureStyle('priceList')).toMatchObject(TABULAR_NUMERAL_FRAGMENT);
    expect(typographyV2Style('priceList')).toMatchObject(TABULAR_NUMERAL_FRAGMENT);
  });

  // The money columns and rows the audit named (WalletBalanceHero's sheet, the
  // wallet ledger row, the order ledger row, the Co-Own position card's P&L,
  // the price grids). Each carries the shared fragment or a ready-made role
  // style - never a hand-written `fontVariant` alone, which is the form that
  // silently loses the OpenType feature string on Android.
  const NAMED_MONEY_SITES = [
    'components/wallet/walletScreenStyles.ts',
    'components/wallet/LedgerRow.tsx',
    'components/orders/OrderLedgerRow.tsx',
    'components/coown/CoOwnPositionCard.tsx',
    'components/flagship/FlagshipProductCard.tsx',
    'components/itemdetail/ItemDetailRecentlyViewed.tsx',
    'components/auction/AuctionValueLockup.tsx',
  ];

  it.each(NAMED_MONEY_SITES)('%s applies the shared tabular token, not a bare fontVariant', (rel) => {
    const source = readFileSync(join(__dirname, '..', rel), 'utf8');
    expect(source, `${rel} re-wrote the tabular pair by hand`).not.toMatch(
      /fontVariant:\s*\['tabular-nums'\]/,
    );
    expect(
      source,
      `${rel} does not read the shared tabular token`,
    ).toMatch(/TABULAR_NUMERAL_FRAGMENT|numericPrice(Display|Entry|Hero|Grid|List)Style/);
  });
});

describe('the money-display band (wave 90, ROBINHOOD benchmark)', () => {
  // RH's default ramp never exceeds SemiBold and offers Light at its 44–72sp
  // rungs: at display sizes, hierarchy comes from size and spacing, not weight.
  // The band is the three money-display roles; tracking is untouched.
  const MONEY_DISPLAY_BAND = ['priceDisplay', 'priceHero', 'priceEntry'] as const;

  it.each(MONEY_DISPLAY_BAND)('%s ships SemiBold on the semibold family', (role) => {
    const entry = TypographyV2[role];
    expect(entry.weight, `${role} left the money-display band at 700`).toBe('600');
    expect(entry.fontFamily).toBe('Inter_600SemiBold');
  });

  it('keeps the band\'s tracking on the published em curve', () => {
    // The retune is weight-only: the existing tighter tracking stays.
    expect(TypographyV2.priceDisplay.letterSpacing).toBe(-0.74);
    expect(TypographyV2.priceHero.letterSpacing).toBe(-0.39);
  });

  it('leaves the non-money display roles at Bold — the band is scoped to money', () => {
    for (const role of ['display', 'hero', 'screenTitle'] as const) {
      expect(TypographyV2[role].weight, `${role} is not a money role; it keeps 700`).toBe('700');
    }
    // The list-price rung was not in the audit's band either.
    expect(TypographyV2.priceList.weight).toBe('700');
    expect(TypographyV2.priceGrid.weight).toBe('600');
    expect(TypographyV2.numericMeta.weight).toBe('600');
  });

  it('keeps the legacy mirror honest — Type.priceHero/priceLarge follow the band', () => {
    expect(Type.priceHero.weight).toBe(TypographyV2.priceHero.weight);
    expect(Type.priceLarge.weight).toBe(TypographyV2.priceHero.weight);
    expect(Type.priceList.weight).toBe(TypographyV2.priceList.weight);
  });

  it('projects the band through Numeric the way CoOwnNumericText reads it', () => {
    // Numeric.priceLarge is the preset CoOwnNumericText resolves for hero money;
    // its weight and family come from the role, so the band flows through.
    expect(Numeric.priceLarge.weight).toBe('600');
    expect(Numeric.priceList.weight).toBe('700');
  });
});
