/**
 * sellDraftInternalsF1.test.tsx
 *
 * F1 — sell-form internals: draft grammar, media model, debounced
 * persistence, photos derivation, auction carry, and the unified
 * validation contract. These tests pin the behaviours the E3 audit
 * cited so a regression anywhere in the chain fails loudly:
 *
 *  1. Draft typing round-trip — buildSellDraftPatch maps the form bag onto
 *     the persisted DraftListing spelling (desc → description, category →
 *     categoryId) and readSellDraft coerces it back, including the
 *     taxonomy-id contract (legacy display names resolve to node ids).
 *  2. Honest media restore — restoreSellDraftMedia marks unvouched local
 *     items needs-reupload, keeps only server-vouched remote records, and
 *     drops remote URIs nothing can attach (the old startsWith('http')
 *     fabrication is gone).
 *  3. Debounce batching — useSellDraftPersistence commits once per pause
 *     (~400ms trailing edge), stamps a baseline on mount, and flushes the
 *     pending write on unmount; the "Saved" indicator only fires on a
 *     committed write.
 *  4. photos[] derivation — derivePhotosFromMediaItems is the single
 *     source: image items only, user order, publicUrl preferred.
 *  5. Auction carry — buildCreateAuctionPrefill supplies the
 *     RootStackParamList.CreateAuction.auctionPrefill contract.
 *  6. Validation parity — the unified listingValidation grammar mirrors
 *     the server's draft minimums and activation policy.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildSellDraftPatch,
  readSellDraft,
  restoreSellDraftMedia,
  derivePhotosFromMediaItems,
  buildCreateAuctionPrefill,
  sellDraftSignature,
  resolveCategoryId,
  resolveSubcategoryId,
  resolveTaxonomyName,
  type SellDraftFieldValues,
} from '../hooks/sell/listingDraftModel';
import {
  buildPublishErrors,
  evaluatePublishReady,
  draftMinimumViolations,
  evaluateListingCompleteness,
  LISTING_FIELD_LABEL_KEYS,
} from '../hooks/sell/listingValidation';
import {
  useSellDraftPersistence,
  SELL_DRAFT_PERSIST_DEBOUNCE_MS,
} from '../hooks/sell/useSellDraftPersistence';
import { useListingAutofill } from '../hooks/useListingAutofill';
import { useStore, type DraftListing } from '../store/useStore';
import { TAXONOMY_SEED } from '../contracts/taxonomy';
import type { ListingMediaDraftItem } from '../utils/mediaUploadAsset';
import type { PublicationContext } from '../services/listingPublication';
import type { ListingFieldKey } from '../contracts/listingCategoryPolicy';
import type { ListingMode } from '../constants/listingModes';

const readSrc = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

const CATEGORY_NODES = TAXONOMY_SEED.categories;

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
  materialComposition: '',
  weightKg: '',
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
  // Fields added with attribute/scheduling support — the fixture must carry every
  // field the persistence hook reads, so a contract drift fails here instead of at
  // runtime on a device.
  attributes: {},
  scheduledAt: '',
  // The delivery & returns contract the seller authors: null = nothing stated,
  // which is a published state, not a gap in the fixture.
  dispatchDays: null,
  deliveryEstimate: null,
  localPickup: false,
  returnPolicy: null,
  mediaDraftItems: [],
  ...overrides,
});

const mediaItem = (
  init: Partial<ListingMediaDraftItem> & { id: string; uri: string },
): ListingMediaDraftItem => ({
  kind: 'image',
  source: 'local',
  status: 'draft',
  ...init,
});

/* ── 1. Draft typing round-trip ────────────────────────────────────────── */

describe('draft grammar — buildSellDraftPatch + readSellDraft round-trip', () => {
  it('maps the form bag onto the persisted spelling and back', () => {
    const values = makeValues({
      title: 'Vintage trench',
      desc: 'A genuinely vintage trench coat',
      price: '45.00',
      originalPrice: '120.00',
      minOfferPct: '80',
      acceptsOffers: false,
      brand: 'Burberry',
      size: 'M',
      condition: 'Good',
      category: 'women',
      subcategory: 'women-clothing',
      tags: ['vintage', 'trench'],
      sustainabilityTags: ['recycled'],
      listingMode: 'auction',
      shippingMethod: 'express',
      shippingPayer: 'seller',
      startingBid: '12.50',
      reservePrice: '60',
      auctionDurationHours: 72,
      coOwnEnabled: true,
      shareCountInput: '4',
      sharePriceInput: '11.25',
      offeringWindowHours: 72,
      authPhotos: ['file:///auth-1.jpg'],
      mediaDraftItems: [
        mediaItem({ id: 'm1', uri: 'file:///a.jpg' }),
        mediaItem({ id: 'm2', uri: 'file:///b.png' }),
      ],
    });

    const patch = buildSellDraftPatch(values);

    // Store spelling: desc → description, category → categoryId, etc.
    expect(patch.title).toBe('Vintage trench');
    expect(patch.description).toBe('A genuinely vintage trench coat');
    expect(patch.categoryId).toBe('women');
    expect(patch.subcategoryId).toBe('women-clothing');
    expect(patch.minOfferPct).toBe('80');
    expect(patch.acceptsOffers).toBe(false);
    expect(patch.sustainabilityTags).toEqual(['recycled']);
    expect(patch.listingMode).toBe('auction');
    expect(patch.startingBid).toBe('12.50');
    expect(patch.reservePrice).toBe('60');
    expect(patch.auctionDurationHours).toBe(72);
    expect(patch.mediaDraftItems).toBe(values.mediaDraftItems);
    // photos is derived, never an input — image URIs in order.
    expect(patch.photos).toEqual(['file:///a.jpg', 'file:///b.png']);

    const { fields } = readSellDraft(patch, { categoryNodes: CATEGORY_NODES });
    expect(fields.title).toBe('Vintage trench');
    expect(fields.desc).toBe('A genuinely vintage trench coat');
    expect(fields.price).toBe('45.00');
    expect(fields.originalPrice).toBe('120.00');
    expect(fields.minOfferPct).toBe('80');
    expect(fields.acceptsOffers).toBe(false);
    expect(fields.brand).toBe('Burberry');
    expect(fields.size).toBe('M');
    expect(fields.condition).toBe('Good');
    expect(fields.category).toBe('women');
    expect(fields.subcategory).toBe('women-clothing');
    expect(fields.tags).toEqual(['vintage', 'trench']);
    expect(fields.sustainabilityTags).toEqual(['recycled']);
    expect(fields.listingMode).toBe('auction');
    expect(fields.shippingMethod).toBe('express');
    expect(fields.shippingPayer).toBe('seller');
    expect(fields.startingBid).toBe('12.50');
    expect(fields.reservePrice).toBe('60');
    expect(fields.auctionDurationHours).toBe(72);
    expect(fields.coOwnEnabled).toBe(true);
    expect(fields.shareCountInput).toBe('4');
    expect(fields.sharePriceInput).toBe('11.25');
    expect(fields.offeringWindowHours).toBe(72);
    expect(fields.authPhotos).toEqual(['file:///auth-1.jpg']);
  });

  it('round-trips the create-flow sustainability inputs (material + weight)', () => {
    const values = makeValues({
      materialComposition: '100% organic cotton',
      weightKg: '0.85',
      mediaDraftItems: [mediaItem({ id: 'm1', uri: 'file:///a.jpg' })],
    });

    // The patch carries both fields under their store spelling — a restored
    // draft re-shows the material/weight the seller authored.
    const patch = buildSellDraftPatch(values);
    expect(patch.materialComposition).toBe('100% organic cotton');
    expect(patch.weightKg).toBe('0.85');

    const { fields } = readSellDraft(patch, { categoryNodes: CATEGORY_NODES });
    expect(fields.materialComposition).toBe('100% organic cotton');
    expect(fields.weightKg).toBe('0.85');
  });

  it('restores a legacy draft without the sustainability inputs as empty, never invented', () => {
    // A draft persisted before these fields existed carries neither key — the
    // restore must not fabricate values the seller never authored.
    const { fields } = readSellDraft(
      { title: 'Old draft', description: 'Persisted before material/weight existed' },
      { categoryNodes: CATEGORY_NODES },
    );
    expect(fields.materialComposition).toBeUndefined();
    expect(fields.weightKg).toBeUndefined();
  });

  it('normalizes legacy display-name category writes to taxonomy ids', () => {
    const { fields } = readSellDraft(
      { categoryId: 'Women', subcategoryId: 'Cookware & bakeware' },
      { categoryNodes: CATEGORY_NODES },
    );
    expect(fields.category).toBe('women');
    expect(fields.subcategory).toBe('home-cookware');
  });

  it('keeps unresolvable category values verbatim rather than dropping them', () => {
    const { fields } = readSellDraft(
      { categoryId: 'some-future-node' },
      { categoryNodes: CATEGORY_NODES },
    );
    expect(fields.category).toBe('some-future-node');
  });

  it('sparse drafts only set the keys they carry — explicit-undefined fields included', () => {
    const { fields } = readSellDraft({ title: 'Only a title', minOfferPct: '' });
    expect(fields.title).toBe('Only a title');
    // minOfferPct applies whenever the key is present, even as ''.
    expect(fields.minOfferPct).toBe('');
    expect(fields.price).toBeUndefined();
    expect(fields.acceptsOffers).toBeUndefined();
    expect(fields.listingMode).toBeUndefined();
  });

  it('sellDraftSignature ignores keys this lane does not own', () => {
    const a = { title: 'x', serverListingId: 'lst_1', serverPublication: { stage: 'completed' } };
    const b = { title: 'x', serverListingId: 'lst_2', serverPublication: { stage: 'failed_recoverable' } };
    // Server linkage is another lane's key — it must not look like an
    // external field change to the draft watcher.
    expect(sellDraftSignature(a)).toBe(sellDraftSignature(b));
    expect(sellDraftSignature(a)).not.toBe(sellDraftSignature({ title: 'y' }));
  });

  it('taxonomy resolvers: id passthrough, name → id, id → name', () => {
    expect(resolveCategoryId('women', CATEGORY_NODES)).toBe('women');
    expect(resolveCategoryId('Women', CATEGORY_NODES)).toBe('women');
    expect(resolveSubcategoryId('women-shoes', CATEGORY_NODES)).toBe('women-shoes');
    expect(resolveTaxonomyName('women-shoes', CATEGORY_NODES)).toBe('Shoes');
    expect(resolveTaxonomyName('nope', CATEGORY_NODES)).toBe('nope');
  });
});

/* ── 2. Honest media restore ───────────────────────────────────────────── */

describe('restoreSellDraftMedia — needsReupload marking, no fabrication', () => {
  const publication: PublicationContext = {
    clientPublicationId: 'pub_1',
    mode: 'sell_now',
    stage: 'completed',
    listingId: 'lst_1',
    listingCreated: true,
    offlineQueued: false,
    uploadedMediaByAssetId: { 'm-vouched': 'https://cdn.example/m1.jpg' },
    uploadedFinalizationByAssetId: { 'm-vouched': 'fin_1', 'm-remote': 'fin_2' },
    attachedAssetIds: ['m-attached'],
  };

  it('keeps server-vouched records, marks unvouched locals, drops unvouched remotes', () => {
    const result = restoreSellDraftMedia({
      mediaDraftItems: [
        // Local URI + finalization record → attachable, kept uploaded.
        mediaItem({ id: 'm-vouched', uri: 'file:///a.jpg', status: 'uploaded', publicUrl: 'https://cdn.example/stale.jpg' }),
        // Local URI, no record → re-upload the bytes.
        mediaItem({ id: 'm-local', uri: 'file:///b.jpg', status: 'uploaded', publicUrl: 'https://cdn.example/stale2.jpg' }),
        // Remote URI + finalization record → attachable, kept.
        mediaItem({ id: 'm-remote', uri: 'https://cdn.example/r.jpg', source: 'remote', status: 'uploaded' }),
        // Remote URI, no record → can neither upload nor attach — dropped.
        mediaItem({ id: 'm-remote-bad', uri: 'https://cdn.example/r2.jpg', source: 'remote', status: 'uploaded' }),
        // Attached-asset membership vouches too.
        mediaItem({ id: 'm-attached', uri: 'file:///c.jpg' }),
        // Blank URIs are skipped entirely, not counted.
        mediaItem({ id: 'm-blank', uri: '   ' }),
      ],
      serverPublication: publication,
    });

    expect(result.items.map((i) => i.id)).toEqual([
      'm-vouched', 'm-local', 'm-remote', 'm-attached',
    ]);

    const vouched = result.items.find((i) => i.id === 'm-vouched')!;
    expect(vouched.source).toBe('remote');
    expect(vouched.status).toBe('uploaded');
    // publicUrl comes from the publication context, not the stale claim.
    expect(vouched.publicUrl).toBe('https://cdn.example/m1.jpg');

    const local = result.items.find((i) => i.id === 'm-local')!;
    expect(local.source).toBe('local');
    expect(local.status).toBe('draft');
    // Stale publicUrl cleared — a failed re-upload cannot smuggle it through.
    expect(local.publicUrl).toBeUndefined();
    expect(local.error).toBeUndefined();

    const remote = result.items.find((i) => i.id === 'm-remote')!;
    expect(remote.source).toBe('remote');
    expect(remote.status).toBe('uploaded');
    expect(remote.publicUrl).toBe('https://cdn.example/r.jpg');

    expect(result.needsReupload).toBe(1);
    expect(result.droppedRemote).toBe(1);
  });

  it('with no publication context every local item needs re-upload and every remote drops', () => {
    const result = restoreSellDraftMedia({
      mediaDraftItems: [
        mediaItem({ id: 'l', uri: 'file:///x.jpg', status: 'uploaded', publicUrl: 'https://cdn.example/x.jpg' }),
        mediaItem({ id: 'r', uri: 'https://cdn.example/y.jpg', source: 'remote', status: 'uploaded' }),
      ],
    });
    expect(result.needsReupload).toBe(1);
    expect(result.droppedRemote).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ id: 'l', source: 'local', status: 'draft', publicUrl: undefined });
  });

  it('legacy photos[] restores local URIs as needs-reupload items, drops remote URIs', () => {
    const result = restoreSellDraftMedia({
      photos: ['file:///p1.jpg', 'https://cdn.example/p2.jpg', ''],
    });
    expect(result.needsReupload).toBe(1);
    expect(result.droppedRemote).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      uri: 'file:///p1.jpg',
      kind: 'image',
      mimeType: 'image/jpeg',
      source: 'local',
      status: 'draft',
    });
    expect(result.items[0].id).toBeTruthy();
  });

  it('prefers mediaDraftItems records over the legacy photos array', () => {
    const result = restoreSellDraftMedia({
      mediaDraftItems: [mediaItem({ id: 'real', uri: 'file:///x.jpg' })],
      photos: ['file:///ignored.jpg'],
    });
    expect(result.items.map((i) => i.id)).toEqual(['real']);
  });
});

/* ── 3. Debounced persistence ──────────────────────────────────────────── */

let draftVisible: boolean | undefined;

function PersistHarness({
  values,
  setters,
}: {
  values: DraftValues;
  setters: ReturnType<typeof makeSetters>;
}) {
  const result = useSellDraftPersistence(values, setters, { categoryNodes: CATEGORY_NODES });
  draftVisible = result.draftSavedVisible;
  return null;
}

const makeSetters = () => ({
  setMediaDraftItems: vi.fn(),
  setTitle: vi.fn(),
  setDesc: vi.fn(),
  setPrice: vi.fn(),
  setOriginalPrice: vi.fn(),
  setMinOfferPct: vi.fn(),
  setAcceptsOffers: vi.fn(),
  setBrand: vi.fn(),
  setSize: vi.fn(),
  setCondition: vi.fn(),
  setCategory: vi.fn(),
  setSubcategory: vi.fn(),
  setTags: vi.fn(),
  setSustainabilityTags: vi.fn(),
  setMaterialComposition: vi.fn(),
  setWeightKg: vi.fn(),
  setListingMode: vi.fn(),
  setShippingMethod: vi.fn(),
  setShippingPayer: vi.fn(),
  setShippingCostText: vi.fn(),
  setDispatchDays: vi.fn(),
  setDeliveryEstimate: vi.fn(),
  setLocalPickup: vi.fn(),
  setReturnPolicy: vi.fn(),
  setStartingBid: vi.fn(),
  setReservePrice: vi.fn(),
  setAuctionDurationHours: vi.fn(),
  setCoOwnEnabled: vi.fn(),
  setShareCountInput: vi.fn(),
  setSharePriceInput: vi.fn(),
  setOfferingWindowHours: vi.fn(),
  setAuthPhotos: vi.fn(),
  setAttributes: vi.fn(),
  setScheduledAt: vi.fn(),
});

describe('useSellDraftPersistence — 400ms trailing-edge debounce', () => {
  const realUpdate = useStore.getState().updateSellDraft;
  let updateSpy: Mock<(updates: Partial<DraftListing>) => void>;
  let setters: ReturnType<typeof makeSetters>;
  let tree: TestRenderer.ReactTestRenderer | undefined;

  const mount = (values: DraftValues) => {
    act(() => {
      tree = TestRenderer.create(<PersistHarness values={values} setters={setters} />);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    draftVisible = undefined;
    useStore.setState({ sellDraft: {} });
    updateSpy = vi.fn((updates: Partial<DraftListing>) => realUpdate(updates));
    useStore.setState({ updateSellDraft: updateSpy });
    setters = makeSetters();
  });

  afterEach(() => {
    act(() => {
      tree?.unmount();
    });
    tree = undefined;
    useStore.setState({ updateSellDraft: realUpdate, sellDraft: {} });
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('restores the persisted draft on mount (taxonomy names → ids) and stamps a baseline', () => {
    useStore.setState({
      sellDraft: {
        title: 'Restored title',
        categoryId: 'Women',
        minOfferPct: '75',
      },
    });
    mount(makeValues());
    expect(setters.setTitle).toHaveBeenCalledWith('Restored title');
    expect(setters.setCategory).toHaveBeenCalledWith('women');
    expect(setters.setMinOfferPct).toHaveBeenCalledWith('75');
    // The mount commit stamps the persisted-signature baseline — one write,
    // no "Saved" flash for a write the user did not make.
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(draftVisible).toBe(false);
  });

  it('batches rapid changes into one trailing-edge commit carrying the latest values', () => {
    mount(makeValues());
    expect(updateSpy).toHaveBeenCalledTimes(1);
    updateSpy.mockClear();

    const v1 = makeValues({ title: 'A', price: '10' });
    const v2 = makeValues({ title: 'AB', price: '10' });
    const v3 = makeValues({ title: 'ABC', price: '12' });
    act(() => {
      tree!.update(<PersistHarness values={v1} setters={setters} />);
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    act(() => {
      tree!.update(<PersistHarness values={v2} setters={setters} />);
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    act(() => {
      tree!.update(<PersistHarness values={v3} setters={setters} />);
    });
    // Inside the window — nothing committed, no "Saved" claim.
    act(() => {
      vi.advanceTimersByTime(SELL_DRAFT_PERSIST_DEBOUNCE_MS - 1);
    });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(draftVisible).toBe(false);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    const committed = updateSpy.mock.calls[0][0] as DraftListing;
    expect(committed.title).toBe('ABC');
    expect(committed.price).toBe('12');
    expect(useStore.getState().sellDraft.title).toBe('ABC');
    // The indicator is truthful — it fires on the commit, not the schedule.
    expect(draftVisible).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(draftVisible).toBe(false);
  });

  it('flushes the pending write on unmount so the tail of an edit is never lost', () => {
    mount(makeValues());
    updateSpy.mockClear();

    act(() => {
      tree!.update(<PersistHarness values={makeValues({ title: 'flushed' })} setters={setters} />);
    });
    act(() => {
      tree!.unmount();
    });
    tree = undefined;

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect((updateSpy.mock.calls[0][0] as DraftListing).title).toBe('flushed');
    expect(useStore.getState().sellDraft.title).toBe('flushed');
    // No flash claimed for a silent flush.
    expect(draftVisible).toBe(false);
  });

  it('does not re-commit when the store change is this lane’s own write', () => {
    mount(makeValues());
    updateSpy.mockClear();
    act(() => {
      tree!.update(<PersistHarness values={makeValues({ title: 'T' })} setters={setters} />);
    });
    act(() => {
      vi.advanceTimersByTime(SELL_DRAFT_PERSIST_DEBOUNCE_MS);
    });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    // The committed write echoed back through the store subscription must
    // not schedule another commit — signature dedup.
    act(() => {
      vi.advanceTimersByTime(SELL_DRAFT_PERSIST_DEBOUNCE_MS * 3);
    });
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });
});

/* ── 4. photos derivation ──────────────────────────────────────────────── */

describe('derivePhotosFromMediaItems — single photos source', () => {
  it('returns image URIs in user order, preferring publicUrl once vouched', () => {
    const items = [
      mediaItem({ id: 'v', uri: 'file:///clip.mp4', kind: 'video', mimeType: 'video/mp4' }),
      mediaItem({ id: 'a', uri: 'file:///a.jpg', publicUrl: 'https://cdn.example/a.jpg' }),
      mediaItem({ id: 'b', uri: 'file:///b.png' }),
    ];
    expect(derivePhotosFromMediaItems(items)).toEqual([
      'https://cdn.example/a.jpg',
      'file:///b.png',
    ]);
  });

  it('a video-only draft is honestly "no photos"', () => {
    expect(
      derivePhotosFromMediaItems([
        mediaItem({ id: 'v', uri: 'file:///clip.mp4', kind: 'video', mimeType: 'video/mp4' }),
      ]),
    ).toEqual([]);
  });
});

/* ── 5. Auction carry ──────────────────────────────────────────────────── */

describe('buildCreateAuctionPrefill — CreateAuction param supply', () => {
  it('carries entered economics verbatim, trimmed', () => {
    expect(
      buildCreateAuctionPrefill({ startingBid: ' 12.50 ', reservePrice: '60', auctionDurationHours: 48 }),
    ).toEqual({ startingBid: '12.50', reservePrice: '60', auctionDurationHours: 48 });
  });

  it('omits blank money inputs and non-positive durations so wizard defaults apply', () => {
    expect(
      buildCreateAuctionPrefill({ startingBid: '', reservePrice: '  ', auctionDurationHours: 0 }),
    ).toEqual({ startingBid: undefined, reservePrice: undefined, auctionDurationHours: undefined });
    expect(
      buildCreateAuctionPrefill({ startingBid: '5', reservePrice: '', auctionDurationHours: -3 }),
    ).toEqual({ startingBid: '5', reservePrice: undefined, auctionDurationHours: undefined });
  });

  it('the publish pipeline supplies auctionPrefill to CreateAuction on the success path', () => {
    const src = readSrc('../hooks/sell/useListingPublishPipeline.ts');
    expect(src).toContain('buildCreateAuctionPrefill');
    expect(src).toContain("navigation.replace('CreateAuction'");
    expect(src).toContain('auctionPrefill');
    // The route contract the params must satisfy (F3 read side).
    const nav = readSrc('../navigation/types.ts');
    expect(nav).toContain('auctionPrefill');
  });
});

/* ── 6. Validation parity ──────────────────────────────────────────────── */

describe('draftMinimumViolations — POST /listings schema floor', () => {
  it('mirrors the server minimums: title ≥3, description ≥10, finite non-negative price', () => {
    expect(
      draftMinimumViolations({ trimmedTitle: 'ab', trimmedDescription: 'short', numericPrice: Number.NaN }),
    ).toEqual({ title: true, description: true, price: true });
    expect(
      draftMinimumViolations({ trimmedTitle: 'abc', trimmedDescription: '0123456789', numericPrice: 0 }),
    ).toEqual({ title: false, description: false, price: false });
    expect(
      draftMinimumViolations({ trimmedTitle: 'abc', trimmedDescription: '0123456789', numericPrice: -1 }),
    ).toEqual({ title: false, description: false, price: true });
  });
});

describe('buildPublishErrors — missing-field → inline-error map', () => {
  const base = {
    missingRequired: [] as ListingFieldKey[],
    listingMode: 'sell_now' as ListingMode,
    trimmedDescription: 'a sufficiently long description',
    numericPrice: 10,
    shareCountInput: '',
    sharePriceInput: '',
    authPhotosLength: 0,
    startingBid: '',
  };

  it('maps required misses to the rendered error slots', () => {
    const errs = buildPublishErrors({
      ...base,
      missingRequired: ['title', 'category', 'size', 'condition', 'images'],
    });
    expect(errs.title).toBeTruthy();
    expect(errs.category).toBeTruthy();
    expect(errs.size).toBeTruthy();
    expect(errs.condition).toBeTruthy();
    // 'images' renders next to the photo row as errors.photos.
    expect(errs.photos).toBeTruthy();
  });

  it('flags description only when it fails the 10-char floor, price only when non-positive', () => {
    expect(buildPublishErrors({ ...base, missingRequired: ['description'] }).description).toBeUndefined();
    expect(
      buildPublishErrors({ ...base, missingRequired: ['description'], trimmedDescription: 'short' }).description,
    ).toBeTruthy();
    expect(buildPublishErrors({ ...base, missingRequired: ['price'] }).price).toBeUndefined();
    expect(
      buildPublishErrors({ ...base, missingRequired: ['price'], numericPrice: 0 }).price,
    ).toBeTruthy();
  });

  it('enforces the co-own floor: share count, share price, auth photos', () => {
    const errs = buildPublishErrors({ ...base, listingMode: 'co_own' });
    expect(errs.shareCount).toBeTruthy();
    expect(errs.sharePrice).toBeTruthy();
    expect(errs.authPhotos).toBeTruthy();
    const ok = buildPublishErrors({
      ...base,
      listingMode: 'co_own',
      shareCountInput: '4',
      sharePriceInput: '11.25',
      authPhotosLength: 2,
    });
    expect(ok.shareCount).toBeUndefined();
    expect(ok.sharePrice).toBeUndefined();
    expect(ok.authPhotos).toBeUndefined();
  });

  it('enforces a positive auction starting bid', () => {
    expect(buildPublishErrors({ ...base, listingMode: 'auction' }).startingBid).toBeTruthy();
    expect(
      buildPublishErrors({ ...base, listingMode: 'auction', startingBid: '0' }).startingBid,
    ).toBeTruthy();
    expect(
      buildPublishErrors({ ...base, listingMode: 'auction', startingBid: '5' }).startingBid,
    ).toBeUndefined();
  });
});

describe('evaluatePublishReady — the single publish-enable predicate', () => {
  const ready = {
    completeness: { canActivate: true },
    hasDescription: true,
    listingMode: 'sell_now' as ListingMode,
    hasValidPrice: true,
    hasValidStartingBid: false,
    hasValidShareCount: false,
    hasValidSharePrice: false,
    hasAuthPhotos: false,
  };

  it('requires activation completeness and the description floor', () => {
    expect(evaluatePublishReady(ready)).toBe(true);
    expect(evaluatePublishReady({ ...ready, completeness: { canActivate: false } })).toBe(false);
    expect(evaluatePublishReady({ ...ready, hasDescription: false })).toBe(false);
  });

  it('mode gates: sell_now needs a price, auction a bid, co_own price+shares+auth', () => {
    expect(evaluatePublishReady({ ...ready, hasValidPrice: false })).toBe(false);

    expect(
      evaluatePublishReady({ ...ready, listingMode: 'auction', hasValidStartingBid: true }),
    ).toBe(true);
    expect(evaluatePublishReady({ ...ready, listingMode: 'auction' })).toBe(false);

    expect(
      evaluatePublishReady({
        ...ready,
        listingMode: 'co_own',
        hasValidShareCount: true,
        hasValidSharePrice: true,
        hasAuthPhotos: true,
      }),
    ).toBe(true);
    // Auth photos are part of the co-own floor — not optional.
    expect(
      evaluatePublishReady({
        ...ready,
        listingMode: 'co_own',
        hasValidShareCount: true,
        hasValidSharePrice: true,
      }),
    ).toBe(false);
  });
});

describe('evaluateListingCompleteness — category-policy parity', () => {
  it('shoes require a size; home goods need neither brand nor size', () => {
    const shoeBase = {
      title: 'Trainers',
      description: 'worn twice',
      price: 30,
      category: 'women',
      subcategory: 'women-shoes',
      condition: 'Good',
      images: ['file:///a.jpg'],
    };
    expect(evaluateListingCompleteness(shoeBase).missingRequired).toContain('size');
    expect(evaluateListingCompleteness({ ...shoeBase, size: 'UK 6' }).canActivate).toBe(true);

    const home = evaluateListingCompleteness({
      title: 'Mug',
      description: 'stoneware',
      price: 4,
      category: 'home',
      condition: 'Good',
      images: ['file:///a.jpg'],
    });
    expect(home.missingRequired).not.toContain('brand');
    expect(home.missingRequired).not.toContain('size');
    expect(home.canActivate).toBe(true);
  });
});

/* ── Item 8: autofill taxonomy gating ──────────────────────────────────── */

let autofillResult: ReturnType<typeof useListingAutofill> | undefined;
function AutofillHarness({
  items,
  names,
}: {
  items: ListingMediaDraftItem[];
  names: readonly string[];
}) {
  autofillResult = useListingAutofill(items, { categoryNames: names });
  return null;
}

describe('useListingAutofill — filename heuristics gated through taxonomy', () => {
  let tree: TestRenderer.ReactTestRenderer | undefined;
  afterEach(() => {
    act(() => {
      tree?.unmount();
    });
    tree = undefined;
  });

  it('suggests a canonical category name when the guess matches the vocabulary', () => {
    act(() => {
      tree = TestRenderer.create(
        <AutofillHarness
          items={[mediaItem({ id: 'p', uri: 'file:///IMG_nike_dress.jpg', fileName: 'IMG_nike_dress.jpg' })]}
          names={['Women', 'Men', 'Home']}
        />,
      );
    });
    expect(autofillResult?.brand).toBe('Nike');
    expect(autofillResult?.category).toBe('Women');
    expect(autofillResult?.hasSuggestions).toBe(true);
  });

  it('never injects a non-taxonomy category string — unmatched guesses are skipped', () => {
    act(() => {
      tree = TestRenderer.create(
        <AutofillHarness
          items={[mediaItem({ id: 'p', uri: 'file:///nike_sneaker.jpg', fileName: 'nike_sneaker.jpg' })]}
          names={['Women', 'Men', 'Home']}
        />,
      );
    });
    // 'sneaker' → 'Sportswear' and 'nike' → 'Sportswear' both miss the
    // taxonomy vocabulary — the suggestion must not carry them.
    expect(autofillResult?.category).toBeNull();
    // The title uses the gated value too, so prose cannot smuggle it in.
    expect(autofillResult?.title).toBe('Nike item');
    expect(autofillResult?.title).not.toContain('Sportswear');
  });
});

/* ── Source-contract checks — wiring pure tests cannot see ─────────────── */

describe('F1 wiring contracts', () => {
  it('useSellDraftPersistence has no http-URI media fabrication; restore is typed', () => {
    const src = readSrc('../hooks/sell/useSellDraftPersistence.ts');
    // The defect: kind/source/status fabricated from `uri.startsWith('http')`
    // in a ternary. The only surviving mention is the doc comment naming the
    // removed behaviour — no expression may key on it.
    expect(src).not.toMatch(/startsWith\('http'\)\s*\?/);
    expect(src.match(/startsWith\('http'\)/g)).toHaveLength(1);
    expect(src).toContain('readSellDraft');
    expect(src).toContain('SELL_DRAFT_PERSIST_DEBOUNCE_MS');
  });

  it('useSellScreenActions does not pre-request camera permission', () => {
    const src = readSrc('../hooks/sell/useSellScreenActions.ts');
    expect(src).not.toContain('requestCameraPermissionsAsync');
  });

  it('useSellScreenData derives photos from mediaDraftItems — no parallel array', () => {
    const src = readSrc('../hooks/sell/useSellScreenData.ts');
    expect(src).toContain('derivePhotosFromMediaItems');
    expect(src).not.toContain('setPhotos');
  });

  it('useSellScreenForm exposes enhanceError + the hoisted i18n-keyed label builder', () => {
    const src = readSrc('../hooks/sell/useSellScreenForm.ts');
    expect(src).toContain('enhanceError');
    expect(src).toContain('LISTING_FIELD_LABEL_KEYS');
    // The render-scoped literal the audit flagged is gone.
    expect(src).not.toContain('fieldLabelMap');
  });

  it('useTagAutocomplete handles fetch failures (no unhandled rejection)', () => {
    const src = readSrc('../hooks/sell/useTagAutocomplete.ts');
    expect(src).toContain('.catch(');
  });

  it('DraftListing carries the typed taxonomy-id + auction + offer fields', () => {
    const src = readSrc('../store/useStore.ts');
    for (const needle of [
      'categoryId?: string',
      'subcategoryId?: string',
      'minOfferPct?: string',
      'acceptsOffers?: boolean',
      'sustainabilityTags?: string[]',
      'startingBid?: string',
      'reservePrice?: string',
      'auctionDurationHours?: number',
      'serverListingId?: string',
    ]) {
      expect(src).toContain(needle);
    }
  });

  it('every ListingFieldKey resolves a sell.form.fields.* key that exists in en.json', () => {
    const en = JSON.parse(readSrc('../i18n/locales/en.json')) as {
      sell: { form: { fields: Record<string, string>; ready: string; missing: string; suggested: string } };
    };
    for (const key of Object.values(LISTING_FIELD_LABEL_KEYS)) {
      expect(key).toMatch(/^form\.fields\./);
      const leaf = key.slice('form.fields.'.length);
      expect(en.sell.form.fields[leaf], `missing en.json sell.form.fields.${leaf}`).toBeTruthy();
    }
    expect(en.sell.form.ready).toBeTruthy();
    expect(en.sell.form.missing).toBeTruthy();
    expect(en.sell.form.suggested).toBeTruthy();
  });
});
