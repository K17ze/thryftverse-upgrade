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

const COMPONENT = read('../components/ui/PriceInput.tsx');
const STYLES = read('../components/ui/priceStyles.ts');
const FILTER = read('../components/filters/FilterPriceRange.tsx');
const OFFER = read('../components/offers/MakeOfferPriceSection.tsx');
const BUYOUT = read('../screens/BuyoutScreen.tsx');

// Sell / listing-creation surfaces migrated onto the shared component.
// Each entry is [name, source, expected <PriceInput mount count].
const SELL_SURFACES = [
  ['SellPricingSection', read('../components/sell/SellPricingSection.tsx'), 1],
  ['AuctionFieldsSection', read('../components/sell/AuctionFieldsSection.tsx'), 2],
  ['SellCoOwnFieldsSection', read('../components/sell/SellCoOwnFieldsSection.tsx'), 2],
  ['SellEnhanceSection', read('../components/sell/SellEnhanceSection.tsx'), 1],
  ['EditListingPricingSection', read('../components/listing/EditListingPricingSection.tsx'), 2],
  // The bulk surface was decomposed into components/bulkListing/ — the row
  // and the draft sheet each carry one shared money entry.
  ['BulkBatchRow', read('../components/bulkListing/BulkBatchRow.tsx'), 1],
  ['BulkDraftSheet', read('../components/bulkListing/BulkDraftSheet.tsx'), 1],
  ['AIPoweredListingScreen', read('../screens/AIPoweredListingScreen.tsx'), 1],
  ['CreateAuctionScreen', read('../screens/CreateAuctionScreen.tsx'), 4],
  ['CreateSyndicateScreen', read('../screens/CreateSyndicateScreen.tsx'), 3],
] as const;

// Fields whose raw number persists verbatim into a `*Gbp` wire field —
// the glyph inside the field must name GBP, not the reader's display
// currency (the pre-migration prefix did exactly that and misstated the
// denomination for every non-GBP reader).
const GBP_DENOMINATED = [
  ['SellPricingSection', SELL_SURFACES[0][1]],
  ['SellCoOwnFieldsSection', SELL_SURFACES[2][1]],
  ['SellEnhanceSection', SELL_SURFACES[3][1]],
  ['EditListingPricingSection', SELL_SURFACES[4][1]],
  ['BulkBatchRow', SELL_SURFACES[5][1]],
  ['BulkDraftSheet', SELL_SURFACES[6][1]],
  ['AIPoweredListingScreen', SELL_SURFACES[7][1]],
  ['CreateSyndicateScreen', SELL_SURFACES[9][1]],
] as const;

describe('price grammar — one component, every money entry (VNT-043/044 + DEP-036)', () => {
  it('mounts the shared PriceInput in the filter pair, the offer composer and the buyout form', () => {
    for (const [name, source] of [['FilterPriceRange', FILTER], ['MakeOfferPriceSection', OFFER], ['BuyoutScreen', BUYOUT]] as const) {
      expect(source, name).toMatch(/from '\.\.\/(\.\.\/)?(components\/)?ui\/PriceInput'/);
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
    expect(COMPONENT).toMatch(/useFormattedPrice\(\)/);
    expect(COMPONENT).toMatch(/currencySymbol: displayCurrencySymbol \} = useFormattedPrice/);
    // Re-anchored 2026-12-25: the currency glyphs now carry the financial
    // dynamic-type cap (maxFontSizeMultiplier) between the style and the tag
    // close — the DEP-048 intent is unchanged: the symbol still renders
    // inline from `currencySymbol`, resolved from the reader's currency.
    expect(COMPONENT).toMatch(/styles\.fieldCurrency\}[^>]*>\{currencySymbol\}/);
    expect(COMPONENT).toMatch(/styles\.amountCurrency\}[^>]*>\{currencySymbol\}/);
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
    for (const [name, source] of [['PriceInput', COMPONENT], ['FilterPriceRange', FILTER], ['MakeOfferPriceSection', OFFER], ['BuyoutScreen', BUYOUT], ...SELL_SURFACES.map(([n, s]) => [n, s] as const)] as const) {
      expect(source, name).not.toMatch(/Slider|Stepper|NumberPicker|SeekBar|RangeBar/);
    }
    // Offer entry is text + quick chips (DEP-035 items 4/6/7): the chips remain.
    expect(OFFER).toMatch(/quickOfferChip/);
    expect(OFFER).toMatch(/onQuickOffer/);
  });
});

describe('price grammar — sell / listing-creation surfaces', () => {
  it('routes every migrated money field through the shared PriceInput', () => {
    for (const [name, source, mounts] of SELL_SURFACES) {
      expect(source, name).toMatch(/from '\.\.\/(\.\.\/)?(components\/)?ui\/PriceInput'/);
      expect(source.match(/<PriceInput/g) ?? [], name).toHaveLength(mounts);
    }
  });

  it('names the true denomination inside GBP-persisted fields', () => {
    // `priceGbp`/`originalPriceGbp`/`custodyCoverageGbp`/`appraisalValueGbp`
    // take the raw input — `currencyCode="GBP"` keeps the in-field glyph
    // honest for non-GBP readers (DEP-048).
    for (const [name, source] of GBP_DENOMINATED) {
      expect(source, name).toMatch(/currencyCode="GBP"/);
    }
    // The component honours the override instead of always painting the
    // reader's display symbol.
    expect(COMPONENT).toMatch(/CURRENCIES\[currencyCode\]\.symbol/);
  });

  it('keeps non-money numerics bespoke (documented exceptions)', () => {
    // Percent floor — a % suffix row, not money (DEP-036 covers money only).
    expect(SELL_SURFACES[3][1]).toMatch(/keyboardType="number-pad"[\s\S]*?minOfferPct|minOfferPct[\s\S]*?keyboardType="number-pad"/);
    expect(SELL_SURFACES[4][1]).toMatch(/minOfferPct/);
    // Share count — a count, not money.
    expect(SELL_SURFACES[2][1]).toMatch(/keyboardType="number-pad"/);
    // Weight — kilograms, not money; the only decimal-pad left on the AI
    // listing form is this field.
    expect(SELL_SURFACES[7][1]).toMatch(/weightKg[\s\S]*?keyboardType="decimal-pad"|keyboardType="decimal-pad"[\s\S]*?weightKg/);
    // Syndicate total units — a count preset row, not money.
    expect(SELL_SURFACES[9][1]).toMatch(/totalUnitsInput[\s\S]*?keyboardType="number-pad"|keyboardType="number-pad"[\s\S]*?totalUnitsInput/);
  });
});
