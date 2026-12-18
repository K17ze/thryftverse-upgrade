/**
 * sellerListingVerbs — the sell-flow verb contracts this wave added:
 *
 *  1. "Sell similar" is a SERVER clone, not a local seed. The client posts
 *     POST /listings/:id/duplicate (the route clones the row AND its
 *     listing_images + media_bindings server-side — the photos travel with
 *     no re-upload) and lands on EditListing with the draft clone. The
 *     local sell-draft seed survives only as the 404-not-deployed
 *     fallback, on all three surfaces that offered the verb.
 *  2. A queued listing can be rescheduled in place. POST /listings/:id/
 *     schedule is an upsert (a 'scheduled' row moves its slot), the client
 *     had no schedule caller at all, and the pickers must offer future
 *     slots only — "Immediately" is not a schedule the API accepts
 *     (validateScheduledAt requires a future instant) and putting a queued
 *     row live now is not an owner action. The inventory row renders the
 *     go-live instant the row promises, fed by the owner-listings
 *     endpoint's scheduledAt.
 *  3. The copy these verbs ship with resolves to real words — a key path
 *     rendered as itself is the defect this repo's copy gates exist to
 *     catch.
 *
 * Surface wiring is asserted as source contracts (the family dialect for
 * screens this harness cannot boot); the two API clients and the sheet's
 * option grammar are asserted behaviourally.
 */
import fs from 'fs';
import path from 'path';
import assert from 'node:assert/strict';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { englishCopy } from './helpers/englishCopy';

// ── API client contracts (fetchJson is the whole transport boundary) ─────

const fetchJsonMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/apiClient')>();
  return { ...actual, fetchJson: fetchJsonMock };
});

import { duplicateListingOnApi, scheduleListingOnApi } from '../services/listingsApi';

describe('duplicateListingOnApi — the server "Sell similar" clone', () => {
  beforeEach(() => fetchJsonMock.mockReset());

  it('posts /listings/:id/duplicate with an empty body', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true, listingId: 'lst_clone', status: 'draft', fieldsCopied: ['media'] });
    const res = await duplicateListingOnApi('lst_src');
    expect(fetchJsonMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchJsonMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/listings/lst_src/duplicate');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({});
    // The honest provenance travels with the clone.
    expect(res.listingId).toBe('lst_clone');
    expect(res.status).toBe('draft');
    expect(res.fieldsCopied).toContain('media');
  });
});

describe('scheduleListingOnApi — the queued go-live upsert', () => {
  beforeEach(() => fetchJsonMock.mockReset());

  it('posts /listings/:id/schedule with the scheduledAt body', async () => {
    const iso = '2030-01-15T10:00:00.000Z';
    fetchJsonMock.mockResolvedValue({ ok: true, listingId: 'l1', status: 'scheduled', scheduledAt: iso });
    const res = await scheduleListingOnApi('l1', iso);
    expect(fetchJsonMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchJsonMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/listings/l1/schedule');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ scheduledAt: iso });
    expect(res.scheduledAt).toBe(iso);
  });
});

// ── ScheduleListingSheet — the option grammar ─────────────────────────────

const pickerProps = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
vi.mock('../components/BottomSheetPicker', () => ({
  BottomSheetPicker: (props: Record<string, unknown>) => {
    pickerProps.current = props;
    return null;
  },
}));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: (ns: string) => ({
    t: (key: string, params?: Record<string, unknown>) => englishCopy(ns, key, params ?? {}),
  }),
}));

import { ScheduleListingSheet } from '../components/listing/ScheduleListingSheet';

function renderSheet(visible: boolean, scheduledAt?: string | null) {
  pickerProps.current = null;
  let tree: TestRenderer.ReactTestRenderer | undefined;
  act(() => {
    tree = TestRenderer.create(
      React.createElement(ScheduleListingSheet, {
        visible,
        scheduledAt,
        onConfirm: () => {},
        onDismiss: () => {},
      }),
    );
  });
  return tree!;
}

describe('ScheduleListingSheet — future slots only', () => {
  it('offers the tomorrow preset and never "Immediately"', () => {
    renderSheet(true);
    const props = pickerProps.current!;
    const options = props.options as string[];
    // The API refuses '' (validateScheduledAt requires a future instant),
    // and activating a queued row now is not an owner action — so the
    // composer's "Immediately" entry must not appear here.
    expect(options).not.toContain(englishCopy('sell', 'progress.schedule.immediately'));
    expect(options).toContain(englishCopy('sell', 'progress.schedule.tomorrow'));
    expect(options.length).toBeGreaterThanOrEqual(2);
    // The sheet is titled with the verb the seller tapped.
    expect(props.title).toBe(englishCopy('listing', 'manage.reschedule'));
    expect(props.visible).toBe(true);
  });

  it('preselects the row\'s current slot by instant, not by formatted label', () => {
    // A 10 am slot two days out is one of the generated options, so the
    // picker opens on what is already promised. (Tomorrow's slot carries
    // the friendly label "Tomorrow, 10 am" — the iso match is what makes
    // the preselect work for it too.)
    const now = new Date();
    const day2 = new Date(now);
    day2.setDate(day2.getDate() + 2);
    day2.setHours(10, 0, 0, 0);
    renderSheet(true, day2.toISOString());
    const props = pickerProps.current!;
    expect(props.selectedValue).toBeTruthy();
    expect(props.options).toContain(props.selectedValue);
  });

  it('preselects nothing for a slot outside the offered presets', () => {
    // 14:30 is not a generated preset — highlighting a different label
    // would claim a slot the row does not hold.
    const now = new Date();
    const odd = new Date(now);
    odd.setDate(odd.getDate() + 3);
    odd.setHours(14, 30, 0, 0);
    renderSheet(true, odd.toISOString());
    const props = pickerProps.current!;
    expect(props.selectedValue).toBeUndefined();
  });

  it('does no option work while closed', () => {
    renderSheet(false);
    const props = pickerProps.current!;
    expect(props.options).toEqual([]);
  });
});

// ── Surface wiring (source contracts — the family dialect for screens) ────

const SRC = (rel: string) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

describe('sell-similar routes through the server duplicate on every surface', () => {
  const manage = SRC('screens/ManageListingScreen.tsx');
  const inventory = SRC('hooks/inventory/useInventoryActions.ts');
  const success = SRC('screens/ListingSuccessScreen.tsx');

  it('ManageListingScreen: duplicate → EditListing, 404 → local seed fallback', () => {
    expect(manage).toContain('duplicateListingOnApi(itemId)');
    expect(manage).toContain("navigation.navigate('EditListing', { itemId: res.listingId })");
    // The 404-not-deployed fallback keeps the honest seed path.
    expect(manage).toContain('seedSellDraftFromListing(item)');
    // The failure copy is the verb's own, not a generic one.
    expect(manage).toContain("tl('manage.sellSimilarFailed')");
  });

  it('useInventoryActions: duplicate → EditListing, 404 → local seed fallback', () => {
    expect(inventory).toContain('duplicateListingOnApi(item.id)');
    expect(inventory).toContain("navigation.navigate('EditListing', { itemId: res.listingId })");
    expect(inventory).toContain('seedSellDraftFromListing(item)');
    expect(inventory).toContain("namespaceT('listing')('manage.sellSimilarFailed')");
  });

  it('ListingSuccessScreen: duplicate → EditListing, 404 → local seed fallback', () => {
    expect(success).toContain('duplicateListingOnApi(backendListing.id)');
    expect(success).toContain("navigation.navigate('EditListing', { itemId: res.listingId })");
    expect(success).toContain('seedSellDraftFromListing(backendListing)');
    expect(success).toContain("tl('manage.sellSimilarFailed')");
  });

  it('the seed helper is documented as the fallback, not the happy path', () => {
    const seed = SRC('utils/sellDraftSeed.ts');
    expect(seed).toContain('FALLBACK path');
    expect(seed).toContain('/duplicate');
  });
});

describe('reschedule is offered on scheduled rows and posts the upsert', () => {
  const manage = SRC('screens/ManageListingScreen.tsx');
  const sheet = SRC('components/inventory/InventoryRowActionsSheet.tsx');
  const screen = SRC('screens/InventoryManagementScreen.tsx');
  const row = SRC('components/inventory/InventoryRow.tsx');

  it('ManageListingScreen: verb gated on scheduled, sheet mounted, handler posts', () => {
    expect(manage).toContain('scheduleListingOnApi(itemId, scheduledAtIso)');
    expect(manage).toContain("if (isScheduledStatus(status))");
    expect(manage).toContain("tl('manage.reschedule')");
    expect(manage).toContain('<ScheduleListingSheet');
    // The committed instant is the server's answer, not the request's.
    expect(manage).toContain('res.scheduledAt ?? scheduledAtIso');
  });

  it('InventoryRowActionsSheet: verb gated on scheduled rows', () => {
    expect(sheet).toContain("listing.status === 'scheduled' && onReschedule");
    expect(sheet).toContain("t('listing:manage.reschedule')");
  });

  it('InventoryManagementScreen: hosts the sheet and wires the hook handler', () => {
    expect(screen).toContain('<ScheduleListingSheet');
    expect(screen).toContain('handleReschedule(target, iso)');
    expect(screen).toContain('onReschedule={(item) => setRescheduleTarget(item)}');
  });

  it('InventoryRow: the go-live instant renders and is announced', () => {
    expect(row).toContain("ti('row.goesLive', { date: formatShortDateTime(item.scheduledAt) })");
    expect(row).toContain('item.status === \'scheduled\' && item.scheduledAt');
    // The announcement carries the slot with the state.
    expect(row).toContain('scheduledLabel,');
  });

  it('the owner-listings endpoint emits scheduledAt so the row can show it', () => {
    const index = fs.readFileSync(
      path.resolve(__dirname, '../../../backend/api/src/index.ts'),
      'utf8',
    );
    const routeStart = index.indexOf("app.get('/users/:userId/listings'");
    assert.ok(routeStart !== -1, 'the owner-listings route exists');
    // Slice to the route's end — the next registration after it.
    const routeEnd = index.indexOf("app.post('/listing-images'", routeStart);
    assert.ok(routeEnd !== -1, 'the route is followed by the next registration');
    const usersListings = index.slice(routeStart, routeEnd);
    expect(usersListings).toContain('l.scheduled_at');
    expect(usersListings).toContain('scheduledAt: row.scheduled_at ?? null');
  });
});

// ── Copy ───────────────────────────────────────────────────────────────────

describe('the new verb copy resolves to real words', () => {
  it('every key these surfaces ask for exists in the catalogue', () => {
    const expectations: Array<[string, string]> = [
      ['listing', 'manage.sellSimilarFailed'],
      ['listing', 'manage.reschedule'],
      ['listing', 'manage.rescheduled'],
      ['inventory', 'row.goesLive'],
    ];
    for (const [ns, key] of expectations) {
      const value = englishCopy(ns, key);
      expect(value, `${ns}:${key} renders as its own key path`).not.toBe(`${ns}:${key}`);
      expect(value).not.toBe(key);
      expect(value.length).toBeGreaterThan(0);
    }
  });
});