/**
 * liveHostTermsParity.test.ts — item 6 (sub-wave 1): the host's per-lot
 * money configuration and the show's bidding window, ported from the
 * native setup phase (commit 6f6d2873c). Before this wave the web
 * schedule call carried NO buy-now/reserve terms and the host always
 * opened at the fixed 60s window — every web-hosted lot was auction-only
 * and the buy-now hammer could never fire.
 *
 * Pinned here:
 *   1. The validation ladder is the native one, rule for rule (buy-now
 *      above the listing price, reserve at or above it, reserve at or
 *      below buy-now) — source-scanned against
 *      frontend/src/hooks/livestream/liveLotConfig.ts and exercised
 *      behaviorally against the ported module.
 *   2. The window presets and the historical 60s fallback are byte-ported.
 *   3. scheduleStreamLot carries the terms as minor units when the host
 *      set them and stays byte-identical to the historical payload when
 *      it didn't (absence is a real signal — auction-only).
 *   4. The host's open sends the configured window as durationSeconds,
 *      falling back to the historical default only when no window was
 *      configured (the schedule stores none server-side).
 *   5. The host panel states the lot's terms before the hammer,
 *      fail-closed from the lot aggregate.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', () => ({
  fetchJson: transport.fetchJson,
  parseApiError: (_error: unknown, fallback = 'Request failed') => ({ message: fallback }),
  ApiRequestError: class ApiRequestError extends Error {},
}));

import {
  buildLiveSellerLotSetup,
  EMPTY_LOT_MONEY_CONFIG,
  FALLBACK_LOT_WINDOW_SECONDS,
  LIVE_LOT_WINDOW_PRESETS_SECONDS,
  parseMoneyInput,
  readConfiguredLotWindow,
  validateLiveLotTerms,
} from '@/components/livehost/liveLotTerms';
import { DEFAULT_LOT_DURATION_SECONDS, scheduleStreamLot } from '@/lib/api/services/live';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const NATIVE_CONFIG = read('../../../frontend/src/hooks/livestream/liveLotConfig.ts');
const NATIVE_SERVICE = read('../../../frontend/src/services/liveShoppingApi.ts');
const WEB_MODULE = read('../components/livehost/liveLotTerms.ts');
const WEB_SERVICE = read('../lib/api/services/live.ts');
const HOST_WORKFLOW = read('../components/livehost/lots/useHostLotBoardWorkflow.ts');
const HOST_CARD = read('../components/livehost/lots/CurrentLotCard.tsx');
const CREATE_WORKFLOW = read('../components/livehost/create/useCreateStreamWorkflow.ts');
const CREATE_FLOW = read('../components/livehost/CreateStreamFlow.tsx');
const VIEWER_DOCK = read('../components/live/LiveLotDock.tsx');

describe('the ladder is the native ladder — rule for rule', () => {
  it('both modules declare the same window presets and historical fallback', () => {
    expect(NATIVE_CONFIG).toMatch(/LIVE_LOT_WINDOW_PRESETS_SECONDS = \[60, 180, 300, 600\]/);
    expect(WEB_MODULE).toMatch(/LIVE_LOT_WINDOW_PRESETS_SECONDS = \[60, 180, 300, 600\]/);
    expect(NATIVE_CONFIG).toMatch(/FALLBACK_LOT_WINDOW_SECONDS = 60/);
    expect(WEB_MODULE).toMatch(/FALLBACK_LOT_WINDOW_SECONDS = 60/);
    expect(FALLBACK_LOT_WINDOW_SECONDS).toBe(60);
    expect([...LIVE_LOT_WINDOW_PRESETS_SECONDS]).toEqual([60, 180, 300, 600]);
  });

  it('both modules declare the same five error keys', () => {
    for (const key of [
      'invalidBuyNow',
      'buyNowBelowListing',
      'invalidReserve',
      'reserveBelowListing',
      'reserveAboveBuyNow',
    ]) {
      expect(NATIVE_CONFIG).toContain(`'${key}'`);
      expect(WEB_MODULE).toContain(`'${key}'`);
    }
  });

  it('the comparison grammar is ported, not re-invented', () => {
    // The native ladder's three rungs — buy-now above the listing price,
    // reserve at or above it, reserve at or below buy-now.
    for (const source of [NATIVE_CONFIG, WEB_MODULE]) {
      expect(source).toMatch(/buyNow <= listingPriceGbp/);
      expect(source).toMatch(/reserve < listingPriceGbp/);
      expect(source).toMatch(/reserve > buyNow/);
    }
  });

  it('the strict money parser is ported (a coerced number is not a price)', () => {
    expect(parseMoneyInput('12')).toBe(12);
    expect(parseMoneyInput('12.50')).toBe(12.5);
    expect(parseMoneyInput('12,50')).toBe(12.5);
    expect(parseMoneyInput('12abc')).toBeNull();
    expect(parseMoneyInput('')).toBeNull();
    expect(parseMoneyInput('-5')).toBeNull();
  });
});

describe('validateLiveLotTerms — the ladder exercised', () => {
  const listing = 100;

  it('an untouched lot is auction-only and valid', () => {
    expect(validateLiveLotTerms(EMPTY_LOT_MONEY_CONFIG, listing)).toEqual({
      errors: {},
      valid: true,
    });
  });

  it('buy-now disabled never checks its input', () => {
    const check = validateLiveLotTerms(
      { buyNowEnabled: false, buyNowInput: 'garbage', reserveInput: '' },
      listing,
    );
    expect(check.valid).toBe(true);
  });

  it('buy-now must parse and sit strictly above the listing price', () => {
    expect(
      validateLiveLotTerms({ buyNowEnabled: true, buyNowInput: 'abc', reserveInput: '' }, listing)
        .errors.buyNow,
    ).toBe('invalidBuyNow');
    expect(
      validateLiveLotTerms({ buyNowEnabled: true, buyNowInput: '0', reserveInput: '' }, listing)
        .errors.buyNow,
    ).toBe('invalidBuyNow');
    // At the listing price the first accepted bid outruns the hammer —
    // the engine's own gate rejects it, so the ladder rejects it too.
    expect(
      validateLiveLotTerms({ buyNowEnabled: true, buyNowInput: '100', reserveInput: '' }, listing)
        .errors.buyNow,
    ).toBe('buyNowBelowListing');
    expect(
      validateLiveLotTerms({ buyNowEnabled: true, buyNowInput: '150', reserveInput: '' }, listing)
        .valid,
    ).toBe(true);
  });

  it('reserve is optional, must parse, and sits at or above the listing price', () => {
    expect(
      validateLiveLotTerms({ buyNowEnabled: false, buyNowInput: '', reserveInput: 'abc' }, listing)
        .errors.reserve,
    ).toBe('invalidReserve');
    expect(
      validateLiveLotTerms({ buyNowEnabled: false, buyNowInput: '', reserveInput: '99.99' }, listing)
        .errors.reserve,
    ).toBe('reserveBelowListing');
    expect(
      validateLiveLotTerms({ buyNowEnabled: false, buyNowInput: '', reserveInput: '100' }, listing)
        .valid,
    ).toBe(true);
  });

  it('reserve stays at or below buy-now when both are set', () => {
    const atBuyNow = validateLiveLotTerms(
      { buyNowEnabled: true, buyNowInput: '150', reserveInput: '150' },
      listing,
    );
    expect(atBuyNow.valid).toBe(true);
    const above = validateLiveLotTerms(
      { buyNowEnabled: true, buyNowInput: '150', reserveInput: '150.01' },
      listing,
    );
    expect(above.errors.reserve).toBe('reserveAboveBuyNow');
  });
});

describe('buildLiveSellerLotSetup — never submits unchecked money', () => {
  const selected = [
    { id: 'a', priceGbp: 100 },
    { id: 'b', priceGbp: 40 },
  ];

  it('returns null when any selected lot fails the ladder', () => {
    expect(
      buildLiveSellerLotSetup(
        selected,
        { a: { buyNowEnabled: true, buyNowInput: '90', reserveInput: '' } },
        300,
      ),
    ).toBeNull();
  });

  it('emits only the fields the host set, in GBP majors', () => {
    const setup = buildLiveSellerLotSetup(
      selected,
      {
        a: { buyNowEnabled: true, buyNowInput: '150', reserveInput: '120' },
        // b untouched — auction-only, the historical shape.
      },
      180,
    );
    expect(setup).not.toBeNull();
    expect(setup?.lots.a).toEqual({ buyNowPriceGbp: 150, reservePriceGbp: 120 });
    expect(setup?.lots.b).toEqual({});
    expect(setup?.windowSeconds).toBe(180);
  });
});

describe('scheduleStreamLot — the terms ride the wire', () => {
  beforeEach(() => transport.fetchJson.mockReset());

  it('carries buy-now and reserve as minor units when the host set them', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true });
    await scheduleStreamLot('sess 1', {
      listingId: 'lst 1',
      lotNumber: 2,
      position: 1,
      startPriceGbp: 50,
      buyNowPriceGbp: 80.5,
      reservePriceGbp: 60,
    });
    const [url, init] = transport.fetchJson.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/streaming/sessions/sess%201/lots');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      listingId: 'lst 1',
      lotNumber: 2,
      position: 1,
      startPriceMinor: 5000,
      currency: 'GBP',
      buyNowPriceMinor: 8050,
      reservePriceMinor: 6000,
    });
  });

  it('stays byte-identical to the historical payload without terms', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true });
    await scheduleStreamLot('sess 1', {
      listingId: 'lst 1',
      lotNumber: 1,
      position: 0,
      startPriceGbp: 50,
    });
    const call = transport.fetchJson.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(call[1].body));
    expect(body).toEqual({
      listingId: 'lst 1',
      lotNumber: 1,
      position: 0,
      startPriceMinor: 5000,
      currency: 'GBP',
    });
    // Absence is a real signal — a null price the engine would read as a
    // declaration never ships.
    expect(body).not.toHaveProperty('buyNowPriceMinor');
    expect(body).not.toHaveProperty('reservePriceMinor');
  });

  it('the wire schema admits both fields the web now sends', () => {
    // The backend's scheduleLotSchema (migration 357) — the contract the
    // ported ladder feeds.
    expect(NATIVE_SERVICE).toMatch(/buyNowPriceMinor\?: number/);
    expect(NATIVE_SERVICE).toMatch(/reservePriceMinor\?: number/);
    expect(WEB_SERVICE).toMatch(/buyNowPriceMinor: Math\.round\(input\.buyNowPriceGbp \* 100\)/);
    expect(WEB_SERVICE).toMatch(/reservePriceMinor: Math\.round\(input\.reservePriceGbp \* 100\)/);
  });
});

describe('the host open sends the configured window', () => {
  it('both open paths send durationSeconds with the historical fallback', () => {
    // startBidding (queue → pin + open) and openLot (the pinned lot) —
    // the same window contract, resolved once in the workflow.
    const matches = HOST_WORKFLOW.match(
      /durationSeconds:\s*configuredWindowSeconds \?\? liveService\.DEFAULT_LOT_DURATION_SECONDS/g,
    );
    expect(matches).not.toBeNull();
    expect(matches?.length).toBe(2);
    expect(DEFAULT_LOT_DURATION_SECONDS).toBe(60);
  });

  it('the window is per-device state — unset resolves to no window, never a guess', () => {
    // Node env has no window: the store reads empty and states null —
    // the caller falls back to the historical default at open.
    expect(readConfiguredLotWindow('sess-1')).toBeNull();
    expect(CREATE_WORKFLOW).toMatch(/writeConfiguredLotWindow\(session\.id, setup\.windowSeconds\)/);
    expect(HOST_WORKFLOW).toMatch(/readConfiguredLotWindow\(sessionId\)/);
  });

  it('the compose flow collects terms and the window, and blocks the commit while invalid', () => {
    expect(CREATE_WORKFLOW).toMatch(/buildLiveSellerLotSetup\(/);
    expect(CREATE_WORKFLOW).toMatch(/buyNowPriceGbp: setup\.lots\[listingId\]\?\.buyNowPriceGbp/);
    expect(CREATE_WORKFLOW).toMatch(/reservePriceGbp: setup\.lots\[listingId\]\?\.reservePriceGbp/);
    expect(CREATE_WORKFLOW).toMatch(/termsInvalid/);
    expect(CREATE_FLOW).toMatch(/LIVE_LOT_WINDOW_PRESETS_SECONDS\.map/);
    expect(CREATE_FLOW).toMatch(/disabled=\{w\.pending \|\| w\.termsInvalid\}/);
  });
});

describe('the host panel states the terms before the hammer', () => {
  it('each segment renders only off a figure the aggregate states', () => {
    // Buy now / reserve / window (scheduled) / closes (open) — the native
    // LiveSellerLotPanel terms line, fail-closed.
    expect(HOST_CARD).toMatch(/Buy now \$\{formatPrice\(lot\.buyNowPrice\)\}/);
    expect(HOST_CARD).toMatch(/Reserve \$\{formatPrice\(lot\.reservePrice\)\}/);
    expect(HOST_CARD).toMatch(/min window/);
    expect(HOST_CARD).toMatch(/Closes /);
    // Terminal lots state no terms.
    expect(HOST_CARD).toMatch(
      /lot\.status === 'sold' \|\| lot\.status === 'passed' \|\| lot\.status === 'cancelled'/,
    );
  });

  it('the viewer-side terms consumers already converged stay intact', () => {
    // The dock's buy-now affordance and reserve-not-met line predate this
    // wave — the host wave must not have disturbed them.
    expect(WEB_SERVICE).toMatch(/buyNowPrice: lot\.buyNowPriceMinor != null/);
    expect(VIEWER_DOCK).toMatch(/Buy now — \$\{formatPrice\(buyNowPrice\)\}/);
    expect(VIEWER_DOCK).toMatch(/Reserve not met/);
  });
});