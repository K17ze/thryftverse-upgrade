/**
 * F2 — SellScreen section-layer contracts.
 *
 * The screen is now a thin orchestrator over `src/components/sell/Sell*Section`
 * components, so most contracts are asserted two ways:
 *   1. source contracts — file reads prove wiring (order, caps, error props)
 *   2. render contracts — sections are mounted through the RN mock surface to
 *      prove props land on controls (maxLength, collapsed error badge, ...)
 *
 * Pure logic (`firstErrorSection`) is unit-tested directly.
 */
import React from 'react';
import fs from 'fs';
import path from 'path';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import TestRenderer, {act} from 'react-test-renderer';
import {TextInput} from 'react-native';
import {
  firstErrorSection,
  resolveMissingFieldScrollTarget,
  SELL_ERROR_FIELD_SECTION,
  type SellSectionKey,
} from '../components/sell/sellSectionTargets';
import { Space } from '../theme/designTokens';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const themeColors = {
  primary: '#0A84FF',
  accent: '#0A84FF',
  onAccent: '#FFFFFF',
  text: {primary: '#111', secondary: '#666', tertiary: '#999', onSurface: '#111'},
  surface: {raised: '#FFF', base: '#FAFAFA'},
  surfaceHigh: '#F4F4F4',
  surfaceHigher: '#ECECEC',
  surfaceHighest: '#E0E0E0',
  border: {subtle: '#DDD', strong: '#BBB'},
  error: '#D00',
  success: '#0A0',
  warning: '#FA0',
  overlay: 'rgba(0,0,0,0.5)',
  white: '#FFF',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: themeColors,
    isDark: false,
    colorScheme: 'light',
  }),
}));

/** Resolve `ns.key` against the real en.json so copy assertions see real strings. */
const en = require('../i18n/locales/en.json');
function lookupNs(ns: string, key: string): unknown {
  let node: any = en[ns];
  for (const part of key.split('.')) {
    if (node == null) return undefined;
    node = node[part];
  }
  return node;
}
function interpolate(value: unknown, params?: Record<string, unknown>): string {
  const raw = typeof value === 'string' ? value : '';
  return raw.replace(/\{\{(\w+)\}\}/g, (_m, k) => String(params?.[k] ?? `{{${k}}}`));
}

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: (ns: string) => ({
    t: (key: string, params?: Record<string, unknown>) => {
      const value = lookupNs(ns, key);
      return value === undefined ? key : interpolate(value, params);
    },
    i18n: {language: 'en'},
  }),
}));

vi.mock('../i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../i18n')>();
  return {
    ...actual,
    // Deterministic locale: the flat-table lookup is exercised through the
    // real EN_TRANSLATIONS so copy assertions still see real strings.
    getI18nLocale: () => 'en',
  };
});

// AnimatedPressable → useMotionConfig → useReducedMotion needs the
// AccessibilityPreferences provider; stub the leaf hook instead.
vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
}));

// SellEnhanceSection's original-price field is the shared PriceInput,
// which resolves its in-field currency glyph through useFormattedPrice →
// useCurrencyContext. These section mounts run without the currency
// provider, so stub the hook at its boundary.
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    currencySymbol: '$',
    currencyCode: 'USD',
    formatFromFiat: (amount: number) => `$${amount}`,
    formatFromIze: (amount: number) => `$${amount}`,
  }),
}));

// AppSwitch animates via reanimated's useDerivedValue (not in the shared
// reanimated mock); the switch's behaviour is outside these contracts.
vi.mock('../components/primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/primitives')>();
  return {
    ...actual,
    AppSwitch: (props: Record<string, unknown>) =>
      React.createElement('AppSwitch', props),
  };
});

vi.mock('../services/listingTemplatesApi', () => ({
  listListingTemplates: vi.fn(() => Promise.resolve([])),
  createListingTemplate: vi.fn(),
  deleteListingTemplate: vi.fn(),
  applyListingTemplate: vi.fn(() => Promise.resolve({})),
}));
import {SellEnhanceSection} from '../components/sell/SellEnhanceSection';
import {SellTitleSection} from '../components/sell/SellTitleSection';
import {SellDescriptionSection} from '../components/sell/SellDescriptionSection';
import {SellTemplatesSection} from '../components/sell/SellTemplatesSection';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SELL_DIR = path.resolve(__dirname, '../components/sell');
const SCREEN_PATH = path.resolve(__dirname, '../screens/SellScreen.tsx');
const screenSource = fs.readFileSync(SCREEN_PATH, 'utf8');
function readSell(rel: string): string {
  return fs.readFileSync(path.join(SELL_DIR, rel), 'utf8');
}

function render(node: React.ReactElement) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(node);
  });
  return renderer;
}

function allText(tree: TestRenderer.ReactTestRenderer): string {
  const texts: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    for (const child of node.children) {
      if (typeof child === 'string') texts.push(child);
    }
  }
  return texts.join(' ');
}

// ---------------------------------------------------------------------------
// 1. firstErrorSection — deterministic error → section mapping (F1 contract)
// ---------------------------------------------------------------------------

describe('firstErrorSection (F2 scroll-to-error mapping)', () => {
  it('maps every errors-record key F1 emits to its owning section', () => {
    // Keys are the slots `buildPublishErrors` + the form's own writes use.
    const cases: Array<[string, SellSectionKey]> = [
      ['photos', 'media'],
      ['title', 'title'],
      ['description', 'description'],
      ['category', 'details'],
      ['subcategory', 'details'],
      ['brand', 'details'],
      ['size', 'details'],
      ['condition', 'price'],
      ['price', 'price'],
      ['startingBid', 'price'],
      ['shareCount', 'price'],
      ['sharePrice', 'price'],
      ['shippingMethod', 'shipping'],
      ['shippingPayer', 'shipping'],
      ['minOfferPct', 'enhance'],
      ['authPhotos', 'auth'],
    ];
    for (const [field, expected] of cases) {
      expect(firstErrorSection({[field]: 'x'}), field).toBe(expected);
    }
  });

  it('covers every key the publish pipeline can write', () => {
    for (const key of [
      'title',
      'category',
      'size',
      'condition',
      'photos',
      'description',
      'price',
      'shareCount',
      'sharePrice',
      'authPhotos',
      'startingBid',
      'minOfferPct',
    ]) {
      expect(SELL_ERROR_FIELD_SECTION[key], key).toBeDefined();
    }
  });

  it('returns null for a clean or all-cleared error bag', () => {
    expect(firstErrorSection({})).toBeNull();
    expect(firstErrorSection({title: '', price: ''})).toBeNull();
  });

  it('prioritises media over later fields (first in render order)', () => {
    expect(
      firstErrorSection({title: 'x', photos: 'x', price: 'x'}),
    ).toBe('media');
  });

  it('enhance errors land on the collapsed-by-default Enhance section', () => {
    expect(firstErrorSection({minOfferPct: 'x'})).toBe('enhance');
  });
});

describe('resolveMissingFieldScrollTarget (banner jump behavior)', () => {
  it('uses the first missing field owner and subtracts the section lead-in', () => {
    const sectionY: Partial<Record<SellSectionKey, number>> = {
      title: 120,
      details: 248,
      price: 512,
    };
    expect(resolveMissingFieldScrollTarget(['category', 'price'], sectionY, Space.lg, false))
      .toEqual({ y: 248 - Space.lg, animated: true });
  });

  it('keeps the same target but disables animation when reduced motion is enabled', () => {
    expect(resolveMissingFieldScrollTarget(['images'], { media: 8 }, Space.lg, true))
      .toEqual({ y: 0, animated: false });
  });

  it('does not request a jump when nothing is missing or the owner has not measured yet', () => {
    expect(resolveMissingFieldScrollTarget([], { title: 100 }, Space.lg, false)).toBeNull();
    expect(resolveMissingFieldScrollTarget(['shippingMethod'], {}, Space.lg, false)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 2. Source contracts — screen orchestration
// ---------------------------------------------------------------------------

describe('SellScreen source contracts', () => {
  it('renders templates strictly BELOW the media section', () => {
    const media = screenSource.indexOf('<SellMediaSection');
    const templates = screenSource.indexOf('<SellTemplatesSection');
    const title = screenSource.indexOf('<SellTitleSection');
    expect(media).toBeGreaterThan(-1);
    expect(templates).toBeGreaterThan(media);
    expect(title).toBeGreaterThan(templates);
    // ListingTemplates never renders directly in the scroll body top area.
    expect(screenSource.indexOf('<ListingTemplates')).toBe(-1);
  });

  it('scrolls to the first invalid section on publish failure', () => {
    expect(screenSource).toContain('firstErrorSection');
    expect(screenSource).toContain('trackSectionY');
    expect(screenSource).toMatch(/scrollTo\(/);
  });

  it('keeps the ListingPublishFooter contract (readiness from F1 publishDisabled)', () => {
    expect(screenSource).toContain('<ListingPublishFooter');
    expect(screenSource).toContain('publishDisabled={publishDisabled}');
    expect(screenSource).toContain('onPublish={handlePublish}');
    // No divergent local validity check duplicated beside the footer.
    expect(screenSource).not.toMatch(/const\s+publishReady\s*=\s*evaluatePublishReady/);
  });

  it('routes auth photos through the shared picker path (not listing-library append)', () => {
    expect(screenSource).toContain('handlePickAuthPhoto');
    expect(screenSource).toContain('onAddPhoto={handlePickAuthPhoto}');
    // The handler must use the same shared pick→convert→validate pipeline as
    // listing media (convertPickerAsset + validateMediaAssets against the
    // server-driven spec) but write to `authPhotos` — never the listing
    // library handler (which appends listing photos).
    const start = screenSource.indexOf('const handlePickAuthPhoto');
    const end = screenSource.indexOf('useCallback', start + 40);
    const fn = screenSource.slice(start, end > start ? end : start + 4000);
    expect(fn).toContain('launchImageLibraryAsync');
    expect(fn).toContain('convertPickerAsset');
    expect(fn).toContain('validateMediaAssets');
    expect(fn).not.toContain('handlePickFromLibrary');
    expect(screenSource.slice(start, start + 6000)).toContain('authPhotos');
  });

  it('section components are the rendered unit (god-screen is gone)', () => {
    // The orchestrator passes values/callbacks — it never mounts the leaf
    // components the sections own.
    expect(screenSource).not.toContain('<SustainabilityTags');
    expect(screenSource).not.toContain('<ListingModeSelector');
    expect(screenSource).not.toContain('<TagInputWithSuggestions');
    for (const section of [
      'SellMediaSection',
      'SellTemplatesSection',
      'SellAssistSection',
      'SellTitleSection',
      'SellDescriptionSection',
      'SellDetailsSection',
      'SellPricingSection',
      'SellShippingSection',
      'SellEnhanceSection',
      'SellCoOwnAuthSection',
      'SellPublishMetaSection',
    ]) {
      expect(screenSource, section).toContain(`<${section}`);
    }
  });

  it('no verified-icon misuse on non-verified rows', () => {
    for (const f of fs.readdirSync(SELL_DIR).filter((n) => n.endsWith('.tsx'))) {
      expect(readSell(f), f).not.toContain('name="verified"');
    }
    expect(screenSource).not.toContain('name="verified"');
  });
});

// ---------------------------------------------------------------------------
// 3. Source contracts — section internals
// ---------------------------------------------------------------------------

describe('sell section source contracts', () => {
  it('title field capped at 80 chars', () => {
    const src = readSell('SellTitleSection.tsx');
    expect(src).toContain('SELL_TITLE_MAX = 80');
    expect(src).toContain('maxLength={SELL_TITLE_MAX}');
  });

  it('description field capped at 600 chars', () => {
    const src = readSell('SellDescriptionSection.tsx');
    expect(src).toContain('SELL_DESCRIPTION_MAX = 600');
    expect(src).toContain('maxLength={SELL_DESCRIPTION_MAX}');
  });

  it('selling-format selector lives beside price inside SellPricingSection', () => {
    const src = readSell('SellPricingSection.tsx');
    expect(src).toContain('ListingModeSelector');
    expect(screenSource.indexOf('<SellPricingSection')).toBeGreaterThan(-1);
    // And no second mode selector elsewhere in the orchestrator body.
    expect(screenSource).not.toContain('<ListingModeSelector');
  });

  it('SustainabilityTags rendered inside the Enhance section, wired to form values', () => {
    const src = readSell('SellEnhanceSection.tsx');
    expect(src).toContain('<SustainabilityTags');
    expect(src).toContain('sustainabilityTags');
    expect(src).toContain('error');
    expect(screenSource).toContain('error={enhanceError}');
  });

  it('SmartSellCard is deleted and unreferenced', () => {
    expect(fs.existsSync(path.join(SELL_DIR, 'SmartSellCard.tsx'))).toBe(false);
    for (const f of fs.readdirSync(SELL_DIR).filter((n) => n.endsWith('.tsx'))) {
      expect(readSell(f), f).not.toContain('SmartSellCard');
    }
    expect(screenSource).not.toContain('SmartSellCard');
  });
});

// ---------------------------------------------------------------------------
// 4. Render contracts — section behaviour under the mock surface
// ---------------------------------------------------------------------------

describe('SellTitleSection', () => {
  it('applies maxLength 80 and a character counter', () => {
    const tree = render(
      <SellTitleSection
        title="Vintage"
        onChangeTitle={() => {}}
        onImmediateChange={() => {}}
        error={undefined}
      />,
    );
    const inputs = tree.root
      .findAllByType(TextInput)
      .filter((n) => n.props.maxLength === 80);
    expect(inputs.length).toBeGreaterThan(0);
    expect(allText(tree)).toContain('7/80');
  });
});

describe('SellDescriptionSection', () => {
  it('applies maxLength 600 and a character counter', () => {
    const description =
      'Great vintage condition overall, barely worn and always stored folded.';
    const tree = render(
      <SellDescriptionSection
        description={description}
        onChangeDescription={() => {}}
        onImmediateChange={() => {}}
        error={undefined}
      />,
    );
    const inputs = tree.root
      .findAllByType(TextInput)
      .filter((n) => n.props.maxLength === 600);
    expect(inputs.length).toBeGreaterThan(0);
    expect(allText(tree)).toContain(`${description.length}/600`);
  });
});

describe('SellEnhanceSection', () => {
  const baseProps = {
    expanded: false,
    onToggle: () => {},
    listingMode: 'sell_now' as const,
    tags: [] as string[],
    tagInput: '',
    onTagInputChange: () => {},
    onTagSubmit: () => {},
    onRemoveTag: () => {},
    tagSuggestions: [],
    tagSuggestionsVisible: false,
    onSuggestionsVisibleChange: () => {},
    onSuggestionsClear: () => {},
    onSuggestionPick: () => {},
    sustainabilityTags: [] as string[],
    onSustainabilityTagsChange: () => {},
    materialComposition: '',
    onMaterialCompositionChange: () => {},
    weightKg: '',
    onWeightKgChange: () => {},
    originalPrice: '',
    onOriginalPriceChange: () => {},
    acceptsOffers: false,
    onAcceptsOffersChange: () => {},
    minOfferPct: '',
    onMinOfferPctChange: () => {},
    currencySymbol: '$',
    hasValidPrice: false,
    numericPrice: 0,
    hasDiscount: false,
    discountPercent: 0,
  };

  it('shows enhanceError on the collapsed header so hidden errors surface', () => {
    const tree = render(
      <SellEnhanceSection {...baseProps} error="Floor must be 0–100" />,
    );
    const text = allText(tree);
    expect(text).toContain('Floor must be 0–100');
    // Collapsed: sustainability label not mounted until expanded.
    expect(text).not.toContain('Sustainability');
  });

  it('expanded section mounts SustainabilityTags (wired to form values)', () => {
    const tree = render(
      <SellEnhanceSection {...baseProps} expanded={true} error={null} />,
    );
    const text = allText(tree);
    expect(text).toContain('Sustainability');
    expect(text).not.toContain('0–100');
  });
});

describe('SellTemplatesSection', () => {
  it('renders collapsed by default (templates are a secondary feature)', () => {
    const tree = render(
      <SellTemplatesSection
        fields={{
          description: '',
          tags: [],
          sustainabilityTags: [],
          price: '',
          originalPrice: '',
          shippingMethod: '',
          shippingPayer: '',
        }}
        onApply={() => {}}
        expanded={false}
        onToggle={() => {}}
      />,
    );
    const text = allText(tree);
    expect(text).toContain('Listing templates');
    // Collapsed: only the disclosure row — no inner ListingTemplates inputs.
    expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
  });
});

beforeEach(() => {
  vi.clearAllMocks();
});
