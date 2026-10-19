/**
 * sellOfferFloorDraft.test.ts
 *
 * The seller-declared offer floor (`minOfferPct`, 0–100 int or "no floor")
 * crosses four layers in the sell lane. This file pins each contract so a
 * regression anywhere in the chain fails loudly:
 *
 *  1. parseMinOfferPct — the client-side mirror of the backend zod field:
 *     '' → null (no floor), whole 0–100 → number, anything else → reject.
 *  2. Draft persistence — the field (and the server-draft linkage that makes
 *     a save idempotent) must round-trip through the persisted Zustand draft
 *     so quitting mid-authoring loses nothing.
 *  3. Copy — the flat-table keys the SellScreen renders must resolve to
 *     language, not echo the key, and the floor hint must interpolate the
 *     derived £ amount the payload would send.
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';

import { parseMinOfferPct, composeDescriptionWithTags } from '../utils/sellScreenLogic';
import { useStore } from '../store/useStore';
// The sell lane reads the legacy flat-table `t` (single-brace {param} style),
// so the copy assertions exercise the same engine the screens call.
import { t as translate, setI18nLocale } from '../i18n';

beforeAll(() => {
  setI18nLocale('en');
});

describe('parseMinOfferPct (backend contract mirror)', () => {
  it('empty input means no floor', () => {
    expect(parseMinOfferPct('')).toEqual({ ok: true, value: null });
    expect(parseMinOfferPct('   ')).toEqual({ ok: true, value: null });
  });

  it('accepts the full inclusive range', () => {
    expect(parseMinOfferPct('0')).toEqual({ ok: true, value: 0 });
    expect(parseMinOfferPct('70')).toEqual({ ok: true, value: 70 });
    expect(parseMinOfferPct('100')).toEqual({ ok: true, value: 100 });
  });

  it('rejects out-of-range and non-integer input', () => {
    for (const bad of ['101', '-1', '12.5', 'abc', '70abc']) {
      expect(parseMinOfferPct(bad)).toEqual({ ok: false });
    }
  });
});

describe('composeDescriptionWithTags', () => {
  it('appends cleaned hashtags so authored tags reach the payload', () => {
    expect(composeDescriptionWithTags('Great coat', ['vintage', 'y2-k']))
      .toBe('Great coat\n\n#vintage #y2k');
  });
  it('returns the description unchanged when tags are empty', () => {
    expect(composeDescriptionWithTags('Great coat', [])).toBe('Great coat');
  });
});

describe('sell draft persistence', () => {
  beforeEach(() => {
    useStore.getState().clearSellDraft();
  });

  it('persists minOfferPct and clears it', () => {
    useStore.getState().updateSellDraft({ minOfferPct: '70' });
    expect(useStore.getState().sellDraft.minOfferPct).toBe('70');
    useStore.getState().clearSellDraft();
    expect(useStore.getState().sellDraft.minOfferPct).toBeUndefined();
  });

  it('round-trips server-draft linkage for idempotent resume', () => {
    const ctx = {
      clientPublicationId: 'pub_1',
      mode: 'sell_now' as const,
      listingId: 'lst_server_1',
      listingCreated: true,
      stage: 'attaching_media' as const,
      offlineQueued: false,
      uploadedMediaByAssetId: { 'asset-1': 'https://cdn.example/1.jpg' },
      uploadedFinalizationByAssetId: { 'asset-1': 'fin_1' },
      attachedAssetIds: [],
    };
    useStore.getState().updateSellDraft({ serverPublication: ctx });
    const restored = useStore.getState().sellDraft.serverPublication;
    expect(restored?.listingId).toBe('lst_server_1');
    expect(restored?.listingCreated).toBe(true);
    expect(restored?.stage).toBe('attaching_media');
    expect(restored?.uploadedFinalizationByAssetId['asset-1']).toBe('fin_1');
  });
});

describe('offer-floor and draft copy resolves', () => {
  it('renders the floor field copy', () => {
    expect(translate('listing.create.minOfferLabel')).toBe('Minimum offer (%)');
    expect(translate('listing.create.errorMinOfferPct'))
      .toBe('Enter a whole number between 0 and 100.');
  });

  it('interpolates the derived £ floor amount', () => {
    const line = translate('listing.create.minOfferFloorHint', { amount: '£42.00' });
    expect(line).toContain('£42.00');
    expect(line).not.toContain('{amount}');
  });

  it('renders the truthful draft-save copy', () => {
    expect(translate('listing.create.draftSavedToAccount'))
      .toBe('Draft saved to your account');
    expect(translate('myListings.draftIncomplete'))
      .toContain('draft');
  });
});
