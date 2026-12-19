/**
 * sellMediaSelectionUpload — the sell composer's upload queue starts at
 * SELECTION, not at publish (wave 85, upload-pipeline robustness).
 *
 * Before this change the photo bytes only moved inside executePublication:
 * a seller who picked 5 photos, filled the form, and tapped Publish paid the
 * full upload latency at tap time, and any failure surfaced only then. The
 * queue grammar (MediaUploadQueue's durable snapshot/revive + per-item
 * states) already existed — what was missing was the trigger.
 *
 * Locked here:
 *   - picking from the library enqueues the validated assets and starts the
 *     queue (bytes upload while the seller edits);
 *   - camera capture does the same;
 *   - co_own mode does NOT pre-upload — that publish redirects to
 *     CreateCoOwn, which builds from `authPhotos` URIs; this queue's bytes
 *     would never be referenced;
 *   - removing a photo drops its queue record (an in-flight upload for a
 *     removed photo is aborted, not finished into an orphan);
 *   - a crop that replaces the URI drops the stale queue record and enqueues
 *     the new bytes — otherwise publish would attach the pre-crop image the
 *     queue still holds as 'uploaded' for the same id;
 *   - a retry the queue refuses states the recovery honestly instead of a
 *     silent warning haptic.
 */
import React, { useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const storeState = {
    sellDraft: {} as Record<string, unknown>,
    updateSellDraft: vi.fn(),
    clearSellDraft: vi.fn(),
  };
  return {
    storeState,
    executePublication: vi.fn(),
    patchListingOnApi: vi.fn(),
    fetchListingByIdFromApi: vi.fn(),
    show: vi.fn(),
    launchImageLibraryAsync: vi.fn(),
    requestMediaLibraryPermissionsAsync: vi.fn(),
  };
});

vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: typeof mocks.storeState) => unknown) =>
    selector(mocks.storeState),
}));
vi.mock('../services/listingPublication', () => ({
  executePublication: mocks.executePublication,
}));
vi.mock('../services/listingsApi', () => ({
  patchListingOnApi: mocks.patchListingOnApi,
  fetchListingByIdFromApi: mocks.fetchListingByIdFromApi,
}));
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: mocks.show }),
}));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../analytics', () => ({
  track: vi.fn(),
  trackFunnelStep: vi.fn(),
}));
vi.mock('../utils/haptics', () => ({
  haptics: { tap: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('expo-image-picker', () => ({
  MediaTypeOptions: { Images: 'images', Videos: 'videos', All: 'all' },
  launchImageLibraryAsync: mocks.launchImageLibraryAsync,
  requestMediaLibraryPermissionsAsync: mocks.requestMediaLibraryPermissionsAsync,
}));
// The media spec is fetched once per mount from GET /uploads/policy; the
// pinned fallback (mirrors the server defaults) is what these tests run on.
vi.mock('../services/listingMediaSpec', () => {
  const spec = {
    maxCount: 10,
    recommendedPhotoCount: 3,
    maxImageSizeBytes: 20 * 1024 * 1024,
    maxVideoSizeBytes: 100 * 1024 * 1024,
    maxVideoDurationMs: 60_000,
    minImageWidth: 200,
    minImageHeight: 200,
    acceptedTypes: new Set(['image/jpeg', 'image/png', 'image/webp']),
    coachingMinImageShortSide: 0,
  };
  return {
    getListingMediaSpec: vi.fn(async () => spec),
    resolveListingMediaSpec: () => spec,
    pickerMediaKindFilter: () => 'images',
    specValidationOptions: () => ({}),
  };
});

import { useSellScreenActions } from '../hooks/sell/useSellScreenActions';
import type { SellScreenActionsResult } from '../hooks/sell/useSellScreenActions';
import type { SellScreenDataResult } from '../hooks/sell/useSellScreenData';
import type { SellScreenFormResult } from '../hooks/sell/useSellScreenForm';
import type { MediaUploadQueue } from '../services/mediaUploadQueue';
import type { ListingMediaDraftItem } from '../utils/mediaUploadAsset';

type FakeQueue = {
  addAssets: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  retryItem: ReturnType<typeof vi.fn>;
  removeItem: ReturnType<typeof vi.fn>;
  /** Call-order log so the add-then-start ordering can be asserted. */
  calls: string[];
};

function makeQueue(): FakeQueue {
  const calls: string[] = [];
  return {
    calls,
    addAssets: vi.fn(async () => {
      calls.push('addAssets');
      return [];
    }),
    start: vi.fn(() => {
      calls.push('start');
    }),
    retryItem: vi.fn(() => true),
    removeItem: vi.fn(() => true),
  };
}

const setErrorMsg = vi.fn();
const setErrors = vi.fn();
const setPickerMode = vi.fn();
const setAutofillDismissed = vi.fn();
const setTagSuggestions = vi.fn();
const setTagSuggestionsVisible = vi.fn();

/** A draft item in the shape appendPhotoAsset produces. */
function draftItem(over: Partial<ListingMediaDraftItem> = {}): ListingMediaDraftItem {
  return {
    id: 'asset-1',
    uri: 'file:///dcim/pic.jpg',
    kind: 'image',
    source: 'local',
    fileName: 'pic.jpg',
    mimeType: 'image/jpeg',
    status: 'draft',
    ...over,
  };
}

/**
 * Mount harness — owns the real `mediaDraftItems` state (the append/limit
 * logic runs through functional updaters) and exposes the actions result.
 * The data/form contexts are fakes: only the fields the actions hook
 * actually touches are meaningful; the rest are inert placeholders so the
 * hook's contract types stay satisfied at the call boundary.
 */
function mountActions(options: {
  queue?: FakeQueue;
  initialItems?: ListingMediaDraftItem[];
  listingMode?: 'sell_now' | 'auction' | 'co_own';
} = {}): {
  actions: () => SellScreenActionsResult;
  queue: FakeQueue;
} {
  const queue = options.queue ?? makeQueue();
  let latestActions: SellScreenActionsResult | null = null;

  const Harness = () => {
    const [mediaDraftItems, setMediaDraftItems] = useState<ListingMediaDraftItem[]>(
      options.initialItems ?? [],
    );
    const values = {
      title: 'Wool coat',
      desc: 'Barely worn',
      price: '45',
      originalPrice: '',
      minOfferPct: '',
      acceptsOffers: true,
      tags: [],
      sustainabilityTags: [],
      tagInput: '',
      category: '',
      subcategory: '',
      brand: '',
      size: '',
      condition: '',
      shippingMethod: null,
      shippingPayer: null,
      shippingSheetOpen: false,
      dispatchDays: null,
      deliveryEstimate: null,
      localPickup: false,
      returnPolicy: null,
      listingMode: options.listingMode ?? 'sell_now',
      coOwnEnabled: options.listingMode === 'co_own',
      shareCountInput: '',
      sharePriceInput: '',
      offeringWindowHours: 24,
      authPhotos: [],
      startingBid: '',
      reservePrice: '',
      auctionDurationHours: 24,
      attributes: undefined,
      scheduledAt: '',
    };
    const noop = () => undefined;
    const setters = new Proxy({} as Record<string, unknown>, {
      get: () => noop,
    });
    const data = {
      navigation: { navigate: vi.fn(), replace: vi.fn(), goBack: vi.fn() },
      updateSellDraft: vi.fn(),
      currentUser: { id: 'seller-1' },
      values,
      setters,
      tagSuggestions: [],
      tagSuggestionsVisible: false,
      setTagSuggestionsVisible,
      setTagSuggestions,
      photos: mediaDraftItems.map((m) => m.uri),
      mediaDraftItems,
      setMediaDraftItems,
      uploadQueueRef: { current: queue as unknown as MediaUploadQueue },
      queueState: { items: [], inProgress: false, completedCount: 0, failedCount: 0, totalCount: 0 },
      errors: {},
      setErrors,
      errorMsg: null,
      setErrorMsg,
      pickerMode: null,
      setPickerMode,
      autofillSuggestion: { title: '', brand: '', category: '' },
      autofillDismissed: false,
      setAutofillDismissed,
      draftSavedVisible: false,
      currency: { currencyCode: 'GBP' },
      currencySymbol: '£',
      isOffline: false,
      isConnected: true,
      showToast: mocks.show,
      sellerTrust: undefined,
      soldComps: { listings: [] },
      pickerTaxonomy: { category: [], subcategory: [], brand: [], size: [], condition: [] },
      categoryNodes: [],
      aiListingAssistEnabled: false,
      hasDraftContent: false,
    };
    const form = {
      completeness: { canActivate: true, missingRequired: [], missingRecommended: [] },
      publishReady: true,
    };
    latestActions = useSellScreenActions({
      data: data as unknown as SellScreenDataResult,
      form: form as unknown as SellScreenFormResult,
    });
    return null;
  };

  // The harness instance is only a mount vehicle — the assertions drive the
  // captured actions result, not the render output.
  act(() => {
    TestRenderer.create(React.createElement(Harness));
  });

  return {
    actions: () => {
      if (!latestActions) throw new Error('harness did not mount');
      return latestActions;
    },
    queue,
  };
}

const pickerAsset = (uri: string, fileName: string) => ({
  uri,
  fileName,
  mimeType: 'image/jpeg',
  width: 800,
  height: 600,
  fileSize: 2048,
  duration: undefined,
});

describe('sell composer — selection starts the upload queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true });
  });

  it('picking from the library enqueues the validated assets and starts the queue', async () => {
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [pickerAsset('file:///dcim/a.jpg', 'a.jpg'), pickerAsset('file:///dcim/b.jpg', 'b.jpg')],
    });
    const harness = mountActions();

    await act(async () => {
      await harness.actions().handlePickFromLibrary();
    });
    // Let the addAssets().then(start) chain flush.
    await act(async () => {
      await Promise.resolve();
    });

    expect(harness.queue.addAssets).toHaveBeenCalledTimes(1);
    const added = harness.queue.addAssets.mock.calls[0][0] as Array<{ uri: string }>;
    expect(added).toHaveLength(2);
    expect(added.map((a) => a.uri)).toEqual(['file:///dcim/a.jpg', 'file:///dcim/b.jpg']);
    expect(harness.queue.start).toHaveBeenCalledTimes(1);
    // Order matters: the queue must hold the assets before the loop starts.
    expect(harness.queue.calls).toEqual(['addAssets', 'start']);
  });

  it('camera capture enqueues the captured assets and starts the queue', async () => {
    const harness = mountActions();

    await act(async () => {
      harness.actions().handleCameraCapture(['file:///dcim/capture.jpg']);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(harness.queue.addAssets).toHaveBeenCalledTimes(1);
    const added = harness.queue.addAssets.mock.calls[0][0] as Array<{ uri: string; kind: string }>;
    expect(added).toHaveLength(1);
    expect(added[0].uri).toBe('file:///dcim/capture.jpg');
    expect(harness.queue.start).toHaveBeenCalledTimes(1);
  });

  it('co_own mode does not pre-upload — its publish builds from auth-photo URIs', async () => {
    mocks.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [pickerAsset('file:///dcim/a.jpg', 'a.jpg')],
    });
    const harness = mountActions({ listingMode: 'co_own' });

    await act(async () => {
      await harness.actions().handlePickFromLibrary();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(harness.queue.addAssets).not.toHaveBeenCalled();
    expect(harness.queue.start).not.toHaveBeenCalled();
  });

  it('removing a photo drops its queue record — an in-flight upload is aborted, not finished into an orphan', async () => {
    const harness = mountActions({ initialItems: [draftItem()] });

    await act(async () => {
      harness.actions().removeItem('asset-1');
    });

    expect(harness.queue.removeItem).toHaveBeenCalledWith('asset-1');
  });

  it('a crop that replaces the URI drops the stale record and enqueues the new bytes', async () => {
    const harness = mountActions({
      initialItems: [
        draftItem({ status: 'uploaded', publicUrl: 'https://cdn.example.test/precrop.jpg' }),
      ],
    });

    await act(async () => {
      harness.actions().handleTransformItem('asset-1', {
        uri: 'file:///dcim/cropped.jpg',
        width: 400,
        height: 300,
        focalPoint: { x: 0.5, y: 0.5 },
      });
    });
    await act(async () => {
      await Promise.resolve();
    });

    // The queue's record for the id still points at the pre-crop file and
    // addAssets would skip an 'uploaded' id — the record must go first.
    expect(harness.queue.removeItem).toHaveBeenCalledWith('asset-1');
    expect(harness.queue.addAssets).toHaveBeenCalledTimes(1);
    const added = harness.queue.addAssets.mock.calls[0][0] as Array<{ id: string; uri: string }>;
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ id: 'asset-1', uri: 'file:///dcim/cropped.jpg' });
    expect(harness.queue.start).toHaveBeenCalledTimes(1);
  });

  it('a focal-only edit leaves the queue record untouched', async () => {
    const harness = mountActions({
      initialItems: [draftItem({ status: 'uploaded', publicUrl: 'https://cdn.example.test/pic.jpg' })],
    });

    await act(async () => {
      harness.actions().handleTransformItem('asset-1', {
        uri: 'file:///dcim/pic.jpg',
        focalPoint: { x: 0.2, y: 0.3 },
      });
    });

    expect(harness.queue.removeItem).not.toHaveBeenCalled();
    expect(harness.queue.addAssets).not.toHaveBeenCalled();
  });

  it('a retry the queue refuses states the recovery honestly instead of failing silently', async () => {
    const queue = makeQueue();
    queue.retryItem.mockReturnValue(false);
    const harness = mountActions({ queue, initialItems: [draftItem({ status: 'failed' })] });

    await act(async () => {
      harness.actions().handleRetryItem('asset-1');
    });

    expect(queue.retryItem).toHaveBeenCalledWith('asset-1');
    expect(setErrorMsg).toHaveBeenCalledTimes(1);
    const msg = setErrorMsg.mock.calls[0][0] as string;
    expect(msg).toContain("can't be re-uploaded");
    expect(msg).toContain('pick a fresh copy');
  });

  it('a retry the queue accepts resets the item without an error message', async () => {
    const harness = mountActions({ initialItems: [draftItem({ status: 'failed' })] });

    await act(async () => {
      harness.actions().handleRetryItem('asset-1');
    });

    expect(setErrorMsg).not.toHaveBeenCalled();
  });
});