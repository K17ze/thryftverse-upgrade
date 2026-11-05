import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Shared price component contract (wave-34 item 6).
 *
 * Evidence (active 2026-11-01 wave): Vinted routes every price entry —
 * filter entry, price suggestion, pricing details — through one
 * `VintedPriceInputView` (VNT-043/044, candidate row 6); Depop's offer entry
 * is text entry with chips, never a slider (DEP-036), and its price field
 * carries the currency symbol inside the field at all times (DEP-048).
 *
 * The contract pins: one component with multiple mounted consumers, the
 * currency glyph inside the field, a declared (not composed) entry box,
 * tabular figures on money inputs, and the absence of any slider/stepper
 * in the mounted money-entry surfaces.
 */

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const COMPONENT = read('../components/price/PriceInput.tsx');
const STYLES = read('../components/price/priceStyles.ts');
const FILTER = read('../components/filters/FilterPriceRange.tsx');
const OFFER = read('../components/offers/MakeOfferPriceSection.tsx');
const BUYOUT = read('../screens/BuyoutScreen.tsx');

describe('price grammar — one component, every money entry (VNT-043/044 + DEP-036)', () => {
  it('mounts the shared PriceInput in the filter pair, the offer composer and the buyout form', () => {
    for (const [name, source] of [['FilterPriceRange', FILTER], ['MakeOfferPriceSection', OFFER], ['BuyoutScreen', BUYOUT]] as const) {
      expect(source, name).toMatch(/from '\.\.\/(\.\.\/)?(components\/)?price\/PriceInput'/);
      expect(source, name).toMatch(/<PriceInput/);
    }
    // No surface keeps its own copy of the field any more (style-key form —
    // a comment naming the retired style does not re-mount it).
    expect(FILTER).not.toMatch(/priceInputShell|priceCurrencyPrefix/);
    expect(OFFER).not.toMatch(/styles\.priceInputContainer|styles\.priceInput\b/);
    expect(read('../components/filters/filterStyles.ts')).not.toMatch(/priceInputShell: \{/);
    expect(read('../components/filters/filterStyles.ts')).not.toMatch(/height: Space\.xxl - Space\.xs/);
    expect(BUYOUT.match(/<TextInput/g) ?? []).toHaveLength(2); // the two unit-count fields only; both money fields are PriceInput
  });

  it('carries the currency symbol inside the field, resolved from the reader\'s currency', () => {
    // DEP-048 `showCurrencySymbolAlways`; the buyout form previously hard-coded
    // "GBP £" in a label — pin that this class of defect cannot return.
    expect(COMPONENT).toMatch(/const \{ currencySymbol \} = useFormattedPrice\(\)/);
    expect(COMPONENT).toMatch(/styles\.fieldCurrency\}>\{currencySymbol\}/);
    expect(COMPONENT).toMatch(/styles\.amountCurrency\}>\{currencySymbol\}/);
    // The misstated label itself is gone; a comment may name the old defect,
    // the markup may not repeat it.
    expect(BUYOUT).not.toMatch(/>\s*Offer price \(GBP/);
    expect(BUYOUT).not.toMatch(/Offer price in pounds/);
  });

  it('declares the entry box instead of composing it from two rungs', () => {
    const shell = STYLES.match(/fieldShell: \{[^}]*\}/)?.[0] ?? '';
    expect(shell).toBeTruthy();
    expect(shell).toMatch(/height: Control\.hit/);
    expect(shell).not.toMatch(/:\s*\d/);
  });

  it('money inputs draw tabular figures in both variants', () => {
    expect(STYLES).toMatch(/fieldInput: \{[\s\S]*?fontVariant: \['tabular-nums'\]/);
    expect(STYLES).toMatch(/amountInput: \{[\s\S]*?fontVariant: \['tabular-nums'\]/);
  });

  it('no money-entry surface reaches for a slider or stepper (DEP-036)', () => {
    for (const [name, source] of [['PriceInput', COMPONENT], ['FilterPriceRange', FILTER], ['MakeOfferPriceSection', OFFER], ['BuyoutScreen', BUYOUT]] as const) {
      expect(source, name).not.toMatch(/Slider|Stepper|NumberPicker|SeekBar|RangeBar/);
    }
    // Offer entry is text + quick chips (DEP-035 items 4/6/7): the chips remain.
    expect(OFFER).toMatch(/quickOfferChip/);
    expect(OFFER).toMatch(/onQuickOffer/);
  });
});
