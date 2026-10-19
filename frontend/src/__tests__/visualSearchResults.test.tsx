import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * S20-01 / S20-02 — visual search result hook regressions.
 *
 * S20-01: resetResults (and image removal) must invalidate the in-flight
 * request — abort the controller AND advance the epoch — so a response from
 * the removed image can never repopulate results after reset.
 *
 * S20-02: when the client-side cache supplies the displayed set, the API's
 * retrieval claims (visualMatching / similarityMethod / queryScope / facet
 * counts) describe a DIFFERENT candidate set — provenance must travel with
 * the collection actually shown: explicit filter-only provenance.
 *
 * Both tests FAIL on the pre-fix hook: the old reset left the sequence
 * untouched (late resolve repopulated results), and the old fallback path
 * attached the API's visual/region claims to filter-matched cache rows.
 */

// ── Boundary mocks — the hook's only side-effecting imports. ─────────────
const visualSearchMock = vi.fn();
const requestMediaLibraryPermissionsMock = vi.fn();
const launchImageLibraryMock = vi.fn();
const showToastMock = vi.fn();
const hapticMock = {
  selection: vi.fn(),
  light: vi.fn(),
  medium: vi.fn(),
  warning: vi.fn(),
};

vi.mock('../services/listingsApi', () => ({
  visualSearch: (...args: unknown[]) => visualSearchMock(...args),
}));

vi.mock('expo-file-system/legacy', () => ({
  readAsStringAsync: vi.fn(() => Promise.resolve('')),
  EncodingType: { Base64: 'base64' },
}));

// Boundary mocks for useVisualSearchImage (H-4: gallery-pick contract).
vi.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: (...args: unknown[]) =>
    requestMediaLibraryPermissionsMock(...args),
  launchImageLibraryAsync: (...args: unknown[]) =>
    launchImageLibraryMock(...args),
  MediaTypeOptions: { Images: 'images' },
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => hapticMock,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: showToastMock }),
}));

// i18n initialises on import (expo-localization is mocked in setup.ts);
// the hook's t() calls must resolve to the real catalogue strings.
import '../i18n/i18n';

import { useVisualSearchResults } from '../hooks/visualsearch/useVisualSearchResults';
import { useVisualSearchImage } from '../hooks/visualsearch/useVisualSearchImage';
import type { Listing } from '../domain';
import type {
  VisualSearchRefinementGuides,
  VisualSearchResult } from '../services/listingsApi';
import type { VisualSearchFilterPayload } from '../components/visualsearch/visualSearchTypes';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const makeListing = (id: string): Listing => ({
  id,
  title: `Listing ${id}`,
  brand: 'Brand',
  size: 'M',
  condition: 'Good',
  price: 20,
  images: [`https://img/${id}.jpg`],
  likes: 0,
  sellerId: 'seller-1',
  category: 'tops',
  description: 'A listing',
});

let buildFilterPayloadMock: () => VisualSearchFilterPayload;
let filterCachedListingsMock: () => Listing[];
let onRetrievalGuidesMock: ((guides: VisualSearchRefinementGuides | null) => void) | undefined;
let latest: ReturnType<typeof useVisualSearchResults>;
let latestImage: ReturnType<typeof useVisualSearchImage>;

function Harness({ imageUri }: { imageUri: string | null }) {
  latest = useVisualSearchResults({
    imageUri,
    buildFilterPayload: buildFilterPayloadMock,
    filterCachedListings: filterCachedListingsMock,
    onRetrievalGuides: onRetrievalGuidesMock,
  });
  return null;
}

function ImageHarness() {
  latestImage = useVisualSearchImage();
  return null;
}

async function mount(imageUri: string | null) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Harness imageUri={imageUri} />);
  });
  return renderer;
}

beforeEach(() => {
  visualSearchMock.mockReset();
  requestMediaLibraryPermissionsMock.mockReset();
  launchImageLibraryMock.mockReset();
  showToastMock.mockReset();
  buildFilterPayloadMock = () => ({ sort: 'similarity', limit: 24 });
  filterCachedListingsMock = () => [];
  onRetrievalGuidesMock = undefined;
});

// ---------------------------------------------------------------------------
// S20-01 — reset invalidates the pending search
// ---------------------------------------------------------------------------

describe('useVisualSearchResults — S20-01 reset/race', () => {
  it('a response that resolves after resetResults must NOT repopulate results', async () => {
    const apiItem = makeListing('api-1');
    const pending = deferred<VisualSearchResult>();
    visualSearchMock.mockReturnValue(pending.promise);

    await mount('https://img.example/query.jpg');

    await act(async () => {
      // Start the search but do not await — the HTTP call stays in flight.
      void latest.runSearch();
      // Flush the readImageAsBase64 microtask so the request is dispatched.
      await Promise.resolve();
    });
    expect(latest.status).toBe('loading');

    await act(async () => {
      latest.resetResults();
    });
    expect(latest.status).toBe('idle');
    expect(latest.results).toEqual([]);

    // The removed image's response arrives AFTER the reset.
    await act(async () => {
      pending.resolve({
        listings: [apiItem] as VisualSearchResult['listings'],
        source: 'api',
        visualMatching: true,
        similarityMethod: 'heuristic_color_features',
        retrievalMeta: { method: 'heuristic', embedderConfigured: true, queryScope: 'whole_image' },
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(latest.status).toBe('idle');
    expect(latest.results).toEqual([]);
    expect(latest.facetCounts).toBeNull();
    expect(latest.visualMatching).toBe(false);
  });

  it('removing the image invalidates the pending search and clears all provenance', async () => {
    const pending = deferred<VisualSearchResult>();
    visualSearchMock.mockReturnValue(pending.promise);

    const renderer = await mount('https://img.example/query.jpg');
    await act(async () => {
      void latest.runSearch();
      await Promise.resolve();
    });
    expect(latest.status).toBe('loading');

    // "Remove photo" — imageUri becomes null while the request is in flight.
    await act(async () => {
      renderer.update(<Harness imageUri={null} />);
    });
    expect(latest.status).toBe('idle');
    expect(latest.results).toEqual([]);
    expect(latest.region).toBeNull();
    expect(latest.queryScope).toBeUndefined();

    await act(async () => {
      pending.resolve({
        listings: [makeListing('api-late')] as VisualSearchResult['listings'],
        source: 'api',
        visualMatching: true,
        similarityMethod: 'heuristic_color_features',
        retrievalMeta: { method: 'heuristic', embedderConfigured: true, queryScope: 'region' },
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(latest.status).toBe('idle');
    expect(latest.results).toEqual([]);
    expect(latest.queryScope).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// S20-02 — cached fallback carries filter-only provenance
// ---------------------------------------------------------------------------

describe('useVisualSearchResults — S20-02 fallback provenance', () => {
  it('cache-substituted results never inherit the API visual/region claims', async () => {
    const cached = makeListing('cached-1');
    filterCachedListingsMock = () => [cached];
    visualSearchMock.mockResolvedValue({
      // The API ran a REGION-scoped visual match and found nothing —
      // its claims describe the empty set it actually produced.
      listings: [],
      source: 'api',
      visualMatching: true,
      similarityMethod: 'heuristic_color_features',
      retrievalMeta: { method: 'heuristic', embedderConfigured: true, queryScope: 'region' },
      facets: {
        colors: [{ value: 'Red', count: 4 }],
        styles: [{ value: 'Vintage', count: 2 }],
      },
      note: 'Matched visually within the framed area.',
    } satisfies VisualSearchResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    // The displayed collection is the cached/filter-matched one…
    expect(latest.results).toEqual([cached]);
    // …so its provenance must be filter-only: no visual match claim, no
    // region scope, no facet counts that describe a different candidate set.
    expect(latest.visualMatching).toBe(false);
    expect(latest.similarityMethod).toBe('filter_only');
    expect(latest.queryScope).toBeUndefined();
    expect(latest.facetCounts).toBeNull();
    // 'partial' — the bannered "some results from your saved data" state,
    // never a silent swap that reads as the visual match that ran.
    expect(latest.status).toBe('partial');
    expect(latest.honestNoteText).toBe(
      'Showing matches from your category, brand, and description filters.');
  });

  it('API results keep their real provenance untouched', async () => {
    const apiItem = makeListing('api-1');
    visualSearchMock.mockResolvedValue({
      listings: [apiItem],
      source: 'api',
      visualMatching: true,
      similarityMethod: 'heuristic_color_features',
      retrievalMeta: { method: 'heuristic', embedderConfigured: true, queryScope: 'region' },
      facets: {
        colors: [{ value: 'Red', count: 4 }],
        styles: [{ value: 'Vintage', count: 2 }],
      },
    } satisfies VisualSearchResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    expect(latest.results).toEqual([apiItem]);
    expect(latest.visualMatching).toBe(true);
    expect(latest.similarityMethod).toBe('heuristic_color_features');
    expect(latest.queryScope).toBe('region');
    expect(latest.facetCounts).toEqual({
      colors: { Red: 4 },
      styles: { Vintage: 2 },
    });
    expect(latest.status).toBe('populated');
  });
});

// ---------------------------------------------------------------------------
// W34 — per-item matchMethod, embedding coverage, matchCount, guides
// ---------------------------------------------------------------------------

describe('useVisualSearchResults — W34 retrieval disclosures', () => {
  it('surfaces embedding coverage, per-item provenance, matchCount and guides', async () => {
    const items = [makeListing('api-1'), makeListing('api-2'), makeListing('api-3')];
    const onGuides = vi.fn();
    onRetrievalGuidesMock = onGuides;
    const guides = {
      categories: [{ value: 'Jackets', count: 9 }],
      brands: [{ value: 'Barbour', count: 4 }],
      colors: [{ value: 'Black', count: 6 }],
    };
    visualSearchMock.mockResolvedValue({
      listings: items,
      source: 'api',
      visualMatching: true,
      similarityMethod: 'media_embedding',
      retrievalMeta: {
        method: 'media_embedding',
        embedderConfigured: true,
        queryScope: 'whole_image',
      },
      matchCount: 132,
      matchMethodById: {
        'api-1': 'media_embedding',
        'api-2': 'heuristic_color_features',
        'api-3': 'filter_only',
      },
      embeddingRanking: { status: 'scored', scoredCandidates: 12, candidateCount: 60 },
      refinementGuides: guides,
      note: 'Results ranked by stored image embeddings blended with colour similarity — 12 of 60 candidates have embeddings; the rest keep their heuristic rank.',
    } satisfies VisualSearchResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    expect(latest.results).toEqual(items);
    // Coverage comes from embeddingRanking — not parsed out of the note.
    expect(latest.coverageText).toBe('12 of 60 items scored by visual match');
    // Per-item truth under the pool-level 'media_embedding' claim: one
    // heuristic item and one filter-only item among the displayed set.
    expect(latest.provenanceText).toBe(
      '1 item by colour-match estimate · 1 item matched on filters only');
    // Full-scope total rides through for the "N of M items" kicker.
    expect(latest.matchCount).toBe(132);
    // The pool's refinement guides reach the filters hook verbatim.
    expect(onGuides).toHaveBeenCalledWith(guides);
    // The method line stays short — the coverage line carries the
    // fraction, so the note's "12 of 60" prose isn't restated.
    expect(latest.honestNoteText).toBe(
      'Results matched by image embeddings blended with colour similarity.');
    expect(latest.status).toBe('populated');
  });

  it('a cached substitution drops every API disclosure and clears the guides', async () => {
    const cached = makeListing('cached-1');
    filterCachedListingsMock = () => [cached];
    const onGuides = vi.fn();
    onRetrievalGuidesMock = onGuides;
    visualSearchMock.mockResolvedValue({
      // The API scored an embedding-ranked pool — but produced no items,
      // so the cache supplies the displayed set. Its disclosures describe
      // a different collection and must not travel with it (S20-02).
      listings: [],
      source: 'api',
      visualMatching: true,
      similarityMethod: 'media_embedding',
      matchCount: 40,
      matchMethodById: { 'api-x': 'media_embedding' },
      embeddingRanking: { status: 'scored', scoredCandidates: 5, candidateCount: 40 },
      refinementGuides: {
        categories: [{ value: 'Jackets', count: 3 }],
        brands: [],
        colors: [],
      },
    } satisfies VisualSearchResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    expect(latest.results).toEqual([cached]);
    expect(latest.coverageText).toBeUndefined();
    expect(latest.provenanceText).toBeUndefined();
    expect(latest.matchCount).toBeUndefined();
    expect(onGuides).toHaveBeenLastCalledWith(null);
    expect(latest.status).toBe('partial');
  });

  it('discloses filter-only items inside a heuristic pool', async () => {
    const items = [makeListing('api-1'), makeListing('api-2'), makeListing('api-3')];
    visualSearchMock.mockResolvedValue({
      listings: items,
      source: 'api',
      visualMatching: true,
      similarityMethod: 'heuristic_color_features',
      matchMethodById: {
        'api-1': 'heuristic_color_features',
        'api-2': 'filter_only',
        'api-3': 'filter_only',
      },
    } satisfies VisualSearchResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    // Two displayed items were never colour-scored — they surfaced on the
    // shared filters alone, and the quiet line says so.
    expect(latest.provenanceText).toBe('2 items matched on filters only');
    expect(latest.coverageText).toBeUndefined();
    expect(latest.honestNoteText).toBe(
      'Results matched by colour similarity (heuristic, not AI).');
  });

  it('a skipped embedding leg adds no coverage line', async () => {
    visualSearchMock.mockResolvedValue({
      listings: [makeListing('api-1')],
      source: 'api',
      visualMatching: true,
      similarityMethod: 'heuristic_color_features',
      // Region-scoped queries skip the embedding leg — the honest
      // "heuristic" method note already covers it; no coverage line.
      embeddingRanking: {
        status: 'skipped_region_scope',
        scoredCandidates: 0,
        candidateCount: 30,
      },
    } satisfies VisualSearchResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    expect(latest.coverageText).toBeUndefined();
    expect(latest.provenanceText).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// H-4 — regions[] contract shape + objectIndex provenance
// ---------------------------------------------------------------------------

describe('useVisualSearchResults — H-4 regions contract', () => {
  const populatedResult = {
    listings: [makeListing('api-1')],
    source: 'api',
    visualMatching: true,
    similarityMethod: 'heuristic_color_features',
    retrievalMeta: { method: 'heuristic', embedderConfigured: true, queryScope: 'region' },
  } satisfies VisualSearchResult;

  it('sends the confirmed frame as regions: [region], never the singular field', async () => {
    visualSearchMock.mockResolvedValue(populatedResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    // Whole-image baseline: no region fields on the wire at all.
    const firstCall = visualSearchMock.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(firstCall.regions).toBeUndefined();
    expect(firstCall.region).toBeUndefined();

    const region = { x: 0.1, y: 0.2, width: 0.5, height: 0.4 };
    await act(async () => {
      latest.applyRegion(region);
    });
    // applyRegion re-runs immediately once results are showing.
    const cropCall = visualSearchMock.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(cropCall.regions).toEqual([region]);
    expect(cropCall.region).toBeUndefined();
    expect(latest.region).toEqual(region);

    // Clearing back to whole image drops the field — the backend treats
    // an absent/empty regions array as whole-image, and we never send
    // a synthesised frame.
    await act(async () => {
      latest.applyRegion(null);
    });
    const clearedCall = visualSearchMock.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(clearedCall.regions).toBeUndefined();
  });

  it('forwards the single-select facet fields verbatim — no union arrays while the UI is single-select', async () => {
    buildFilterPayloadMock = () => ({
      query: 'trench coat',
      category: 'Outerwear',
      brand: 'Barbour',
      facets: { color: 'Beige', style: 'Vintage' },
      sort: 'similarity',
      limit: 48,
    });
    visualSearchMock.mockResolvedValue(populatedResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    const call = visualSearchMock.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(call.category).toBe('Outerwear');
    expect(call.brand).toBe('Barbour');
    expect(call.facets).toEqual({ color: 'Beige', style: 'Vintage' });
    // The union fields are reserved for per-object multi-select — the
    // mobile refinement state holds single selections, so nothing
    // fabricates a plural field the user never chose.
    expect(call.categories).toBeUndefined();
    expect(call.brands).toBeUndefined();
    expect((call.facets as Record<string, unknown>).colors).toBeUndefined();
  });

  it('surfaces secondary-object attribution as quiet provenance when the backend emits objectIndex', async () => {
    const items = [makeListing('api-1'), makeListing('api-2')];
    visualSearchMock.mockResolvedValue({
      listings: items,
      source: 'api',
      visualMatching: true,
      similarityMethod: 'heuristic_color_features',
      matchMethodById: {
        'api-1': 'heuristic_color_features',
        'api-2': 'heuristic_color_features',
      },
      // Backend only emits objectIndex for multi-object requests — here
      // api-2's best score came from the second framed object.
      objectIndexById: { 'api-1': 0, 'api-2': 1 },
    } satisfies VisualSearchResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    expect(latest.provenanceText).toBe('1 item matched a secondary framed object');
  });

  it('objectIndex 0 (primary object) produces no attribution line', async () => {
    visualSearchMock.mockResolvedValue({
      listings: [makeListing('api-1')],
      source: 'api',
      visualMatching: true,
      similarityMethod: 'heuristic_color_features',
      matchMethodById: { 'api-1': 'heuristic_color_features' },
      objectIndexById: { 'api-1': 0 },
    } satisfies VisualSearchResult);

    await mount('https://img.example/query.jpg');
    await act(async () => {
      await latest.runSearch();
    });

    expect(latest.provenanceText).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// H-4 — gallery pick keeps the native aspect (no forced 1:1 crop)
// ---------------------------------------------------------------------------

describe('useVisualSearchImage — H-4 native-aspect gallery pick', () => {
  it('launches the library without allowsEditing/aspect so the full frame reaches the cropper', async () => {
    requestMediaLibraryPermissionsMock.mockResolvedValue({ granted: true });
    launchImageLibraryMock.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///gallery-photo.jpg' }],
    });

    await act(async () => {
      TestRenderer.create(<ImageHarness />);
    });
    await act(async () => {
      await latestImage.openGallery();
    });

    expect(launchImageLibraryMock).toHaveBeenCalledTimes(1);
    const options = launchImageLibraryMock.mock.calls[0][0] as Record<string, unknown>;
    expect(options).not.toHaveProperty('allowsEditing');
    expect(options).not.toHaveProperty('aspect');
    expect(options.mediaTypes).toBe('images');
    expect(options.quality).toBe(0.92);
    expect(latestImage.imageUri).toBe('file:///gallery-photo.jpg');
  });

  it('still reports a permission denial without launching the picker', async () => {
    requestMediaLibraryPermissionsMock.mockResolvedValue({ granted: false });

    await act(async () => {
      TestRenderer.create(<ImageHarness />);
    });
    await act(async () => {
      await latestImage.openGallery();
    });

    expect(launchImageLibraryMock).not.toHaveBeenCalled();
    expect(showToastMock).toHaveBeenCalledWith('Photo library access required', 'error');
  });
});
