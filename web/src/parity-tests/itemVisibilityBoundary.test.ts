import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The web product page's visibility boundary.
 *
 * Two halves, because the defect this guards lives in the gap between them:
 * the backend answers a listing a reader cannot be shown with **403 + a reason
 * code**, and a client that cannot carry that reason ends up printing
 * "This item doesn't exist" about an item another buyer is checking out, or
 * offering a retry that cannot change the answer.
 *
 * The resolver half asserts the verdicts the route may reach. The copy half
 * asserts that every reason the vocabulary can name resolves to real words in
 * all 13 catalogues — the failure mode being a ported path dropped from
 * `web/scripts/sync-locales.mjs`, which on this client renders the key itself.
 */

const listingService = vi.hoisted(() => ({ fetchListingById: vi.fn() }));
vi.mock('@/lib/api/services/listings', () => ({
  fetchListingById: listingService.fetchListingById,
}));

// Resolved when `lib/api/client` is first imported, which is below.
vi.stubEnv('NEXT_PUBLIC_DATA_MODE', 'live');

type ServerModule = typeof import('@/lib/api/server');
type HttpModule = typeof import('@/lib/api/http');

let server: ServerModule;
let ApiRequestError: HttpModule['ApiRequestError'];

beforeAll(async () => {
  server = await import('@/lib/api/server');
  ApiRequestError = (await import('@/lib/api/http')).ApiRequestError;
});

beforeEach(() => listingService.fetchListingById.mockReset());

/** `cache()` dedupes; every case asks for its own listing so none inherits another's verdict. */
let idSeq = 0;
const nextId = () => `visibility-case-${(idSeq += 1)}`;

describe('listing route resolution', () => {
  it('names the reason a non-viewable listing was refused for', async () => {
    const id = nextId();
    listingService.fetchListingById.mockRejectedValueOnce(
      new ApiRequestError('Request failed (403)', 403, {
        ok: false,
        error: 'This listing is on hold for another checkout.',
        code: 'LISTING_ON_HOLD',
      }),
    );
    expect(await server.resolveListingForRoute(id)).toEqual({
      status: 'notViewable',
      reason: 'LISTING_ON_HOLD',
    });
  });

  it('keeps a 403 with an unreadable reason a state of the item, with no invented cause', async () => {
    const id = nextId();
    listingService.fetchListingById.mockRejectedValueOnce(
      new ApiRequestError('Request failed (403)', 403, { ok: false, error: 'Forbidden' }),
    );
    expect(await server.resolveListingForRoute(id)).toMatchObject({
      status: 'notViewable',
      reason: null,
    });
  });

  it('rejects a reason code the shared vocabulary does not recognise rather than mapping it anyway', async () => {
    const id = nextId();
    listingService.fetchListingById.mockRejectedValueOnce(
      new ApiRequestError('Request failed (403)', 403, { ok: false, code: 'SOMETHING_NEW' }),
    );
    const resolution = await server.resolveListingForRoute(id);
    expect(resolution.status).toBe('notViewable');
    if (resolution.status !== 'notViewable') return;
    expect(resolution.reason).toBeNull();
  });

  it('treats a 404 as the definitive miss it is', async () => {
    const id = nextId();
    listingService.fetchListingById.mockRejectedValueOnce(
      new ApiRequestError('Request failed (404)', 404, { ok: false }),
    );
    expect(await server.resolveListingForRoute(id)).toEqual({ status: 'missing' });
  });

  it.each([500, 401, 429])('leaves a %s for the authenticated client to decide', async (status) => {
    const id = nextId();
    listingService.fetchListingById.mockRejectedValueOnce(
      new ApiRequestError(`Request failed (${status})`, status, { ok: false }),
    );
    expect(await server.resolveListingForRoute(id)).toEqual({ status: 'unresolvable' });
  });

  it('does not turn a transport failure into a verdict about the listing', async () => {
    const id = nextId();
    listingService.fetchListingById.mockRejectedValueOnce(new Error('fetch failed'));
    expect(await server.resolveListingForRoute(id)).toEqual({ status: 'unresolvable' });
  });

  it('resolves the row when the reader may be shown it', async () => {
    const id = nextId();
    const listing = { id, title: 'Wool overcoat' };
    listingService.fetchListingById.mockResolvedValueOnce(listing);
    const resolution = await server.resolveListingForRoute(id);
    expect(resolution.status).toBe('resolved');
    if (resolution.status !== 'resolved') return;
    expect(resolution.value).toBe(listing);
  });
});

describe('a client-side read of the same listing', () => {
  const model = () => import('@/components/pdp/listingNotAvailableModel');

  it('sorts a 403 apart from a failed request instead of retrying both', async () => {
    const { classifyListingLoadError } = await model();
    const refused = new ApiRequestError('Request failed (403)', 403, { code: 'LISTING_IN_AUCTION' });
    expect(classifyListingLoadError(refused)).toEqual({
      kind: 'notViewable',
      reason: 'LISTING_IN_AUCTION',
    });
    expect(classifyListingLoadError(new ApiRequestError('Request failed (503)', 503))).toEqual({
      kind: 'loadFailed',
    });
    expect(classifyListingLoadError(new Error('offline'))).toEqual({ kind: 'loadFailed' });
  });

  it('claims only a removed listing is gone from the market', async () => {
    const { listingIsRemoved } = await model();
    expect(listingIsRemoved('LISTING_REMOVED')).toBe(true);
    expect(listingIsRemoved('LISTING_ON_HOLD')).toBe(false);
    expect(listingIsRemoved('LISTING_PAUSED')).toBe(false);
    expect(listingIsRemoved(null)).toBe(false);
  });
});

describe('the words a non-viewable listing gets', () => {
  const model = () => import('@/components/pdp/listingNotAvailableModel');
  const i18n = () => import('@/lib/i18n/locales');

  it('names every reason the shared vocabulary can produce', async () => {
    const [{ listingNotAvailableCopy }, { LISTING_VISIBILITY_REASON_VALUES }, { translate, LOCALES }] =
      await Promise.all([
        model(),
        import('../../../packages/domain/listingCapabilities'),
        i18n(),
      ]);
    const codes = LOCALES.map((meta) => meta.code);

    for (const reason of LISTING_VISIBILITY_REASON_VALUES) {
      const copy = listingNotAvailableCopy(reason);
      for (const code of codes) {
        const title = translate(code, copy.titleKey);
        const body = translate(code, copy.bodyKey);
        // `translate` echoes the key when the catalogue has no entry: an echoed
        // key is the page printing its own internal address to the reader.
        expect(title, `${code} ${copy.titleKey}`).not.toBe(copy.titleKey);
        expect(body, `${code} ${copy.bodyKey}`).not.toBe(copy.bodyKey);
        expect(title.trim().length).toBeGreaterThan(0);
        expect(body.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('uses the cause the backend named instead of a generic fallback', async () => {
    const [{ listingNotAvailableCopy }, { LISTING_VISIBILITY_REASONS }] = await Promise.all([
      model(),
      import('../../../packages/domain/listingCapabilities'),
    ]);
    const explanationByReason: Record<string, string> = {
      [LISTING_VISIBILITY_REASONS.onHold]: 'listing.status.reserved.explanation',
      [LISTING_VISIBILITY_REASONS.inAuction]: 'listing.status.inAuction.explanation',
      [LISTING_VISIBILITY_REASONS.scheduled]: 'listing.status.scheduled.explanation',
      [LISTING_VISIBILITY_REASONS.underReview]: 'listing.status.risk_pending.explanation',
    };
    for (const [reason, bodyKey] of Object.entries(explanationByReason)) {
      const copy = listingNotAvailableCopy(reason as never);
      expect(copy.bodyKey).toBe(bodyKey);
    }
  });

  it('does not invent a cause when the state is unknown', async () => {
    const [{ listingNotAvailableCopy, UNCLASSIFIED_NOT_AVAILABLE }, { LISTING_VISIBILITY_REASONS }] =
      await Promise.all([
        model(),
        import('../../../packages/domain/listingCapabilities'),
      ]);
    expect(listingNotAvailableCopy(LISTING_VISIBILITY_REASONS.notPublic)).toEqual(
      UNCLASSIFIED_NOT_AVAILABLE,
    );
    expect(listingNotAvailableCopy(null)).toEqual(UNCLASSIFIED_NOT_AVAILABLE);
  });

  it('resolves the reserved state in the reader’s language, not the page’s', async () => {
    const { listingNotAvailableCopy } = await model();
    const { translate } = await i18n();
    const copy = listingNotAvailableCopy('LISTING_ON_HOLD');
    const english = translate('en', copy.titleKey);
    const german = translate('de', copy.titleKey);
    expect(english).toBe('Reserved');
    expect(german).not.toBe(english);
    expect(german.length).toBeGreaterThan(0);
  });
});
