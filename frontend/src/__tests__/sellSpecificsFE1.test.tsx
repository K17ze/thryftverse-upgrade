/**
 * FE1 — Sell-form item specifics + progress banner + guidance wiring.
 *
 * GAP #1 (item specifics), #5 (scheduled listings), #7 (progress banner),
 * #9 (auto-relist), #10 (photoTips dead keys). Contracts asserted three
 * ways, mirroring the F2 suite:
 *   1. unit tests — draft round-trip, publish-error mapping, schedule options
 *   2. source contracts — screen mounts, pipeline params, persist deps
 *   3. render contracts — sections mounted through the RN mock surface
 */
import React from 'react';
import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native';
import {
  buildSellDraftPatch,
  readSellDraft,
  type SellDraftFieldValues,
} from '../hooks/sell/listingDraftModel';
import { buildPublishErrors } from '../hooks/sell/listingValidation';
import {
  firstErrorSection,
  SELL_ERROR_FIELD_SECTION,
  SELL_SECTION_ORDER,
} from '../components/sell/sellSectionTargets';
import {
  resolveCategoryAttributeSchema,
  type ListingAttributes,
} from '../services/categoryAttributes';
import { buildScheduleOptions, SELL_SCHEDULE_MAX_DAYS_AHEAD } from '../components/sell/SellPublishMetaSection';
import {
  formatSpecificLabel,
  formatSpecificValue,
} from '../components/sell/SellItemSpecificsSection';
import type { ListingMediaDraftItem } from '../utils/mediaUploadAsset';
import type { ListingMode } from '../constants/listingModes';

// ---------------------------------------------------------------------------
// Mocks (same surface as sellScreenF2)
// ---------------------------------------------------------------------------

const themeColors = {
  primary: '#0A84FF',
  accent: '#0A84FF',
  onAccent: '#FFFFFF',
  text: { primary: '#111', secondary: '#666', tertiary: '#999', onSurface: '#111' },
  surface: { raised: '#FFF', base: '#FAFAFA' },
  surfaceHigh: '#F4F4F4',
  surfaceHigher: '#ECECEC',
  surfaceHighest: '#E0E0E0',
  border: { subtle: '#DDD', strong: '#BBB' },
  error: '#D00',
  success: '#0A0',
  warning: '#FA0',
  overlay: 'rgba(0,0,0,0.5)',
  white: '#FFF',
  textPrimary: '#111',
  textSecondary: '#666',
  textMuted: '#999',
  successText: '#0A0',
  warningText: '#FA0',
  dangerText: '#D00',
  brand: '#0A84FF',
  input: '#F4F4F4',
  borderSubtle: '#DDD',
  surfaceElevated: '#FFF',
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
    i18n: { language: 'en' },
  }),
}));

vi.mock('../i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../i18n')>();
  return {
    ...actual,
    getI18nLocale: () => 'en',
  };
});

vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
}));

vi.mock('../components/primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/primitives')>();
  return {
    ...actual,
    AppSwitch: (props: Record<string, unknown>) =>
      React.createElement('AppSwitch', props),
  };
});

// ListingMediaStudio pulls reanimated worklets (UploadProgressRing's
// useAnimatedProps) outside the shared mock surface — the photoTips
// contract is the hint row, not the studio internals.
vi.mock('../components/listing/ListingMediaStudio', () => ({
  ListingMediaStudio: () => null,
}));
import { SellItemSpecificsSection } from '../components/sell/SellItemSpecificsSection';
import { SellProgressBanner } from '../components/sell/SellProgressBanner';
import { SellMediaSection } from '../components/sell/SellMediaSection';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SELL_DIR = path.resolve(__dirname, '../components/sell');
const SCREEN_PATH = path.resolve(__dirname, '../screens/SellScreen.tsx');
const screenSource = fs.readFileSync(SCREEN_PATH, 'utf8');
const HOOKS_DIR = path.resolve(__dirname, '../hooks/sell');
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

type DraftValues = SellDraftFieldValues & { mediaDraftItems: ListingMediaDraftItem[] };
const makeValues = (overrides: Partial<DraftValues> = {}): DraftValues => ({
  title: '',
  desc: '',
  price: '',
  originalPrice: '',
  minOfferPct: '',
  acceptsOffers: true,
  brand: '',
  size: '',
  condition: '',
  category: '',
  subcategory: '',
  tags: [],
  sustainabilityTags: [],
  listingMode: 'sell_now' as ListingMode,
  shippingMethod: null,
  shippingPayer: null,
  shippingCostText: '',
  startingBid: '',
  reservePrice: '',
  auctionDurationHours: 48,
  coOwnEnabled: false,
  shareCountInput: '',
  sharePriceInput: '',
  offeringWindowHours: 48,
  authPhotos: [],
  attributes: {},
  scheduledAt: '',
  // Delivery & returns contract: null = the seller stated nothing, which is a
  // real published state rather than a missing fixture value.
  dispatchDays: null,
  deliveryEstimate: null,
  localPickup: false,
  returnPolicy: null,
  mediaDraftItems: [],
  ...overrides,
});

const publishErrorBase = {
  missingRequired: [] as never[],
  listingMode: 'sell_now' as ListingMode,
  trimmedDescription: 'a long enough description',
  numericPrice: 10,
  shareCountInput: '',
  sharePriceInput: '',
  authPhotosLength: 0,
  startingBid: '',
};

// ---------------------------------------------------------------------------
// 1. Draft grammar — attributes / scheduledAt round-trip
//    (autoRelist left this grammar honestly: the composer's toggle was
//    removed because the relist engine has no terminal-unsold trigger —
//    a legacy persisted `autoRelist` key is ignored, never restored.)
// ---------------------------------------------------------------------------

describe('draft grammar — FE1 fields round-trip', () => {
  it('persists + restores attributes and scheduledAt', () => {
    const values = makeValues({
      attributes: { boxIncluded: true, colour: 'tan', year: 1998 },
      scheduledAt: '2030-01-15T10:00:00.000Z',
    });
    const patch = buildSellDraftPatch(values);
    expect(patch.attributes).toEqual({ boxIncluded: true, colour: 'tan', year: 1998 });
    expect(patch.scheduledAt).toBe('2030-01-15T10:00:00.000Z');

    const { fields } = readSellDraft(patch);
    expect(fields.attributes).toEqual({ boxIncluded: true, colour: 'tan', year: 1998 });
    expect(fields.scheduledAt).toBe('2030-01-15T10:00:00.000Z');
  });

  it('ignores a legacy autoRelist key instead of restoring a removed toggle', () => {
    const { fields } = readSellDraft({ autoRelist: true });
    expect((fields as Record<string, unknown>).autoRelist).toBeUndefined();
  });

  it('restores the explicit "empty" values — present keys clear, not default', () => {
    const { fields } = readSellDraft({ attributes: {}, scheduledAt: '' });
    expect(fields.attributes).toEqual({});
    expect(fields.scheduledAt).toBe('');
  });

  it('rejects a corrupt attributes map rather than smuggling a bad shape', () => {
    const { fields } = readSellDraft({
      attributes: { ok: 'yes', bad: ['not', 'scalar'] },
    });
    expect(fields.attributes).toBeUndefined();
    const { fields: fields2 } = readSellDraft({ attributes: 'a string' });
    expect(fields2.attributes).toBeUndefined();
  });

  it('absent keys stay absent (sparse drafts never clobber)', () => {
    const { fields } = readSellDraft({ title: 'x' });
    expect(fields.attributes).toBeUndefined();
    expect(fields.scheduledAt).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 2. buildPublishErrors — attribute registry validation
// ---------------------------------------------------------------------------

describe('buildPublishErrors — item specifics validation', () => {
  const SHOES_SCHEMA_CATEGORY = { category: 'women', subcategory: 'women-shoes' };

  it('flags missing required specifics with their names', () => {
    const errors = buildPublishErrors({
      ...publishErrorBase,
      ...SHOES_SCHEMA_CATEGORY,
      attributes: {},
    });
    expect(errors.attributes).toMatch(/boxIncluded/);
  });

  it('flags an incomplete required set even when other specifics are filled', () => {
    const errors = buildPublishErrors({
      ...publishErrorBase,
      ...SHOES_SCHEMA_CATEGORY,
      attributes: { colour: 'tan' },
    });
    expect(errors.attributes).toBeTruthy();
  });

  it('passes when required specifics are authored', () => {
    const errors = buildPublishErrors({
      ...publishErrorBase,
      ...SHOES_SCHEMA_CATEGORY,
      attributes: { boxIncluded: true, colour: 'tan' },
    });
    expect(errors.attributes).toBeUndefined();
  });

  it('maps a disallowed condition to the condition slot, not specifics', () => {
    const errors = buildPublishErrors({
      ...publishErrorBase,
      category: 'electronics',
      subcategory: 'elec-phones',
      condition: 'New with tags',
      attributes: { functionalCondition: 'fully-functional' },
    });
    expect(errors.condition).toBeTruthy();
    expect(errors.attributes).toBeUndefined();
  });

  it('flags undeclared keys and constraint violations', () => {
    const errors = buildPublishErrors({
      ...publishErrorBase,
      ...SHOES_SCHEMA_CATEGORY,
      attributes: { boxIncluded: true, notARealAttr: 'x' },
    });
    expect(errors.attributes).toBeTruthy();

    const badValue = buildPublishErrors({
      ...publishErrorBase,
      ...SHOES_SCHEMA_CATEGORY,
      attributes: { boxIncluded: 'yes' as unknown as boolean },
    });
    expect(badValue.attributes).toBeTruthy();
  });

  it('skips validation entirely when attributes is undefined (legacy surfaces)', () => {
    const errors = buildPublishErrors({
      ...publishErrorBase,
      ...SHOES_SCHEMA_CATEGORY,
    });
    expect(errors.attributes).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 3. Scroll target — attributes → specifics section
// ---------------------------------------------------------------------------

describe('scroll target — specifics section', () => {
  it('maps the attributes error to the specifics section', () => {
    expect(SELL_ERROR_FIELD_SECTION.attributes).toBe('specifics');
    expect(firstErrorSection({ attributes: 'x' })).toBe('specifics');
  });

  it('orders specifics between details and price (eBay grammar)', () => {
    const di = SELL_SECTION_ORDER.indexOf('details');
    const si = SELL_SECTION_ORDER.indexOf('specifics');
    const pi = SELL_SECTION_ORDER.indexOf('price');
    expect(si).toBeGreaterThan(di);
    expect(si).toBeLessThan(pi);
  });

  it('details still wins over specifics when both fail (render order)', () => {
    expect(firstErrorSection({ attributes: 'x', category: 'x' })).toBe('details');
  });
});

// ---------------------------------------------------------------------------
// 4. Schedule options — ≤21d cap, no native picker
// ---------------------------------------------------------------------------

describe('buildScheduleOptions — scheduled-listing grammar (GAP #5)', () => {
  const labels = { immediately: 'Immediately', tonight: 'Tonight, 8 pm', tomorrow: 'Tomorrow, 10 am' };

  it('leads with Immediately (clears the schedule) and stays inside the 21-day cap', () => {
    const options = buildScheduleOptions(labels, 'en');
    expect(options[0]).toEqual({ label: 'Immediately', iso: '' });
    const cap = Date.now() + SELL_SCHEDULE_MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000;
    for (const opt of options.slice(1)) {
      const t = Date.parse(opt.iso);
      expect(t).toBeGreaterThan(Date.now() - 1000);
      expect(t).toBeLessThanOrEqual(cap); // the cap applies to the instant
    }
    // Immediately + tonight(maybe) + tomorrow + days 2..21 → at most 23 rows.
    expect(options.length).toBeLessThanOrEqual(23);
    expect(options.length).toBeGreaterThanOrEqual(21);
  });

  it('labels are unique so the sheet can map selection → instant', () => {
    const options = buildScheduleOptions(labels, 'en');
    const set = new Set(options.map((o) => o.label));
    expect(set.size).toBe(options.length);
  });
});

// ---------------------------------------------------------------------------
// 5. Display helpers — registry keys humanize, values display
// ---------------------------------------------------------------------------

describe('specifics display helpers', () => {
  it('humanizes camelCase attribute keys', () => {
    expect(formatSpecificLabel('boxIncluded')).toBe('Box included');
    expect(formatSpecificLabel('mileageKm')).toBe('Mileage km');
    expect(formatSpecificLabel('functionalCondition')).toBe('Functional condition');
  });

  it('formats stored values for display (raw value still persists)', () => {
    expect(formatSpecificValue('light-wear')).toBe('Light wear');
    expect(formatSpecificValue('fully-functional')).toBe('Fully functional');
    expect(formatSpecificValue(true)).toBe('Yes');
    expect(formatSpecificValue(false)).toBe('No');
    expect(formatSpecificValue(1998)).toBe('1998');
  });
});

// ---------------------------------------------------------------------------
// 6. SellItemSpecificsSection — Required/Optional render grammar
// ---------------------------------------------------------------------------

describe('SellItemSpecificsSection', () => {
  const noop = () => {};
  const openSheet = vi.fn();

  const shoesSchema = resolveCategoryAttributeSchema('women', 'women-shoes');
  const carsSchema = resolveCategoryAttributeSchema('cars', 'cars-luxury');
  const emptySchema = resolveCategoryAttributeSchema(undefined, undefined);

  it('renders nothing when the schema declares no attributes', () => {
    const tree = render(
      <SellItemSpecificsSection
        schema={emptySchema}
        attributes={{}}
        onChangeAttribute={noop}
        onOpenSheet={noop}
      />,
    );
    expect(
      tree.root.findAll((n) => n.props.testID === 'sell-specifics-section').length,
    ).toBe(0);
  });

  it('renders required rows first — group header + demand hint', () => {
    const tree = render(
      <SellItemSpecificsSection
        schema={shoesSchema}
        attributes={{}}
        onChangeAttribute={noop}
        onOpenSheet={openSheet}
      />,
    );
    const text = allText(tree);
    expect(text).toContain('Item specifics');
    expect(text).toContain('Buyers need these specifics to find your item.');
    // Required row mounted even while optional specifics stay collapsed.
    expect(
      tree.root.findAll((n) => n.props.testID === 'sell-attr-boxIncluded').length,
    ).toBeGreaterThanOrEqual(1);
    expect(tree.root.findAll((n) => n.props.testID === 'sell-attr-material').length).toBe(0);
    expect(text).toContain('Optional specifics');
  });

  it('boolean required row opens the shared sheet with Yes/No options', () => {
    openSheet.mockClear();
    const tree = render(
      <SellItemSpecificsSection
        schema={shoesSchema}
        attributes={{}}
        onChangeAttribute={noop}
        onOpenSheet={openSheet}
      />,
    );
    const row = tree.root.find((n) => n.props.testID === 'sell-attr-boxIncluded');
    const pressable = row.findAll((n) => typeof n.props.onPress === 'function')[0];
    act(() => pressable.props.onPress());
    expect(openSheet).toHaveBeenCalledTimes(1);
    const request = openSheet.mock.calls[0][0];
    expect(request.options).toEqual(['Yes', 'No']);
  });

  it('enum rows carry schema values (+ Not specified when optional)', () => {
    openSheet.mockClear();
    const tree = render(
      <SellItemSpecificsSection
        schema={shoesSchema}
        attributes={{ boxIncluded: true }}
        onChangeAttribute={noop}
        onOpenSheet={openSheet}
      />,
    );
    // Expand optional group via the disclosure row.
    const disclosure = tree.root.find(
      (n) => n.props.accessibilityLabel === 'Optional specifics' && typeof n.props.onPress === 'function',
    );
    act(() => disclosure.props.onPress());
    const boxCondition = tree.root.find((n) => n.props.testID === 'sell-attr-boxCondition');
    const pressable = boxCondition.findAll((n) => typeof n.props.onPress === 'function')[0];
    act(() => pressable.props.onPress());
    const request = openSheet.mock.calls[openSheet.mock.calls.length - 1][0];
    expect(request.options[0]).toBe('Not specified');
    expect(request.options).toContain('Pristine');
    expect(request.options).toContain('Worn');
  });

  it('filled values render on the row', () => {
    const tree = render(
      <SellItemSpecificsSection
        schema={shoesSchema}
        attributes={{ boxIncluded: true }}
        onChangeAttribute={noop}
        onOpenSheet={openSheet}
      />,
    );
    const row = tree.root.find((n) => n.props.testID === 'sell-attr-boxIncluded');
    const texts: string[] = [];
    for (const node of row.findAll(() => true)) {
      for (const child of node.children) {
        if (typeof child === 'string') texts.push(child);
      }
    }
    expect(texts.join(' ')).toContain('Yes');
  });

  it('number constraints render an inline numeric input writing numbers', () => {
    const onChange = vi.fn();
    const tree = render(
      <SellItemSpecificsSection
        schema={carsSchema}
        attributes={{}}
        onChangeAttribute={onChange}
        onOpenSheet={openSheet}
      />,
    );
    const yearRow = tree.root.find((n) => n.props.testID === 'sell-attr-year');
    const input = yearRow.findAllByType(TextInput)[0];
    expect(input.props.keyboardType).toBe('number-pad');
    act(() => input.props.onChangeText('1998'));
    expect(onChange).toHaveBeenCalledWith('year', 1998);
    act(() => input.props.onChangeText(''));
    expect(onChange).toHaveBeenCalledWith('year', undefined);
  });

  it('string constraints cap input at the schema maxLength', () => {
    const apparel = resolveCategoryAttributeSchema('women', 'women-clothing');
    const tree = render(
      <SellItemSpecificsSection
        schema={apparel}
        attributes={{}}
        onChangeAttribute={noop}
        onOpenSheet={openSheet}
      />,
    );
    const disclosure = tree.root.find(
      (n) => n.props.accessibilityLabel === 'Optional specifics' && typeof n.props.onPress === 'function',
    );
    act(() => disclosure.props.onPress());
    const materialRow = tree.root.find((n) => n.props.testID === 'sell-attr-material');
    const input = materialRow.findAllByType(TextInput)[0];
    expect(input.props.maxLength).toBe(80);
  });

  it('surfaces the publish-blocking attributes error', () => {
    const tree = render(
      <SellItemSpecificsSection
        schema={shoesSchema}
        attributes={{}}
        error="Add required specifics: boxIncluded."
        onChangeAttribute={noop}
        onOpenSheet={openSheet}
      />,
    );
    expect(allText(tree)).toContain('Add required specifics: boxIncluded.');
  });
});

// ---------------------------------------------------------------------------
// 7. SellProgressBanner — the 3-state grammar
// ---------------------------------------------------------------------------

describe('SellProgressBanner', () => {
  it('renders nothing on an empty form', () => {
    const tree = render(
      <SellProgressBanner visible={false} ready={false} missingLabel="Missing: title" showSellerNudge={false} />,
    );
    expect(
      tree.root.findAll((n) => n.props.testID === 'sell-progress-banner').length,
    ).toBe(0);
  });

  it('partial state: improve headline + missing label', () => {
    const tree = render(
      <SellProgressBanner visible ready={false} missingLabel="Missing: size, condition" showSellerNudge={false} />,
    );
    const text = allText(tree);
    expect(text).toContain('Improve your chances of selling');
    expect(text).toContain('Missing: size, condition');
  });

  it('exposes the missing-field summary as an accessible jump action', () => {
    const onPressMissing = vi.fn();
    const tree = render(
      <SellProgressBanner
        visible
        ready={false}
        missingLabel="Missing: size, condition"
        showSellerNudge={false}
        onPressMissing={onPressMissing}
      />,
    );
    const action = tree.root.findByProps({ accessibilityRole: 'button' });
    expect(action.props.accessibilityLabel).toBe('Missing: size, condition');
    expect(action.props.accessibilityHint).toBe('Jump to the first required field');
    // The jump-to-missing action draws the full 48pt row box (Control.row), not the
    // 44pt floor — it is a primary navigation action in the composer.
    expect(action.props.style({ pressed: false })).toContainEqual(expect.objectContaining({ minHeight: 48 }));
    act(() => action.props.onPress());
    expect(onPressMissing).toHaveBeenCalledOnce();
  });

  it('ready state: buyers-can-find headline, no missing line', () => {
    const tree = render(
      <SellProgressBanner visible ready missingLabel="" showSellerNudge={false} />,
    );
    const text = allText(tree);
    expect(text).toContain('Now more buyers can find your item');
    expect(text).not.toContain('Improve your chances');
  });

  it('sellerTrust nudge renders only for first-time sellers', () => {
    const withNudge = render(
      <SellProgressBanner visible ready={false} missingLabel="Missing: title" showSellerNudge />,
    );
    expect(allText(withNudge)).toContain('Your first listing is live in minutes');
    const without = render(
      <SellProgressBanner visible ready={false} missingLabel="Missing: title" showSellerNudge={false} />,
    );
    expect(allText(without)).not.toContain('Your first listing is live in minutes');
  });
});

// ---------------------------------------------------------------------------
// 8. photoTips — dead-key wiring (GAP #10)
// ---------------------------------------------------------------------------

describe('SellMediaSection photoTips', () => {
  // The server-stated recommended count the guidance copy states — the
  // same number the policy fallback pins (LISTING_MEDIA_SPEC_FALLBACK).
  const recommendedPhotoCount = 3;
  const baseProps = {
    showDraftHint: false,
    queueItems: [] as never[],
    maxCount: 10,
    // A real floor — these items carry no measured dimensions, so the
    // low-resolution line must stay absent regardless (fail-closed).
    photoQualityFloor: 600,
    recommendedPhotoCount,
    isOffline: false,
    onPickFromLibrary: () => {},
    onPickFromCamera: () => {},
    onReorder: () => {},
    onRemoveItem: () => {},
    onRetryItem: () => {},
    onTransformItem: () => {},
  };
  const item = (id: string): ListingMediaDraftItem =>
    ({ id, uri: `file:///${id}.jpg`, kind: 'image', source: 'local', status: 'draft' });

  it('shows the tips row while 0 < items < recommended', () => {
    const tree = render(<SellMediaSection {...baseProps} items={[item('a')]} />);
    const text = allText(tree);
    expect(text).toContain('Photo tips');
    expect(text).toContain('Min 3 photos recommended');
    expect(text).toContain('Good lighting');
  });

  it('hides at the recommended count and on an empty form', () => {
    const atCap = render(
      <SellMediaSection
        {...baseProps}
        items={Array.from({ length: recommendedPhotoCount }, (_, i) => item(`p${i}`))}
      />,
    );
    expect(allText(atCap)).not.toContain('Min 3 photos recommended');
    const empty = render(<SellMediaSection {...baseProps} items={[]} />);
    expect(allText(empty)).not.toContain('Min 3 photos recommended');
  });
});

// ---------------------------------------------------------------------------
// 9. Source contracts — orchestration + pipeline + persistence
// ---------------------------------------------------------------------------

describe('source contracts — FE1 wiring', () => {
  it('progress banner mounts directly under the media section', () => {
    const media = screenSource.indexOf('<SellMediaSection');
    const banner = screenSource.indexOf('<SellProgressBanner');
    const templates = screenSource.indexOf('<SellTemplatesSection');
    expect(banner).toBeGreaterThan(media);
    expect(banner).toBeLessThan(templates);
    expect(screenSource).toContain('onPressMissing={handleJumpToFirstMissing}');
    expect(screenSource).toContain('resolveMissingFieldScrollTarget(');
    expect(screenSource).toContain('sectionYRef.current');
    expect(screenSource).toContain('Space.lg');
  });

  it('item specifics mount after details and before pricing, tracked for scroll', () => {
    const details = screenSource.indexOf('<SellDetailsSection');
    const specifics = screenSource.indexOf('<SellItemSpecificsSection');
    const pricing = screenSource.indexOf('<SellPricingSection');
    expect(specifics).toBeGreaterThan(details);
    expect(specifics).toBeLessThan(pricing);
    expect(screenSource).toContain("trackSectionY('specifics')");
  });

  it('banner consumes the shared completeness contract + sellerTrust nudge', () => {
    expect(screenSource).toContain('ready={completeness.canActivate}');
    expect(screenSource).toContain('missingLabel={completenessLabel}');
    expect(screenSource).toContain('sellerTrust?.completedSales === 0');
  });

  it('brand picker is searchable (EditListing parity)', () => {
    expect(screenSource).toContain("searchable={pickerMode === 'Brand'}");
  });

  it('AI-assist entry navigates to AIPoweredListing', () => {
    expect(screenSource).toContain("navigation.navigate('AIPoweredListing')");
    expect(screenSource).toContain('onAiAssistPress');
  });

  it('a root-mounted shared sheet fulfils section picker requests', () => {
    expect(screenSource).toContain('SellSheetPickerRequest');
    expect(screenSource).toContain('setSheetRequest(null)');
    expect(screenSource).toContain('sheetRequest?.onSelect(val)');
  });

  it('pipeline carries attributes/scheduledAt through params → wire, and no auto-relist promise', () => {
    const src = fs.readFileSync(path.join(HOOKS_DIR, 'useListingPublishPipeline.ts'), 'utf8');
    for (const needle of [
      'attributes?: ListingAttributes',
      'scheduledAt?: string',
      'attributes: wireAttributes()',
      'scheduledAt: scheduledAt || undefined',
      'validateListingAttributes',
    ]) {
      expect(src, needle).toContain(needle);
    }
    // The honest disable: no wire mapping of the removed toggle survives —
    // nothing in the composer writes autoRelistMax anymore.
    expect(src).not.toContain('autoRelistMax');
    expect(src).not.toContain('autoRelist');
    // buildPublishErrors receives the category context + authored map.
    const call = src.slice(src.indexOf('buildPublishErrors({'));
    expect(call).toContain('attributes');
    expect(call).toContain('category');
  });

  it('actions hook passes the two fields into the pipeline', () => {
    const src = fs.readFileSync(path.join(HOOKS_DIR, 'useSellScreenActions.ts'), 'utf8');
    for (const needle of ['attributes,', 'scheduledAt,']) {
      expect(src, needle).toContain(needle);
    }
    expect(src).not.toContain('autoRelist');
  });

  it('draft persistence re-commits on attribute/schedule edits', () => {
    const src = fs.readFileSync(path.join(HOOKS_DIR, 'useSellDraftPersistence.ts'), 'utf8');
    for (const needle of ['values.attributes', 'values.scheduledAt']) {
      expect(src, needle).toContain(needle);
    }
    expect(src).not.toContain('autoRelist');
  });

  it('service contracts carry the wire fields (additive, optional only) — and no auto-relist write', () => {
    const pub = fs.readFileSync(path.resolve(__dirname, '../services/listingPublication.ts'), 'utf8');
    expect(pub).toContain('scheduledAt?: string');
    expect(pub).not.toContain('autoRelistMax');
    const api = fs.readFileSync(path.resolve(__dirname, '../services/listingsApi.ts'), 'utf8');
    expect(api).toContain('scheduledAt?: string | null');
    // The create/patch body no longer declares the field — the server keeps
    // the column (legacy tolerance) but no client surface writes the promise.
    expect(api).not.toMatch(/autoRelistMax\?:/);
  });

  it('the composer offers no auto-relist toggle — the promise was removed, not hidden', () => {
    const src = readSell('SellEnhanceSection.tsx');
    expect(src).not.toContain('autorelist.label');
    expect(src).not.toContain('autorelist.hint');
    expect(src).not.toContain('sell-auto-relist');
    expect(src).not.toContain('autoRelist');
    expect(screenSource).not.toContain('autoRelist');
    // The copy itself is gone from the catalogue, not merely unreferenced.
    const en = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../i18n/locales/en.json'), 'utf8'),
    ) as { sell?: { autorelist?: unknown } };
    expect(en.sell?.autorelist).toBeUndefined();
  });

  it('schedule row lives in the publish-meta section, sheet-based (no native picker)', () => {
    const src = readSell('SellPublishMetaSection.tsx');
    expect(src).toContain('buildScheduleOptions');
    expect(src).toContain('progress.schedule.label');
    expect(src).toContain('onScheduledAtChange');
    expect(src).not.toContain('DateTimePicker');
    expect(screenSource).toContain('scheduledAt={scheduledAt}');
    expect(screenSource).toContain('onScheduledAtChange={setScheduledAt}');
  });

  it('all FE1 i18n keys exist under the assigned ranges only', () => {
    for (const key of [
      'specifics.title',
      'specifics.requiredGroup',
      'specifics.requiredHint',
      'specifics.optionalGroup',
      'specifics.optionalHint',
      'specifics.showMore',
      'specifics.showLess',
      'specifics.selectValue',
      'specifics.notSpecified',
      'specifics.yes',
      'specifics.no',
      'progress.improve',
      'progress.ready',
      'progress.firstListingNudge',
      'progress.schedule.label',
      'progress.schedule.immediately',
      'progress.schedule.tonight',
      'progress.schedule.tomorrow',
    ]) {
      expect(lookupNs('sell', key), key).toBeDefined();
    }
    // The removed toggle's copy is gone with it — a dangling key would be
    // catalogue debt for a control that no longer exists.
    expect(lookupNs('sell', 'autorelist.label')).toBeUndefined();
    expect(lookupNs('sell', 'autorelist.hint')).toBeUndefined();
  });
});

beforeEach(() => {
  vi.clearAllMocks();
});
